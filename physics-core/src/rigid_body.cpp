#include "flight_controller.hpp"

#include <cmath>

namespace skydeck {

namespace {

float ground_effect_factor(float alt_y, float arm_len) {
    const float r = std::fmax(0.5f * arm_len, 0.04f);
    if (alt_y < -0.5f * r || alt_y >= 4.0f * r) { return 1.0f; }
    const float h = std::fmax(alt_y, 0.25f * r);
    const float ratio = r / (4.0f * h);
    const float denom = std::fmax(1.0f - ratio * ratio, 0.78f);
    return 1.0f / denom;
}

Vec3 compute_aero_force(const SimDroneSpec& spec, const Vec3& vel,
                        const Vec3& wind_total, float dt) {
    const Vec3 v_rel = vel - wind_total;
    const float spd = v_rel.norm();
    const float cd_a = std::fmax(spec.drag_quad, 0.0f) *
                       std::fmax(spec.wind_area_m2, 0.0f);
    if (spd < 1e-6f || cd_a <= 0.0f) { return {}; }
    float k_drag = 0.5f * kAirDensity * cd_a * spd;
    const float max_k = (0.9f * spec.mass_kg) / std::fmax(dt, 1e-4f);
    if (k_drag > max_k) { k_drag = max_k; }
    return v_rel * (-k_drag);
}

void mix_motors(const SimDroneSpec& spec, float thrust_n, const Vec3& tau,
                float out_t[4]) {
    const float t_max_m = 0.25f * spec.max_thrust_n;
    const float d = std::fmax(spec.arm_length_m, 0.04f) * 0.70710678f;
    const float k_yaw = std::fmax(0.06f * spec.arm_length_m, 0.005f);
    const float tb = 0.25f * thrust_n;
    const float tx = tau.x / (4.0f * d);
    const float ty = tau.y / (4.0f * k_yaw);
    const float tz = tau.z / (4.0f * d);
    out_t[0] = clamp_f(tb + tx - ty + tz, 0.0f, t_max_m);
    out_t[1] = clamp_f(tb - tx + ty + tz, 0.0f, t_max_m);
    out_t[2] = clamp_f(tb - tx - ty - tz, 0.0f, t_max_m);
    out_t[3] = clamp_f(tb + tx + ty - tz, 0.0f, t_max_m);
}

void update_battery(RigidBodyState& rb, const SimDroneSpec& spec,
                    float total_thrust, bool motors_active,
                    uint32_t faults_mask, float dt) {
    const float cells = static_cast<float>(spec.battery_cells > 0u ? spec.battery_cells : 1u);
    const float cap_as = static_cast<float>(spec.battery_mah > 50u ? spec.battery_mah : 1000u) * 3.6f;
    const float v_ocv = cells * (3.30f + 0.90f * clamp_f(rb.battery_soc, 0.0f, 1.0f));
    float current_a = 0.0f;
    if (motors_active) {
        const float p_elec = 12.0f * total_thrust +
            2.5f * (total_thrust * total_thrust) / std::fmax(spec.max_thrust_n, 1.0f);
        current_a = 0.15f + p_elec / std::fmax(v_ocv, 3.0f * cells);
    }
    float r_eff = std::fmax(spec.battery_r_int_ohm, 0.005f);
    if ((faults_mask & SIM_FAULT_BATTERY_SAG) != 0u) { r_eff *= 4.0f; }
    rb.battery_soc = clamp_f(rb.battery_soc - (current_a * dt) / cap_as, 0.0f, 1.0f);
    const float v_new_ocv = cells * (3.30f + 0.90f * rb.battery_soc);
    rb.battery_volts = std::fmax(v_new_ocv - current_a * r_eff, 2.8f * cells);
    rb.battery_pct = static_cast<uint8_t>(
        clamp_f(std::round(rb.battery_soc * 100.0f), 0.0f, 100.0f));
}

void sanitize_state(RigidBodyState& rb) {
    rb.pos = rb.pos.sanitized();
    rb.vel = rb.vel.sanitized();
    rb.ang_vel = rb.ang_vel.sanitized();
    rb.quat = rb.quat.normalized();
    rb.gust_vel = rb.gust_vel.sanitized();
    rb.gimbal_rad = sanitize_f(rb.gimbal_rad, 0.0f);
    rb.battery_volts = sanitize_f(rb.battery_volts, 0.0f);
    for (int i = 0; i < 4; ++i) {
        rb.motor_thrust[i] = std::fmax(sanitize_f(rb.motor_thrust[i], 0.0f), 0.0f);
        rb.motor_rpm[i] = std::fmax(sanitize_f(rb.motor_rpm[i], 0.0f), 0.0f);
    }
}

}  // namespace

void rigid_body_reset(RigidBodyState& rb, const SimDroneSpec& spec, const Vec3& home) {
    rb = RigidBodyState{};
    rb.pos = home.sanitized();
    rb.quat = Quat::identity();
    rb.battery_soc = 1.0f;
    const float cells = static_cast<float>(spec.battery_cells > 0u ? spec.battery_cells : 1u);
    rb.battery_volts = cells * 4.20f;
    rb.battery_pct = 100u;
    rb.ctrl.reset();
}

void rigid_body_cut_motors(RigidBodyState& rb) {
    for (int i = 0; i < 4; ++i) {
        rb.motor_thrust[i] = 0.0f;
        rb.motor_rpm[i] = 0.0f;
    }
}

void rigid_body_resolve_contact(RigidBodyState& rb, const float normal[3],
                                float penetration_m, float friction) {
    if (normal == nullptr) { return; }
    const Vec3 n = normalize_v({sanitize_f(normal[0]), sanitize_f(normal[1]),
                                sanitize_f(normal[2])}, {0.0f, 1.0f, 0.0f});
    const float pen = sanitize_f(penetration_m, 0.0f);
    if (pen > 0.0f) { rb.pos += n * pen; }
    const float vn = dot(rb.vel, n);
    if (vn < 0.0f) {
        rb.vel -= n * vn;
        const Vec3 vt = rb.vel - n * dot(rb.vel, n);
        const float vt_mag = vt.norm();
        const float mu = clamp_f(friction, 0.0f, 2.0f);
        if (vt_mag > 1e-6f && mu > 0.0f) {
            const float dv = std::fmin(vt_mag, mu * (-vn + kGravity * (1.0f / 240.0f)));
            rb.vel -= vt * (dv / vt_mag);
        }
        rb.ang_vel = rb.ang_vel * (1.0f / (1.0f + 0.5f * mu));
        if (n.y > 0.5f) { rb.on_ground = true; }
    }
    sanitize_state(rb);
}

void rigid_body_step(RigidBodyState& rb, const SimDroneSpec& spec, Pcg32& rng,
                     const SimControlInput& in, uint8_t fsm_state, uint8_t flight_mode,
                     uint32_t faults_mask, const Vec3& home_pos, float dt) {
    const bool motors_cut = (fsm_state == SIM_FSM_DISARMED ||
                             fsm_state == SIM_FSM_LANDED ||
                             fsm_state == SIM_FSM_CRASHED);
    float target_t[4] = {0.0f, 0.0f, 0.0f, 0.0f};
    if (motors_cut) {
        rigid_body_cut_motors(rb);
        rb.ctrl.reset();
    } else if (fsm_state == SIM_FSM_ARMED) {
        const float idle = std::fmin(0.005f * spec.mass_kg * kGravity,
                                     0.02f * spec.max_thrust_n);
        for (int i = 0; i < 4; ++i) { target_t[i] = idle; }
    } else {
        const ControlOutput cmd = compute_flight_control(
            spec, rb, rb.ctrl, in, fsm_state, flight_mode, home_pos, dt);
        mix_motors(spec, cmd.thrust_n, cmd.torque_body, target_t);
    }

    const float alpha_m = dt / (std::fmax(spec.motor_tau_s, 1e-4f) + dt);
    const float t_max_m = std::fmax(0.25f * spec.max_thrust_n, 1e-3f);
    const float max_rpm = 3000.0f / std::fmax(spec.arm_length_m, 0.05f);
    float total_thrust = 0.0f;
    if (!motors_cut) {
        for (int i = 0; i < 4; ++i) {
            rb.motor_thrust[i] += alpha_m * (target_t[i] - rb.motor_thrust[i]);
            rb.motor_thrust[i] = clamp_f(rb.motor_thrust[i], 0.0f, t_max_m);
            rb.motor_rpm[i] = std::sqrt(rb.motor_thrust[i] / t_max_m) * max_rpm;
            total_thrust += rb.motor_thrust[i];
        }
    }

    /* Deterministic wind + PCG32 Ornstein-Uhlenbeck turbulence */
    float turb = std::fmax(rb.turbulence, 0.0f);
    Vec3 gust_bias{};
    if ((faults_mask & SIM_FAULT_WIND_GUST) != 0u) {
        turb += 1.5f;
        gust_bias = {4.5f, 0.0f, 3.5f};
    }
    const Vec3 noise{rng.next_signed_f32() * turb,
                     rng.next_signed_f32() * (0.25f * turb),
                     rng.next_signed_f32() * turb};
    const float g_alpha = dt / (0.35f + dt);
    rb.gust_vel += (noise + gust_bias - rb.gust_vel) * g_alpha;
    const Vec3 wind_total = rb.wind_ms + rb.gust_vel;

    /* Thrust with ground effect + Velocity Verlet translational integration */
    const float ge = ground_effect_factor(rb.pos.y, spec.arm_length_m);
    const Vec3 thrust_world = rb.quat.rotate({0.0f, total_thrust * ge, 0.0f});
    const float inv_m = 1.0f / std::fmax(spec.mass_kg, 0.01f);
    const Vec3 grav{0.0f, -kGravity, 0.0f};

    const Vec3 f0 = thrust_world + compute_aero_force(spec, rb.vel, wind_total, dt);
    const Vec3 a0 = f0 * inv_m + grav;
    rb.pos += rb.vel * dt + a0 * (0.5f * dt * dt);
    const Vec3 v_pred = rb.vel + a0 * dt;
    const Vec3 f1 = thrust_world + compute_aero_force(spec, v_pred, wind_total, dt);
    const Vec3 a1 = f1 * inv_m + grav;
    rb.vel += (a0 + a1) * (0.5f * dt);

    /* Rigid-body rotational dynamics (Euler equations + exponential map) */
    const float d = std::fmax(spec.arm_length_m, 0.04f) * 0.70710678f;
    const float k_yaw = std::fmax(0.06f * spec.arm_length_m, 0.005f);
    const float* mt = rb.motor_thrust;
    const Vec3 tau_act{
        d * (mt[0] + mt[3] - mt[1] - mt[2]),
        k_yaw * (mt[1] + mt[3] - mt[0] - mt[2]),
        d * (mt[0] + mt[1] - mt[2] - mt[3])
    };
    const Vec3 I{std::fmax(spec.inertia_diag[0], 1e-5f),
                 std::fmax(spec.inertia_diag[1], 1e-5f),
                 std::fmax(spec.inertia_diag[2], 1e-5f)};
    const Vec3 iw{I.x * rb.ang_vel.x, I.y * rb.ang_vel.y, I.z * rb.ang_vel.z};
    const Vec3 gyro = cross(rb.ang_vel, iw);
    const Vec3 damp{rb.ang_vel.x * I.x * 0.6f, rb.ang_vel.y * I.y * 0.6f,
                    rb.ang_vel.z * I.z * 0.6f};
    const Vec3 net_tau = tau_act - gyro - damp;
    rb.ang_vel.x = clamp_f(rb.ang_vel.x + (net_tau.x / I.x) * dt, -40.0f, 40.0f);
    rb.ang_vel.y = clamp_f(rb.ang_vel.y + (net_tau.y / I.y) * dt, -40.0f, 40.0f);
    rb.ang_vel.z = clamp_f(rb.ang_vel.z + (net_tau.z / I.z) * dt, -40.0f, 40.0f);
    rb.quat = rb.quat.integrate_body_rate(rb.ang_vel, dt);

    /* Gimbal & battery update */
    const float g_lo = spec.gimbal_limits_deg[0] * kDeg2Rad;
    const float g_hi = spec.gimbal_limits_deg[1] * kDeg2Rad;
    const float g_min = std::fmin(g_lo, g_hi);
    const float g_max = std::fmax(g_lo, g_hi);
    const float g_tgt = g_min + 0.5f * (clamp_f(in.gimbal_pitch, -1.0f, 1.0f) + 1.0f) *
                        (g_max - g_min);
    rb.gimbal_rad = clamp_f(rb.gimbal_rad + (g_tgt - rb.gimbal_rad) * (dt / (0.08f + dt)),
                            g_min, g_max);
    update_battery(rb, spec, total_thrust, !motors_cut, faults_mask, dt);
    rb.on_ground = false;
    sanitize_state(rb);
}

}  // namespace skydeck
