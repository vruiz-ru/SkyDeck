#include "sim_core_api.h"

#include <cstring>

struct SimContext {
    uint64_t rng_seed;
};

uint32_t sim_get_abi_version(void) {
    return SIM_CORE_ABI_VERSION;
}

SimContext* sim_create(const SimDroneSpec* spec, const uint8_t hmac_key[32], uint64_t rng_seed) {
    (void)spec;
    (void)hmac_key;
    (void)rng_seed;
    return nullptr;
}

void sim_destroy(SimContext* ctx) {
    (void)ctx;
}

void sim_reset(SimContext* ctx, float home_x, float home_y, float home_z) {
    (void)ctx;
    (void)home_x;
    (void)home_y;
    (void)home_z;
}

void sim_step(SimContext* ctx, const SimControlInput* input, float dt_sec) {
    (void)ctx;
    (void)input;
    (void)dt_sec;
}

void sim_resolve_contact(SimContext* ctx, const float normal[3], float penetration_m, float friction) {
    (void)ctx;
    (void)normal;
    (void)penetration_m;
    (void)friction;
}

void sim_notify_collision(SimContext* ctx, float impact_g) {
    (void)ctx;
    (void)impact_g;
}

void sim_set_environment(SimContext* ctx, const float wind_ms[3], float turbulence) {
    (void)ctx;
    (void)wind_ms;
    (void)turbulence;
}

int32_t sim_inject_fault(SimContext* ctx, uint32_t fault_mask) {
    (void)ctx;
    (void)fault_mask;
#if !defined(SKYDECK_TARGET_SIM) || (SKYDECK_TARGET_SIM == 0)
    return -8;
#else
    return 0;
#endif
}

void sim_heartbeat(SimContext* ctx, uint64_t now_ms) {
    (void)ctx;
    (void)now_ms;
}

int32_t sim_apply_signed_cbor(SimContext* ctx, const uint8_t* cbor_buf, size_t cbor_len, uint64_t now_ms) {
    (void)ctx;
    (void)cbor_buf;
    (void)cbor_len;
    (void)now_ms;
    return 0;
}

void sim_get_render_state(const SimContext* ctx, SimRenderState* out_state) {
    (void)ctx;
    if (out_state != nullptr) {
        std::memset(out_state, 0, sizeof(*out_state));
    }
}

size_t sim_encode_telemetry_cbor(SimContext* ctx, uint64_t now_ms, uint8_t* out_buf, size_t out_cap) {
    (void)ctx;
    (void)now_ms;
    (void)out_buf;
    (void)out_cap;
    return 0u;
}
