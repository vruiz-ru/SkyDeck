#include "flight_controller.hpp"
#include "math_3d.hpp"
#include "pcg32.hpp"
#include "sim_core_api.h"
#include "skydeck_crypto.h"
#include "skydeck_fw.h"

#include <cmath>
#include <cstdint>
#include <cstring>
#include <new>

using skydeck::Pcg32;
using skydeck::RigidBodyState;
using skydeck::Vec3;
using skydeck::clamp_f;
using skydeck::sanitize_f;

struct SimContext {
    SimDroneSpec   spec{};
    skydeck_fw_t   fw{};
    RigidBodyState rb{};
    Pcg32          rng{};
    uint64_t       initial_seed{0ULL};
    uint64_t       fw_clock_ms{0ULL};
    double         accumulator_s{0.0};
    double         clock_frac_ms{0.0};
    uint16_t       prev_switches{0u};
    uint8_t        gps_fix{1u};
};

namespace {

constexpr double kFixedDtD = 1.0 / 240.0;
constexpr float  kFixedDtF = static_cast<float>(kFixedDtD);
constexpr float  kCrashImpactG = 8.0f;
const uint8_t    kDefaultVehicleId[SKYDECK_VEHICLE_ID_LEN] = {
    'S','K','Y','D','E','C','K','-','V','E','H','-','0','0','0','1'
};

uint8_t pick_default_mode(uint8_t mask) {
    if ((mask & (1u << SIM_MODE_DJI_NORMAL)) != 0u) { return SIM_MODE_DJI_NORMAL; }
    for (uint8_t m = 0u; m < 6u; ++m) { if ((mask & (1u << m)) != 0u) { return m; } }
    return SIM_MODE_DJI_NORMAL;
}

SimDroneSpec sanitize_spec(const SimDroneSpec& raw) {
    SimDroneSpec s = raw;
    s.mass_kg = std::fmax(sanitize_f(s.mass_kg, 0.5f), 0.02f);
    for (int i = 0; i < 3; ++i) {
        s.inertia_diag[i] = std::fmax(sanitize_f(s.inertia_diag[i], 0.002f), 1e-5f);
        s.rc_rate[i] = sanitize_f(s.rc_rate[i], 1.0f);
        s.super_rate[i] = clamp_f(s.super_rate[i], 0.0f, 0.92f);
        s.expo[i] = clamp_f(s.expo[i], 0.0f, 1.0f);
    }
    s.arm_length_m = std::fmax(sanitize_f(s.arm_length_m, 0.12f), 0.04f);
    s.max_thrust_n = std::fmax(sanitize_f(s.max_thrust_n, s.mass_kg * 20.0f),
                               s.mass_kg * skydeck::kGravity * 1.2f);
    s.motor_tau_s = clamp_f(s.motor_tau_s, 0.005f, 0.5f);
    s.drag_quad = std::fmax(sanitize_f(s.drag_quad, 0.0f), 0.0f);
    s.wind_area_m2 = std::fmax(sanitize_f(s.wind_area_m2, 0.0f), 0.0f);
    s.battery_r_int_ohm = clamp_f(s.battery_r_int_ohm, 0.005f, 2.0f);
    if (s.battery_mah < 50u) { s.battery_mah = 1500u; }
    if (s.battery_cells == 0u) { s.battery_cells = 4u; }
    if (s.allowed_modes_mask == 0u) { s.allowed_modes_mask = 0x3Fu; }
    return s;
}

SimControlInput sanitize_input(const SimControlInput* raw) {
    SimControlInput o{};
    if (raw == nullptr) { return o; }
    o.throttle = clamp_f(raw->throttle, 0.0f, 1.0f);
    o.yaw = clamp_f(raw->yaw, -1.0f, 1.0f); o.pitch = clamp_f(raw->pitch, -1.0f, 1.0f);
    o.roll = clamp_f(raw->roll, -1.0f, 1.0f); o.gimbal_pitch = clamp_f(raw->gimbal_pitch, -1.0f, 1.0f);
    o.switches = raw->switches;
    return o;
}

void handle_switches(SimContext* ctx, uint16_t sw) {
    const uint16_t rise = static_cast<uint16_t>(sw & ~ctx->prev_switches);
    ctx->prev_switches = sw;
    if ((rise & SIM_SW_EMERGENCY) != 0u) {
        ctx->fw.fsm_state = SKYDECK_FSM_DISARMED;
        skydeck::rigid_body_cut_motors(ctx->rb);
    }
    if ((rise & SIM_SW_RTL) != 0u && ctx->fw.fsm_state == SKYDECK_FSM_ACTIVE) {
        ctx->fw.fsm_state = SKYDECK_FSM_RTL;
    }
    if ((rise & SIM_SW_MODE_NEXT) != 0u && (ctx->fw.active_faults_mask & SIM_FAULT_GPS_LOSS) == 0u) {
        for (uint8_t k = 1u; k <= 6u; ++k) {
            const uint8_t c = static_cast<uint8_t>((ctx->fw.flight_mode + k) % 6u);
            if ((ctx->fw.cfg.allowed_modes_mask & (1u << c)) != 0u) { ctx->fw.flight_mode = c; break; }
        }
    }
}

void step_fixed_240hz(SimContext* ctx, const SimControlInput& in) {
    handle_switches(ctx, in.switches);
    if ((ctx->fw.active_faults_mask & SIM_FAULT_GPS_LOSS) != 0u) {
        ctx->gps_fix = 0u; ctx->fw.flight_mode = SIM_MODE_ATTI;
    }
    const uint8_t lq = ((ctx->fw.active_faults_mask & SIM_FAULT_LINK_JAM) != 0u) ? 10u : 100u;
    skydeck_fw_update_sensors(&ctx->fw, in.throttle, ctx->rb.battery_pct, lq);
    if (ctx->fw.fsm_state == SKYDECK_FSM_ARMED && in.throttle > 0.10f) {
        skydeck_fw_notify_takeoff(&ctx->fw);
    }
    ctx->clock_frac_ms += kFixedDtD * 1000.0;
    const uint64_t whole_ms = static_cast<uint64_t>(ctx->clock_frac_ms);
    if (whole_ms > 0ULL) { ctx->fw_clock_ms += whole_ms; ctx->clock_frac_ms -= static_cast<double>(whole_ms); }
    const float pos_arr[3] = {ctx->rb.pos.x, ctx->rb.pos.y, ctx->rb.pos.z};
    skydeck_fw_tick(&ctx->fw, pos_arr, ctx->fw_clock_ms);

    const Vec3 home{ctx->fw.home_pos[0], ctx->fw.home_pos[1], ctx->fw.home_pos[2]};
    skydeck::rigid_body_step(ctx->rb, ctx->spec, ctx->rng, in, ctx->fw.fsm_state,
                             ctx->fw.flight_mode, ctx->fw.active_faults_mask, home, kFixedDtF);
    skydeck_fw_update_sensors(&ctx->fw, in.throttle, ctx->rb.battery_pct, lq);
}

}  // namespace

extern "C" {

uint32_t sim_get_abi_version(void) { return SIM_CORE_ABI_VERSION; }

SimContext* sim_create(const SimDroneSpec* spec, const uint8_t hmac_key[32], uint64_t rng_seed) {
    if (spec == nullptr) { return nullptr; }
    SimContext* ctx = new (std::nothrow) SimContext();
    if (ctx == nullptr) { return nullptr; }
    ctx->spec = sanitize_spec(*spec); ctx->initial_seed = rng_seed;

    skydeck_fw_config_t cfg{};
    std::memcpy(cfg.vehicle_id, kDefaultVehicleId, SKYDECK_VEHICLE_ID_LEN);
    if (hmac_key != nullptr) { std::memcpy(cfg.hmac_key, hmac_key, SKYDECK_HMAC_LEN); }
    cfg.geofence_radius_m = sanitize_f(ctx->spec.geofence_radius_m, 0.0f);
    cfg.geofence_max_alt_m = sanitize_f(ctx->spec.geofence_max_alt_m, 0.0f);
    cfg.failsafe_ms = ctx->spec.failsafe_ms;
    cfg.allowed_modes_mask = ctx->spec.allowed_modes_mask;
    cfg.default_flight_mode = pick_default_mode(ctx->spec.allowed_modes_mask);
    cfg.fw_version = SKYDECK_FW_VERSION_DEFAULT;

    if (skydeck_fw_init(&ctx->fw, &cfg, nullptr) != SKYDECK_OK) { delete ctx; return nullptr; }
    sim_reset(ctx, 0.0f, 0.0f, 0.0f);
    return ctx;
}

void sim_destroy(SimContext* ctx) {
    if (ctx == nullptr) { return; }
    skydeck_secure_zero(ctx->fw.cfg.hmac_key, sizeof(ctx->fw.cfg.hmac_key));
    delete ctx;
}

void sim_reset(SimContext* ctx, float home_x, float home_y, float home_z) {
    if (ctx == nullptr) { return; }
    const Vec3 home{sanitize_f(home_x), sanitize_f(home_y), sanitize_f(home_z)};
    skydeck::rigid_body_reset(ctx->rb, ctx->spec, home);
    ctx->rng.seed(ctx->initial_seed);
    ctx->accumulator_s = 0.0; ctx->clock_frac_ms = 0.0; ctx->prev_switches = 0u; ctx->gps_fix = 1u;
    skydeck_fw_set_home(&ctx->fw, home.x, home.y, home.z);
    ctx->fw.fsm_state = SKYDECK_FSM_DISARMED; ctx->fw.flight_mode = ctx->fw.cfg.default_flight_mode;
    ctx->fw.active_faults_mask = 0u; ctx->fw.geofence_status = SKYDECK_GEOFENCE_OK; ctx->fw.has_heartbeat = 0u;
    skydeck_fw_update_sensors(&ctx->fw, 0.0f, ctx->rb.battery_pct, 100u);
}

void sim_step(SimContext* ctx, const SimControlInput* input, float dt_sec) {
    if (ctx == nullptr || !std::isfinite(dt_sec) || dt_sec <= 0.0f) { return; }
    const SimControlInput safe_in = sanitize_input(input);
    ctx->accumulator_s += static_cast<double>(clamp_f(dt_sec, 0.0f, 0.25f));
    for (int n = 0; ctx->accumulator_s + 1e-7 >= kFixedDtD && n < 64; ++n) {
        step_fixed_240hz(ctx, safe_in);
        ctx->accumulator_s = (ctx->accumulator_s > kFixedDtD) ? (ctx->accumulator_s - kFixedDtD) : 0.0;
    }
}

void sim_resolve_contact(SimContext* ctx, const float normal[3], float penetration_m, float friction) {
    if (ctx != nullptr) { skydeck::rigid_body_resolve_contact(ctx->rb, normal, penetration_m, friction); }
}

void sim_notify_collision(SimContext* ctx, float impact_g) {
    if (ctx != nullptr && std::isfinite(impact_g) && impact_g > kCrashImpactG) {
        skydeck_fw_notify_crash(&ctx->fw); skydeck::rigid_body_cut_motors(ctx->rb);
    }
}

void sim_set_environment(SimContext* ctx, const float wind_ms[3], float turbulence) {
    if (ctx == nullptr) { return; }
    if (wind_ms != nullptr) {
        ctx->rb.wind_ms = {clamp_f(wind_ms[0], -50.0f, 50.0f),
                           clamp_f(wind_ms[1], -20.0f, 20.0f), clamp_f(wind_ms[2], -50.0f, 50.0f)};
    }
    ctx->rb.turbulence = clamp_f(turbulence, 0.0f, 20.0f);
}

int32_t sim_inject_fault(SimContext* ctx, uint32_t fault_mask) {
#if !defined(SKYDECK_TARGET_SIM) || (SKYDECK_TARGET_SIM == 0)
    (void)ctx; (void)fault_mask; return static_cast<int32_t>(ERR_FAULT_INJECTION_DISABLED);
#else
    if (ctx == nullptr) { return static_cast<int32_t>(SKYDECK_OK); }
    const int32_t rc = static_cast<int32_t>(skydeck_fw_inject_fault(&ctx->fw, fault_mask));
    if (rc == SKYDECK_OK) {
        if ((fault_mask & SIM_FAULT_GPS_LOSS) != 0u) { ctx->gps_fix = 0u; ctx->fw.flight_mode = SIM_MODE_ATTI; }
        if ((fault_mask & SIM_FAULT_LINK_JAM) != 0u) { ctx->fw.link_quality = 10u; }
    }
    return rc;
#endif
}

void sim_heartbeat(SimContext* ctx, uint64_t now_ms) {
    if (ctx == nullptr) { return; }
    ctx->fw_clock_ms = now_ms; ctx->clock_frac_ms = 0.0;
    skydeck_fw_heartbeat(&ctx->fw, now_ms);
    const float pos_arr[3] = {ctx->rb.pos.x, ctx->rb.pos.y, ctx->rb.pos.z};
    skydeck_fw_tick(&ctx->fw, pos_arr, now_ms);
}

int32_t sim_apply_signed_cbor(SimContext* ctx, const uint8_t* cbor_buf, size_t cbor_len, uint64_t now_ms) {
    if (ctx == nullptr) { return static_cast<int32_t>(ERR_MALFORMED_CBOR); }
    ctx->fw_clock_ms = now_ms; ctx->clock_frac_ms = 0.0;
    const int32_t rc = static_cast<int32_t>(skydeck_fw_process_cbor(&ctx->fw, cbor_buf, cbor_len, now_ms));
    if (rc == SKYDECK_OK) {
        if (ctx->fw.fsm_state == SKYDECK_FSM_DISARMED || ctx->fw.fsm_state == SKYDECK_FSM_LANDED ||
            ctx->fw.fsm_state == SKYDECK_FSM_CRASHED) { skydeck::rigid_body_cut_motors(ctx->rb); }
        if ((ctx->fw.active_faults_mask & SIM_FAULT_GPS_LOSS) != 0u) {
            ctx->gps_fix = 0u; ctx->fw.flight_mode = SIM_MODE_ATTI;
        }
    }
    return rc;
}

void sim_get_render_state(const SimContext* ctx, SimRenderState* out) {
    if (out == nullptr) { return; }
    std::memset(out, 0, sizeof(*out));
    if (ctx == nullptr) { return; }
    out->pos[0] = ctx->rb.pos.x; out->pos[1] = ctx->rb.pos.y; out->pos[2] = ctx->rb.pos.z;
    out->quat[0] = ctx->rb.quat.x; out->quat[1] = ctx->rb.quat.y;
    out->quat[2] = ctx->rb.quat.z; out->quat[3] = ctx->rb.quat.w;
    out->vel[0] = ctx->rb.vel.x; out->vel[1] = ctx->rb.vel.y; out->vel[2] = ctx->rb.vel.z;
    out->ang_vel[0] = ctx->rb.ang_vel.x; out->ang_vel[1] = ctx->rb.ang_vel.y; out->ang_vel[2] = ctx->rb.ang_vel.z;
    std::memcpy(out->motor_rpm, ctx->rb.motor_rpm, sizeof(out->motor_rpm));
    out->gimbal_rad = ctx->rb.gimbal_rad; out->battery_volts = ctx->rb.battery_volts;
    out->active_faults_mask = ctx->fw.active_faults_mask; out->battery_pct = ctx->rb.battery_pct;
    out->fsm_state = ctx->fw.fsm_state; out->flight_mode = ctx->fw.flight_mode;
    out->geofence_warn = ctx->fw.geofence_status; out->gps_fix = ctx->gps_fix; out->link_quality = ctx->fw.link_quality;
}

size_t sim_encode_telemetry_cbor(SimContext* ctx, uint64_t now_ms, uint8_t* out_buf, size_t out_cap) {
    if (ctx == nullptr || out_buf == nullptr || out_cap == 0u) { return 0u; }
    const float pos_arr[3] = {ctx->rb.pos.x, ctx->rb.pos.y, ctx->rb.pos.z};
    size_t out_len = 0u;
    return (skydeck_fw_encode_telemetry(&ctx->fw, pos_arr, now_ms, out_buf, out_cap, &out_len) == SKYDECK_OK) ? out_len : 0u;
}

}  // extern "C"
