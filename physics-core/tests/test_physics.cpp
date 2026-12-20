#include "sim_core_api.h"
#include "skydeck_crypto.h"
#include "skydeck_proto.h"

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>

#define CHECK(cond) do { if (!(cond)) { \
    std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); \
    std::exit(EXIT_FAILURE); } } while (0)

static const uint8_t kVehId[16] = {
    'S','K','Y','D','E','C','K','-','V','E','H','-','0','0','0','1'
};
static const uint64_t kBaseTs = 1700000000000ULL;
static constexpr float kDt = 1.0f / 240.0f;

static void make_key(uint8_t key[32]) {
    for (uint8_t i = 0; i < 32; ++i) { key[i] = i; }
}

static size_t sign_cmd(uint8_t* out, size_t cap, const uint8_t key[32],
                       uint64_t ctr, uint64_t ts, uint8_t cmd_id,
                       const uint8_t* params = nullptr, size_t plen = 0) {
    skydeck_signed_cmd_t c{};
    std::memcpy(c.vehicle_id, kVehId, 16);
    c.counter = ctr; c.issued_at = ts; c.cmd = cmd_id;
    c.params_len = plen;
    if (plen > 0 && params) { std::memcpy(c.params, params, plen); }
    c.sig_type = SKYDECK_SIG_HMAC_SHA256; c.signature_len = SKYDECK_HMAC_LEN;
    uint8_t pay[192]; size_t pay_len = 0, out_len = 0;
    CHECK(skydeck_cbor_encode_cmd_payload(&c, pay, sizeof(pay), &pay_len) == SKYDECK_OK);
    skydeck_hmac_sha256(key, 32, pay, pay_len, c.signature);
    CHECK(skydeck_cbor_encode_cmd(&c, out, cap, &out_len) == SKYDECK_OK);
    return out_len;
}

static SimDroneSpec make_archetype(int idx) {
    SimDroneSpec s{};
    s.rc_rate[0] = s.rc_rate[1] = s.rc_rate[2] = 1.0f;
    s.super_rate[0] = s.super_rate[1] = s.super_rate[2] = 0.7f;
    s.expo[0] = s.expo[1] = s.expo[2] = 0.1f;
    s.geofence_radius_m = 200.0f; s.geofence_max_alt_m = 120.0f; s.failsafe_ms = 2000u;
    if (idx == 0) { /* micro-c0 */
        s.mass_kg = 0.249f; s.inertia_diag[0] = 0.0008f; s.inertia_diag[1] = 0.0014f;
        s.inertia_diag[2] = 0.0008f; s.arm_length_m = 0.11f; s.max_thrust_n = 5.4f;
        s.motor_tau_s = 0.055f; s.drag_quad = 0.18f; s.wind_area_m2 = 0.025f;
        s.battery_r_int_ohm = 0.060f; s.battery_mah = 2590u; s.battery_cells = 2u;
        s.gimbal_limits_deg[0] = -90.0f; s.gimbal_limits_deg[1] = 60.0f;
        s.allowed_modes_mask = (1u<<0)|(1u<<1)|(1u<<2)|(1u<<5);
    } else if (idx == 1) { /* cinewhoop-c1 */
        s.mass_kg = 0.380f; s.inertia_diag[0] = 0.0016f; s.inertia_diag[1] = 0.0028f;
        s.inertia_diag[2] = 0.0016f; s.arm_length_m = 0.095f; s.max_thrust_n = 14.9f;
        s.motor_tau_s = 0.032f; s.drag_quad = 0.34f; s.wind_area_m2 = 0.035f;
        s.battery_r_int_ohm = 0.035f; s.battery_mah = 2150u; s.battery_cells = 4u;
        s.gimbal_limits_deg[0] = -85.0f; s.gimbal_limits_deg[1] = 80.0f;
        s.allowed_modes_mask = (1u<<1)|(1u<<2)|(1u<<4)|(1u<<5);
    } else if (idx == 2) { /* fpv-5inch */
        s.mass_kg = 0.650f; s.inertia_diag[0] = 0.0032f; s.inertia_diag[1] = 0.0055f;
        s.inertia_diag[2] = 0.0032f; s.arm_length_m = 0.115f; s.max_thrust_n = 60.5f;
        s.motor_tau_s = 0.018f; s.drag_quad = 0.22f; s.wind_area_m2 = 0.020f;
        s.battery_r_int_ohm = 0.022f; s.battery_mah = 1300u; s.battery_cells = 6u;
        s.gimbal_limits_deg[0] = 15.0f; s.gimbal_limits_deg[1] = 45.0f;
        s.allowed_modes_mask = (1u<<3)|(1u<<4);
    } else { /* industrial-c2 */
        s.mass_kg = 3.500f; s.inertia_diag[0] = 0.085f; s.inertia_diag[1] = 0.140f;
        s.inertia_diag[2] = 0.085f; s.arm_length_m = 0.335f; s.max_thrust_n = 103.0f;
        s.motor_tau_s = 0.095f; s.drag_quad = 0.45f; s.wind_area_m2 = 0.110f;
        s.battery_r_int_ohm = 0.018f; s.battery_mah = 5880u; s.battery_cells = 6u;
        s.gimbal_limits_deg[0] = -120.0f; s.gimbal_limits_deg[1] = 45.0f;
        s.allowed_modes_mask = (1u<<0)|(1u<<1)|(1u<<2)|(1u<<5);
    }
    return s;
}

static bool all_finite(const SimRenderState& st) {
    for (int i = 0; i < 3; ++i) {
        if (!std::isfinite(st.pos[i]) || !std::isfinite(st.vel[i]) || !std::isfinite(st.ang_vel[i])) return false;
    }
    for (int i = 0; i < 4; ++i) {
        if (!std::isfinite(st.quat[i]) || !std::isfinite(st.motor_rpm[i])) return false;
    }
    return std::isfinite(st.gimbal_rad) && std::isfinite(st.battery_volts);
}

static void test_free_fall() {
    uint8_t key[32]; make_key(key);
    SimDroneSpec s = make_archetype(0);
    s.drag_quad = 0.0f; s.wind_area_m2 = 0.0f;
    SimContext* ctx = sim_create(&s, key, 42ULL);
    CHECK(ctx != nullptr);
    sim_reset(ctx, 0.0f, 20.0f, 0.0f);
    SimControlInput in{};
    for (int i = 0; i < 240; ++i) { sim_step(ctx, &in, kDt); }
    SimRenderState st{}; sim_get_render_state(ctx, &st);
    const float expected_drop = 0.5f * 9.80665f * 1.0f * 1.0f;
    const float actual_drop = 20.0f - st.pos[1];
    const float rel_err = std::fabs(actual_drop - expected_drop) / expected_drop;
    CHECK(rel_err < 0.001f);
    CHECK(st.fsm_state == SIM_FSM_DISARMED);
    for (int i = 0; i < 4; ++i) { CHECK(st.motor_rpm[i] == 0.0f); }
    sim_destroy(ctx);

    /* Verify quadratic drag slows real drone drop vs vacuum */
    SimDroneSpec s_drag = make_archetype(0);
    SimContext* ctx_d = sim_create(&s_drag, key, 42ULL);
    sim_reset(ctx_d, 0.0f, 20.0f, 0.0f);
    for (int i = 0; i < 240; ++i) { sim_step(ctx_d, &in, kDt); }
    SimRenderState st_d{}; sim_get_render_state(ctx_d, &st_d);
    CHECK(st_d.pos[1] > st.pos[1]);
    sim_destroy(ctx_d);
}

static void test_continuous_contact_and_collision() {
    uint8_t key[32]; make_key(key);
    SimDroneSpec s = make_archetype(0);
    SimContext* ctx = sim_create(&s, key, 7ULL);
    CHECK(ctx != nullptr);
    sim_reset(ctx, 0.0f, 0.5f, 0.0f);
    SimControlInput in{};
    const float up[3] = {0.0f, 1.0f, 0.0f};
    for (int i = 0; i < 360; ++i) {
        sim_step(ctx, &in, kDt);
        SimRenderState st{}; sim_get_render_state(ctx, &st);
        if (st.pos[1] < 0.0f) { sim_resolve_contact(ctx, up, -st.pos[1], 0.8f); }
    }
    SimRenderState st{}; sim_get_render_state(ctx, &st);
    CHECK(st.pos[1] >= -1e-4f && st.pos[1] <= 0.05f);
    CHECK(std::fabs(st.vel[1]) < 0.05f);
    CHECK(st.fsm_state != SIM_FSM_CRASHED);

    sim_notify_collision(ctx, 3.0f);
    sim_get_render_state(ctx, &st);
    CHECK(st.fsm_state != SIM_FSM_CRASHED);

    sim_notify_collision(ctx, 12.0f);
    sim_get_render_state(ctx, &st);
    CHECK(st.fsm_state == SIM_FSM_CRASHED);
    for (int i = 0; i < 4; ++i) { CHECK(st.motor_rpm[i] == 0.0f); }
    sim_destroy(ctx);
}

static void test_hover_all_archetypes() {
    uint8_t key[32]; make_key(key);
    for (int idx = 0; idx < 4; ++idx) {
        SimDroneSpec s = make_archetype(idx);
        SimContext* ctx = sim_create(&s, key, 100ULL + static_cast<uint64_t>(idx));
        CHECK(ctx != nullptr);
        sim_reset(ctx, 0.0f, 10.0f, 0.0f);
        uint8_t cbor[192];
        size_t clen = sign_cmd(cbor, sizeof(cbor), key, 1ULL, kBaseTs, SKYDECK_CMD_ARM);
        CHECK(sim_apply_signed_cbor(ctx, cbor, clen, kBaseTs) == SKYDECK_OK);
        SimRenderState st{}; sim_get_render_state(ctx, &st);
        CHECK(st.fsm_state == SIM_FSM_ARMED);

        SimControlInput in{};
        const bool is_fpv = (st.flight_mode == SIM_MODE_FPV_ANGLE || st.flight_mode == SIM_MODE_FPV_ACRO);
        in.throttle = is_fpv ? (s.mass_kg * 9.80665f) / s.max_thrust_n : 0.5f;
        uint64_t now = kBaseTs;
        for (int t = 0; t < 720; ++t) {
            if (t % 60 == 0) { sim_heartbeat(ctx, now); }
            sim_step(ctx, &in, kDt);
            now += 4ULL;
        }
        sim_get_render_state(ctx, &st);
        CHECK(all_finite(st));
        CHECK(st.fsm_state == SIM_FSM_ACTIVE);
        CHECK(std::fabs(st.pos[1] - 10.0f) < 0.35f);
        CHECK(std::hypot(st.pos[0], st.pos[2]) < 0.35f);
        for (int m = 0; m < 4; ++m) { CHECK(st.motor_rpm[m] > 100.0f); }
        uint8_t tel[256];
        CHECK(sim_encode_telemetry_cbor(ctx, now, tel, sizeof(tel)) > 0u);
        sim_destroy(ctx);
    }
}

static void test_stability_battery_rtl_gps_fault() {
    uint8_t key[32]; make_key(key);
    /* 1. Extreme inputs & variable dt -> 0 NaN/Inf */
    SimDroneSpec fpv = make_archetype(2);
    SimContext* c1 = sim_create(&fpv, key, 99ULL);
    sim_reset(c1, 0.0f, 15.0f, 0.0f);
    uint8_t cbor[192];
    size_t clen = sign_cmd(cbor, sizeof(cbor), key, 1ULL, kBaseTs, SKYDECK_CMD_ARM);
    CHECK(sim_apply_signed_cbor(c1, cbor, clen, kBaseTs) == SKYDECK_OK);
    const float nan_v = std::numeric_limits<float>::quiet_NaN();
    const float inf_v = std::numeric_limits<float>::infinity();
    const float dts[] = {0.0f, -0.5f, 1e-5f, 0.001f, 0.016f, 0.05f, 0.5f, nan_v, inf_v};
    for (int i = 0; i < 90; ++i) {
        SimControlInput bad{};
        bad.throttle = (i % 3 == 0) ? nan_v : (i % 3 == 1 ? 100.0f : -50.0f);
        bad.pitch = (i % 2 == 0) ? inf_v : -1e6f;
        bad.roll = -inf_v; bad.yaw = nan_v; bad.gimbal_pitch = 999.0f;
        sim_step(c1, &bad, dts[i % 9]);
        SimRenderState st{}; sim_get_render_state(c1, &st);
        CHECK(all_finite(st));
        const float qn = std::sqrt(st.quat[0]*st.quat[0] + st.quat[1]*st.quat[1] +
                                   st.quat[2]*st.quat[2] + st.quat[3]*st.quat[3]);
        CHECK(std::fabs(qn - 1.0f) < 1e-3f);
    }

    /* 2. Monotonic battery sag under sustained load */
    sim_reset(c1, 0.0f, 15.0f, 0.0f);
    SimRenderState s_idle{}; sim_get_render_state(c1, &s_idle);
    clen = sign_cmd(cbor, sizeof(cbor), key, 2ULL, kBaseTs + 100ULL, SKYDECK_CMD_ARM);
    CHECK(sim_apply_signed_cbor(c1, cbor, clen, kBaseTs + 100ULL) == SKYDECK_OK);
    SimControlInput full_in{}; full_in.throttle = 0.85f;
    float prev_v = s_idle.battery_volts;
    for (int t = 0; t < 240; ++t) {
        sim_step(c1, &full_in, kDt);
        SimRenderState st{}; sim_get_render_state(c1, &st);
        if (t > 20) { CHECK(st.battery_volts <= prev_v + 1e-4f); prev_v = st.battery_volts; }
    }
    SimRenderState s_load{}; sim_get_render_state(c1, &s_load);
    CHECK(s_load.battery_volts < s_idle.battery_volts - 0.1f);
    sim_destroy(c1);

    /* 3. RTL convergence under 10 m/s lateral wind + GPS loss fault */
    SimDroneSpec dji = make_archetype(0);
    SimContext* c2 = sim_create(&dji, key, 1234ULL);
    sim_reset(c2, 0.0f, 10.0f, 0.0f);
    clen = sign_cmd(cbor, sizeof(cbor), key, 1ULL, kBaseTs, SKYDECK_CMD_ARM);
    CHECK(sim_apply_signed_cbor(c2, cbor, clen, kBaseTs) == SKYDECK_OK);
    uint64_t now = kBaseTs;
    /* Fly away along +X for 3 s */
    SimControlInput fly{}; fly.throttle = 0.5f; fly.roll = 1.0f;
    for (int t = 0; t < 720; ++t) {
        if (t % 60 == 0) { sim_heartbeat(c2, now); }
        sim_step(c2, &fly, kDt); now += 4ULL;
    }
    SimRenderState s_far{}; sim_get_render_state(c2, &s_far);
    CHECK(std::hypot(s_far.pos[0], s_far.pos[2]) > 8.0f);

    /* Trigger RTL under 10 m/s lateral wind on +Z */
    const float wind[3] = {0.0f, 0.0f, 10.0f};
    sim_set_environment(c2, wind, 0.4f);
    clen = sign_cmd(cbor, sizeof(cbor), key, 2ULL, now, SKYDECK_CMD_RTL);
    CHECK(sim_apply_signed_cbor(c2, cbor, clen, now) == SKYDECK_OK);
    SimControlInput neutral{}; neutral.throttle = 0.5f;
    for (int t = 0; t < 3600; ++t) {
        if (t % 60 == 0) { sim_heartbeat(c2, now); }
        sim_step(c2, &neutral, kDt); now += 4ULL;
    }
    SimRenderState s_home{}; sim_get_render_state(c2, &s_home);
    CHECK(s_home.fsm_state == SIM_FSM_RTL);
    CHECK(std::hypot(s_home.pos[0], s_home.pos[2]) < 1.0f);
    CHECK(s_home.gps_fix == 1u);

    /* Inject GPS loss -> gps_fix == 0 and SIM_MODE_ATTI */
    CHECK(sim_inject_fault(c2, SIM_FAULT_GPS_LOSS) == SKYDECK_OK);
    SimRenderState s_gps{}; sim_get_render_state(c2, &s_gps);
    CHECK(s_gps.gps_fix == 0u);
    CHECK(s_gps.flight_mode == SIM_MODE_ATTI);
    CHECK((s_gps.active_faults_mask & SIM_FAULT_GPS_LOSS) != 0u);
    sim_destroy(c2);
}

int main() {
    test_free_fall();
    test_continuous_contact_and_collision();
    test_hover_all_archetypes();
    test_stability_battery_rtl_gps_fault();
    return 0;
}
