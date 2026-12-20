#include "sim_core_api.h"
#include "sim_sdbox.h"
#include "skydeck_crypto.h"
#include "skydeck_proto.h"

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>

#define CHECK(cond) do { if (!(cond)) { \
    std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); \
    std::exit(EXIT_FAILURE); } } while (0)

static const uint8_t kVehId[16] = {
    'S','K','Y','D','E','C','K','-','V','E','H','-','0','0','0','1'
};
static const uint64_t kBaseTs = 1700000000000ULL;
static constexpr float kDt = 1.0f / 240.0f;

static SimDroneSpec make_archetype(int idx) {
    SimDroneSpec s{};
    s.rc_rate[0] = s.rc_rate[1] = s.rc_rate[2] = 1.0f;
    s.super_rate[0] = s.super_rate[1] = s.super_rate[2] = 0.7f;
    s.expo[0] = s.expo[1] = s.expo[2] = 0.1f;
    s.geofence_radius_m = 300.0f; s.geofence_max_alt_m = 120.0f; s.failsafe_ms = 0u;
    if (idx == 0) {
        s.mass_kg = 0.249f; s.inertia_diag[0] = 0.0008f; s.inertia_diag[1] = 0.0014f;
        s.inertia_diag[2] = 0.0008f; s.arm_length_m = 0.11f; s.max_thrust_n = 5.4f;
        s.motor_tau_s = 0.055f; s.drag_quad = 0.18f; s.wind_area_m2 = 0.025f;
        s.battery_r_int_ohm = 0.060f; s.battery_mah = 2590u; s.battery_cells = 2u;
        s.gimbal_limits_deg[0] = -90.0f; s.gimbal_limits_deg[1] = 60.0f;
        s.allowed_modes_mask = (1u<<0)|(1u<<1)|(1u<<2)|(1u<<5);
    } else if (idx == 1) {
        s.mass_kg = 0.380f; s.inertia_diag[0] = 0.0016f; s.inertia_diag[1] = 0.0028f;
        s.inertia_diag[2] = 0.0016f; s.arm_length_m = 0.095f; s.max_thrust_n = 14.9f;
        s.motor_tau_s = 0.032f; s.drag_quad = 0.34f; s.wind_area_m2 = 0.035f;
        s.battery_r_int_ohm = 0.035f; s.battery_mah = 2150u; s.battery_cells = 4u;
        s.gimbal_limits_deg[0] = -85.0f; s.gimbal_limits_deg[1] = 80.0f;
        s.allowed_modes_mask = (1u<<1)|(1u<<2)|(1u<<4)|(1u<<5);
    } else if (idx == 2) {
        s.mass_kg = 0.650f; s.inertia_diag[0] = 0.0032f; s.inertia_diag[1] = 0.0055f;
        s.inertia_diag[2] = 0.0032f; s.arm_length_m = 0.115f; s.max_thrust_n = 60.5f;
        s.motor_tau_s = 0.018f; s.drag_quad = 0.22f; s.wind_area_m2 = 0.020f;
        s.battery_r_int_ohm = 0.022f; s.battery_mah = 1300u; s.battery_cells = 6u;
        s.gimbal_limits_deg[0] = 15.0f; s.gimbal_limits_deg[1] = 45.0f;
        s.allowed_modes_mask = (1u<<3)|(1u<<4);
    } else {
        s.mass_kg = 3.500f; s.inertia_diag[0] = 0.085f; s.inertia_diag[1] = 0.140f;
        s.inertia_diag[2] = 0.085f; s.arm_length_m = 0.335f; s.max_thrust_n = 103.0f;
        s.motor_tau_s = 0.095f; s.drag_quad = 0.45f; s.wind_area_m2 = 0.110f;
        s.battery_r_int_ohm = 0.018f; s.battery_mah = 5880u; s.battery_cells = 6u;
        s.gimbal_limits_deg[0] = -120.0f; s.gimbal_limits_deg[1] = 45.0f;
        s.allowed_modes_mask = (1u<<0)|(1u<<1)|(1u<<2)|(1u<<5);
    }
    return s;
}

static size_t sign_arm(uint8_t* out, size_t cap, const uint8_t key[32], uint64_t ts) {
    skydeck_signed_cmd_t c{};
    std::memcpy(c.vehicle_id, kVehId, 16);
    c.counter = 1ULL; c.issued_at = ts; c.cmd = SKYDECK_CMD_ARM;
    c.sig_type = SKYDECK_SIG_HMAC_SHA256; c.signature_len = SKYDECK_HMAC_LEN;
    uint8_t pay[192]; size_t pay_len = 0, out_len = 0;
    CHECK(skydeck_cbor_encode_cmd_payload(&c, pay, sizeof(pay), &pay_len) == SKYDECK_OK);
    skydeck_hmac_sha256(key, 32, pay, pay_len, c.signature);
    CHECK(skydeck_cbor_encode_cmd(&c, out, cap, &out_len) == SKYDECK_OK);
    return out_len;
}

static void test_sdbox_header_vector() {
    static_assert(sizeof(SdboxHeader) == 64, "SdboxHeader must be 64 bytes");
    const std::string path =
        std::string(SKYDECK_SOURCE_DIR) + "/specs/test-vectors/sdbox_header_64b.bin";
    std::ifstream in(path, std::ios::binary | std::ios::ate);
    CHECK(in.good());
    const std::streamsize sz = in.tellg();
    CHECK(sz == 64);
    in.seekg(0, std::ios::beg);
    uint8_t raw[64] = {};
    in.read(reinterpret_cast<char*>(raw), 64);
    CHECK(in.gcount() == 64);

    SdboxHeader hdr{};
    CHECK(sdbox_header_decode(raw, &hdr) == 0);
    CHECK(std::memcmp(hdr.magic, "SDBX", 4) == 0);
    CHECK(hdr.version == SDBOX_VERSION_V1);
    CHECK(hdr.tick_hz == SDBOX_TICK_HZ);
    CHECK(hdr.rng_seed == 0x0102030405060708ULL);
    CHECK(hdr.map_id_hash == 0x1122334455667788ULL);
}

static void run_golden_flight(int idx) {
    uint8_t key[32];
    for (uint8_t i = 0; i < 32; ++i) { key[i] = i; }
    SimDroneSpec spec = make_archetype(idx);
    const uint64_t seed = 0xCAFEBABE00000001ULL + static_cast<uint64_t>(idx);

    uint8_t spec_hash[32] = {};
    skydeck_sha256(reinterpret_cast<const uint8_t*>(&spec), sizeof(spec), spec_hash);

    SdboxHeader hdr{};
    sdbox_header_init(&hdr, seed, spec_hash, 0xABCD0000ULL + static_cast<uint64_t>(idx), 0u);
    std::vector<uint8_t> buf(131072u, 0u);
    SdboxWriter w{};
    CHECK(sdbox_writer_init(&w, buf.data(), buf.size(), &hdr) == 0);

    SimContext* ctx = sim_create(&spec, key, seed);
    CHECK(ctx != nullptr);
    sim_reset(ctx, 0.0f, 10.0f, 0.0f);

    uint8_t arm_cbor[192];
    const size_t arm_len = sign_arm(arm_cbor, sizeof(arm_cbor), key, kBaseTs);
    CHECK(sim_apply_signed_cbor(ctx, arm_cbor, arm_len, kBaseTs) == SKYDECK_OK);
    CHECK(sdbox_writer_write_cmd(&w, 0u, kBaseTs, arm_cbor, arm_len) == 0);

    SimRenderState st0{}; sim_get_render_state(ctx, &st0);
    CHECK(sdbox_writer_maybe_keyframe(&w, 0u, &st0) == 0);

    const bool is_fpv = (st0.flight_mode == SIM_MODE_FPV_ANGLE || st0.flight_mode == SIM_MODE_FPV_ACRO);
    const float base_thr = is_fpv ? (spec.mass_kg * 9.80665f) / spec.max_thrust_n + 0.02f : 0.55f;

    /* 6.0 s = 1440 ticks (> 1200 so keyframe at tick 1200 is emitted) */
    for (uint32_t tick = 1u; tick <= 1440u; ++tick) {
        if (tick == 300u) {
            (void)sim_inject_fault(ctx, SIM_FAULT_WIND_GUST);
            CHECK(sdbox_writer_write_fault(&w, tick, SIM_FAULT_WIND_GUST) == 0);
        }
        SimControlInput in{};
        in.throttle = base_thr;
        in.pitch = (tick < 600u) ? 0.35f : -0.2f;
        in.roll = (tick >= 400u && tick < 1000u) ? 0.25f : -0.15f;
        in.yaw = (tick % 480u < 240u) ? 0.2f : -0.2f;
        CHECK(sdbox_writer_write_input(&w, tick, &in) == 0);
        sim_step(ctx, &in, kDt);
        SimRenderState st{}; sim_get_render_state(ctx, &st);
        if (tick % SDBOX_KEYFRAME_INTERVAL == 0u) {
            CHECK(sdbox_writer_maybe_keyframe(&w, tick, &st) == 0);
        }
    }

    SimRenderState live_end{}; sim_get_render_state(ctx, &live_end);
    sim_destroy(ctx);

    SimRenderState replay_end{};
    uint32_t keyframes_checked = 0u;
    CHECK(sdbox_replay(buf.data(), w.len, &spec, key, 0.0f, 10.0f, 0.0f,
                       &replay_end, &keyframes_checked) == 0);
    CHECK(keyframes_checked >= 2u);
    for (int i = 0; i < 3; ++i) {
        CHECK(std::fabs(live_end.pos[i] - replay_end.pos[i]) < 1e-6f);
        CHECK(std::fabs(live_end.vel[i] - replay_end.vel[i]) < 1e-6f);
    }
    for (int i = 0; i < 4; ++i) {
        CHECK(std::fabs(live_end.quat[i] - replay_end.quat[i]) < 1e-6f);
    }
}

int main() {
    test_sdbox_header_vector();
    for (int i = 0; i < 4; ++i) { run_golden_flight(i); }
    return 0;
}
