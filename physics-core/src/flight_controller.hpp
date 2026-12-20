#ifndef SKYDECK_FLIGHT_CONTROLLER_HPP
#define SKYDECK_FLIGHT_CONTROLLER_HPP

#include "math_3d.hpp"
#include "pcg32.hpp"
#include "sim_core_api.h"

#include <cmath>
#include <cstdint>

namespace skydeck {

struct ControllerState {
    Vec3  vel_int{};
    Vec3  rate_int{};
    float yaw_target{0.0f};
    bool  yaw_initialized{false};
    void reset() { vel_int = {}; rate_int = {}; yaw_target = 0.0f; yaw_initialized = false; }
};

struct ControlOutput { float thrust_n{0.0f}; Vec3 torque_body{}; };

struct RigidBodyState {
    Vec3 pos{}; Quat quat{}; Vec3 vel{}; Vec3 ang_vel{};
    float motor_thrust[4]{}; float motor_rpm[4]{};
    float gimbal_rad{0.0f}; float battery_soc{1.0f}; float battery_volts{0.0f};
    uint8_t battery_pct{100u}; bool on_ground{false};
    Vec3 wind_ms{}; Vec3 gust_vel{}; float turbulence{0.0f};
    ControllerState ctrl{};
};

inline float betaflight_rate_rad(float stick, float rc_rate,
                                 float super_rate, float expo) {
    const float x = clamp_f(stick, -1.0f, 1.0f);
    const float rr = (rc_rate > 0.05f) ? clamp_f(rc_rate, 0.05f, 3.0f) : 1.0f;
    const float sr = clamp_f(super_rate, 0.0f, 0.92f);
    const float ex = clamp_f(expo, 0.0f, 1.0f);
    const float x_exp = x * (1.0f - ex + ex * x * x);
    const float sf = 1.0f / std::fmax(1.0f - std::fabs(x) * sr, 0.08f);
    return (200.0f * rr * x_exp * sf) * kDeg2Rad;
}

inline Quat build_tilt_quat(float ax, float ay_ref, float az,
                            float yaw, float max_tilt_rad) {
    const float ref = std::fmax(ay_ref, 0.5f * kGravity);
    const float max_ah = ref * std::tan(clamp_f(max_tilt_rad, 0.05f, 1.15f));
    const float ah = std::hypot(ax, az);
    if (ah > max_ah && ah > 1e-5f) { const float s = max_ah / ah; ax *= s; az *= s; }
    const Vec3 by = normalize_v({ax, ref, az}, {0.0f, 1.0f, 0.0f});
    const Vec3 fwd_h{-std::sin(yaw), 0.0f, -std::cos(yaw)};
    const Vec3 bx = normalize_v(cross(fwd_h, by), {1.0f, 0.0f, 0.0f});
    const Vec3 bz = normalize_v(cross(bx, by), {0.0f, 0.0f, 1.0f});
    return quat_from_basis(bx, by, bz);
}

inline ControlOutput compute_flight_control(
    const SimDroneSpec& spec, const RigidBodyState& rb, ControllerState& cs,
    const SimControlInput& in, uint8_t fsm_state, uint8_t flight_mode,
    const Vec3& home_pos, float dt) {
    ControlOutput out{};
    const float cur_yaw = yaw_from_quat(rb.quat);
    if (!cs.yaw_initialized) { cs.yaw_target = cur_yaw; cs.yaw_initialized = true; }

    const float omega_bw = std::fmin(1.0f / (3.0f * std::fmax(spec.motor_tau_s, 0.01f)), 18.0f);
    const float kp_att = 0.45f * omega_bw;
    const float up_y = std::fmax(rb.quat.rotate({0.0f, 1.0f, 0.0f}).y, 0.45f);
    const Vec3 fwd_h{-std::sin(cs.yaw_target), 0.0f, -std::cos(cs.yaw_target)};
    const Vec3 right_h{std::cos(cs.yaw_target), 0.0f, -std::sin(cs.yaw_target)};

    bool acro = false;
    Vec3 omega_des{};
    Quat q_des = Quat::identity();

    if (fsm_state == SIM_FSM_RTL) {
        const float ex = home_pos.x - rb.pos.x, ez = home_pos.z - rb.pos.z;
        const float dh = std::hypot(ex, ez);
        float vxd = ex * 1.1f, vzd = ez * 1.1f;
        const float vm = std::hypot(vxd, vzd);
        if (vm > 8.0f) { vxd *= 8.0f / vm; vzd *= 8.0f / vm; }
        const float ty = (dh > 1.5f) ? std::fmax(home_pos.y, rb.pos.y) : home_pos.y;
        const float vyd = clamp_f((ty - rb.pos.y) * 1.2f, -3.0f, 3.0f);
        const Vec3 ev{vxd - rb.vel.x, vyd - rb.vel.y, vzd - rb.vel.z};
        cs.vel_int = {clamp_f(cs.vel_int.x + ev.x * dt, -6.0f, 6.0f),
                      clamp_f(cs.vel_int.y + ev.y * dt, -4.0f, 4.0f),
                      clamp_f(cs.vel_int.z + ev.z * dt, -6.0f, 6.0f)};
        const float ax = 2.2f * ev.x + 1.2f * cs.vel_int.x;
        const float ay = 3.0f * ev.y + 1.0f * cs.vel_int.y;
        const float az = 2.2f * ev.z + 1.2f * cs.vel_int.z;
        q_des = build_tilt_quat(ax, kGravity + ay, az, cs.yaw_target, 0.56f);
        out.thrust_n = spec.mass_kg * std::fmax(kGravity + ay, 0.5f) / up_y;
    } else if (flight_mode == SIM_MODE_FPV_ACRO) {
        acro = true; cs.yaw_target = cur_yaw;
        omega_des = {
            -betaflight_rate_rad(in.pitch, spec.rc_rate[1], spec.super_rate[1], spec.expo[1]),
            -betaflight_rate_rad(in.yaw, spec.rc_rate[2], spec.super_rate[2], spec.expo[2]),
            -betaflight_rate_rad(in.roll, spec.rc_rate[0], spec.super_rate[0], spec.expo[0])
        };
        out.thrust_n = clamp_f(in.throttle, 0.0f, 1.0f) * spec.max_thrust_n;
    } else if (flight_mode == SIM_MODE_FPV_ANGLE) {
        cs.yaw_target -= betaflight_rate_rad(in.yaw, spec.rc_rate[2],
                                             spec.super_rate[2], spec.expo[2]) * dt;
        const Vec3 ah = fwd_h * (in.pitch * kGravity * std::tan(0.96f)) +
                        right_h * (in.roll * kGravity * std::tan(0.96f));
        q_des = build_tilt_quat(ah.x, kGravity, ah.z, cs.yaw_target, 0.96f);
        out.thrust_n = clamp_f(in.throttle, 0.0f, 1.0f) * spec.max_thrust_n;
    } else if (flight_mode == SIM_MODE_ATTI) {
        cs.yaw_target -= in.yaw * 1.5f * dt;
        const float evy = (in.throttle - 0.5f) * 8.0f - rb.vel.y;
        cs.vel_int.y = clamp_f(cs.vel_int.y + evy * dt, -4.0f, 4.0f);
        const float ay = 3.0f * evy + 1.0f * cs.vel_int.y;
        const Vec3 ah = fwd_h * (in.pitch * kGravity * std::tan(0.44f)) +
                        right_h * (in.roll * kGravity * std::tan(0.44f));
        q_des = build_tilt_quat(ah.x, kGravity + ay, ah.z, cs.yaw_target, 0.44f);
        out.thrust_n = spec.mass_kg * std::fmax(kGravity + ay, 0.5f) / up_y;
    } else {
        const bool cine = (flight_mode == SIM_MODE_DJI_CINE);
        const bool sport = (flight_mode == SIM_MODE_DJI_SPORT);
        const float max_vh = cine ? 5.0f : (sport ? 16.0f : 10.0f);
        const float max_vy = cine ? 2.0f : (sport ? 6.0f : 4.0f);
        const float max_tilt = cine ? 0.26f : (sport ? 0.61f : 0.44f);
        cs.yaw_target -= in.yaw * (cine ? 0.8f : (sport ? 2.2f : 1.5f)) * dt;
        const Vec3 vhd = fwd_h * (in.pitch * max_vh) + right_h * (in.roll * max_vh);
        const Vec3 ev{vhd.x - rb.vel.x, (in.throttle - 0.5f) * 2.0f * max_vy - rb.vel.y,
                      vhd.z - rb.vel.z};
        cs.vel_int = {clamp_f(cs.vel_int.x + ev.x * dt, -5.0f, 5.0f),
                      clamp_f(cs.vel_int.y + ev.y * dt, -4.0f, 4.0f),
                      clamp_f(cs.vel_int.z + ev.z * dt, -5.0f, 5.0f)};
        const float ax = 2.0f * ev.x + 0.9f * cs.vel_int.x;
        const float ay = 3.0f * ev.y + 1.0f * cs.vel_int.y;
        const float az = 2.0f * ev.z + 0.9f * cs.vel_int.z;
        q_des = build_tilt_quat(ax, kGravity + ay, az, cs.yaw_target, max_tilt);
        out.thrust_n = spec.mass_kg * std::fmax(kGravity + ay, 0.5f) / up_y;
    }

    if (!acro) {
        Quat qe = rb.quat.conjugate() * q_des;
        if (qe.w < 0.0f) { qe = {-qe.x, -qe.y, -qe.z, -qe.w}; }
        omega_des = {2.0f * kp_att * qe.x, 2.0f * kp_att * qe.y, 2.0f * kp_att * qe.z};
    }

    const Vec3 ew = omega_des - rb.ang_vel;
    cs.rate_int = {clamp_f(cs.rate_int.x + ew.x * dt, -2.0f, 2.0f),
                   clamp_f(cs.rate_int.y + ew.y * dt, -2.0f, 2.0f),
                   clamp_f(cs.rate_int.z + ew.z * dt, -2.0f, 2.0f)};
    const Vec3 alpha = ew * omega_bw + cs.rate_int * (0.15f * omega_bw);
    out.torque_body = {spec.inertia_diag[0] * alpha.x,
                       spec.inertia_diag[1] * alpha.y,
                       spec.inertia_diag[2] * alpha.z};
    out.thrust_n = clamp_f(out.thrust_n, 0.0f, spec.max_thrust_n);
    return out;
}

void rigid_body_reset(RigidBodyState& rb, const SimDroneSpec& spec, const Vec3& home);
void rigid_body_cut_motors(RigidBodyState& rb);
void rigid_body_resolve_contact(RigidBodyState& rb, const float normal[3],
                                float penetration_m, float friction);
void rigid_body_step(RigidBodyState& rb, const SimDroneSpec& spec, Pcg32& rng,
                     const SimControlInput& in, uint8_t fsm_state, uint8_t flight_mode,
                     uint32_t faults_mask, const Vec3& home_pos, float dt);

}  // namespace skydeck

#endif  // SKYDECK_FLIGHT_CONTROLLER_HPP
