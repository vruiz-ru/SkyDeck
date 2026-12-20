#include "sim_sdbox.h"

#include <cmath>
#include <cstdint>
#include <cstring>

namespace {

void put_le(uint8_t* p, uint64_t v, int n) {
    for (int i = 0; i < n; ++i) { p[i] = static_cast<uint8_t>((v >> (8 * i)) & 0xFFu); }
}

uint64_t get_le(const uint8_t* p, int n) {
    uint64_t v = 0ULL;
    for (int i = 0; i < n; ++i) { v |= static_cast<uint64_t>(p[i]) << (8 * i); }
    return v;
}

int write_record(SdboxWriter* w, uint8_t type, uint32_t tick,
                 const void* payload, size_t plen) {
    if (w == nullptr || w->buf == nullptr || plen > 0xFFFFu) { return -1; }
    if (w->len + SDBOX_RECORD_HDR_SIZE + plen > w->cap) { return -1; }
    uint8_t* p = w->buf + w->len;
    p[0] = type; p[1] = 0u;
    put_le(p + 2, plen, 2);
    put_le(p + 4, tick, 4);
    if (plen > 0u && payload != nullptr) {
        std::memcpy(p + SDBOX_RECORD_HDR_SIZE, payload, plen);
    }
    w->len += SDBOX_RECORD_HDR_SIZE + plen;
    return 0;
}

}  // namespace

extern "C" {

void sdbox_header_init(SdboxHeader* hdr, uint64_t rng_seed,
                       const uint8_t spec_sha256[32],
                       uint64_t map_id_hash, uint32_t flags) {
    if (hdr == nullptr) { return; }
    std::memset(hdr, 0, sizeof(*hdr));
    std::memcpy(hdr->magic, "SDBX", 4u);
    hdr->version = SDBOX_VERSION_V1;
    hdr->tick_hz = SDBOX_TICK_HZ;
    hdr->rng_seed = rng_seed;
    if (spec_sha256 != nullptr) { std::memcpy(hdr->drone_spec_sha256, spec_sha256, 32u); }
    hdr->map_id_hash = map_id_hash;
    hdr->flags = flags;
}

int sdbox_header_encode(const SdboxHeader* hdr, uint8_t out_64b[64]) {
    if (hdr == nullptr || out_64b == nullptr) { return -1; }
    std::memcpy(out_64b, hdr->magic, 4u);
    put_le(out_64b + 4, hdr->version, 2);
    put_le(out_64b + 6, hdr->tick_hz, 2);
    put_le(out_64b + 8, hdr->rng_seed, 8);
    std::memcpy(out_64b + 16, hdr->drone_spec_sha256, 32u);
    put_le(out_64b + 48, hdr->map_id_hash, 8);
    put_le(out_64b + 56, hdr->flags, 4);
    put_le(out_64b + 60, hdr->reserved, 4);
    return 0;
}

int sdbox_header_decode(const uint8_t in_64b[64], SdboxHeader* out_hdr) {
    if (in_64b == nullptr || out_hdr == nullptr) { return -1; }
    if (std::memcmp(in_64b, "SDBX", 4u) != 0) { return -1; }
    std::memcpy(out_hdr->magic, in_64b, 4u);
    out_hdr->version = static_cast<uint16_t>(get_le(in_64b + 4, 2));
    out_hdr->tick_hz = static_cast<uint16_t>(get_le(in_64b + 6, 2));
    out_hdr->rng_seed = get_le(in_64b + 8, 8);
    std::memcpy(out_hdr->drone_spec_sha256, in_64b + 16, 32u);
    out_hdr->map_id_hash = get_le(in_64b + 48, 8);
    out_hdr->flags = static_cast<uint32_t>(get_le(in_64b + 56, 4));
    out_hdr->reserved = static_cast<uint32_t>(get_le(in_64b + 60, 4));
    return (out_hdr->version == SDBOX_VERSION_V1 && out_hdr->tick_hz == SDBOX_TICK_HZ) ? 0 : -1;
}

int sdbox_writer_init(SdboxWriter* w, uint8_t* buf, size_t cap, const SdboxHeader* hdr) {
    if (w == nullptr || buf == nullptr || hdr == nullptr || cap < SDBOX_HEADER_SIZE) { return -1; }
    w->buf = buf; w->cap = cap; w->len = SDBOX_HEADER_SIZE;
    return sdbox_header_encode(hdr, buf);
}

int sdbox_writer_write_input(SdboxWriter* w, uint32_t tick, const SimControlInput* input) {
    return (input != nullptr) ? write_record(w, SDBOX_REC_INPUT_FRAME, tick, input, sizeof(*input)) : -1;
}

int sdbox_writer_write_cmd(SdboxWriter* w, uint32_t tick, uint64_t now_ms,
                           const uint8_t* cbor, size_t cbor_len) {
    if (w == nullptr || cbor == nullptr || cbor_len == 0u || cbor_len > 512u) { return -1; }
    uint8_t tmp[520];
    put_le(tmp, now_ms, 8);
    std::memcpy(tmp + 8, cbor, cbor_len);
    return write_record(w, SDBOX_REC_SIGNED_CMD, tick, tmp, 8u + cbor_len);
}

int sdbox_writer_write_fault(SdboxWriter* w, uint32_t tick, uint32_t fault_mask) {
    uint8_t raw[4]; put_le(raw, fault_mask, 4);
    return write_record(w, SDBOX_REC_FAULT_EVENT, tick, raw, sizeof(raw));
}

int sdbox_writer_write_keyframe(SdboxWriter* w, uint32_t tick, const SimRenderState* state) {
    return (state != nullptr) ? write_record(w, SDBOX_REC_STATE_KEYFRAME, tick, state, sizeof(*state)) : -1;
}

int sdbox_writer_maybe_keyframe(SdboxWriter* w, uint32_t tick, const SimRenderState* state) {
    return (tick % SDBOX_KEYFRAME_INTERVAL == 0u) ? sdbox_writer_write_keyframe(w, tick, state) : 0;
}

int sdbox_reader_init(SdboxReader* r, const uint8_t* buf, size_t len, SdboxHeader* out_hdr) {
    if (r == nullptr || buf == nullptr || out_hdr == nullptr || len < SDBOX_HEADER_SIZE) { return -1; }
    if (sdbox_header_decode(buf, out_hdr) != 0) { return -1; }
    r->buf = buf; r->len = len; r->pos = SDBOX_HEADER_SIZE;
    return 0;
}

int sdbox_reader_next(SdboxReader* r, SdboxRecordView* out_rec) {
    if (r == nullptr || out_rec == nullptr) { return -1; }
    if (r->pos == r->len) { return 0; }
    if (r->pos + SDBOX_RECORD_HDR_SIZE > r->len) { return -1; }
    const uint8_t* p = r->buf + r->pos;
    const uint16_t plen = static_cast<uint16_t>(get_le(p + 2, 2));
    if (r->pos + SDBOX_RECORD_HDR_SIZE + plen > r->len) { return -1; }
    out_rec->type = p[0];
    out_rec->tick = static_cast<uint32_t>(get_le(p + 4, 4));
    out_rec->payload = p + SDBOX_RECORD_HDR_SIZE;
    out_rec->payload_len = plen;
    r->pos += SDBOX_RECORD_HDR_SIZE + plen;
    return 1;
}

int sdbox_replay(const uint8_t* buf, size_t len, const SimDroneSpec* spec,
                 const uint8_t hmac_key[32], float home_x, float home_y, float home_z,
                 SimRenderState* out_final_state, uint32_t* out_keyframes_checked) {
    SdboxReader r{}; SdboxHeader hdr{};
    if (spec == nullptr || sdbox_reader_init(&r, buf, len, &hdr) != 0) { return -1; }
    SimContext* ctx = sim_create(spec, hmac_key, hdr.rng_seed);
    if (ctx == nullptr) { return -1; }
    sim_reset(ctx, home_x, home_y, home_z);

    uint32_t kf_ok = 0u; SdboxRecordView rec{}; int st = 0;
    const float dt = 1.0f / static_cast<float>(hdr.tick_hz);
    while ((st = sdbox_reader_next(&r, &rec)) == 1) {
        if (rec.type == SDBOX_REC_INPUT_FRAME && rec.payload_len == sizeof(SimControlInput)) {
            SimControlInput in{}; std::memcpy(&in, rec.payload, sizeof(in));
            sim_step(ctx, &in, dt);
        } else if (rec.type == SDBOX_REC_SIGNED_CMD && rec.payload_len > 8u) {
            (void)sim_apply_signed_cbor(ctx, rec.payload + 8, rec.payload_len - 8u, get_le(rec.payload, 8));
        } else if (rec.type == SDBOX_REC_FAULT_EVENT && rec.payload_len == 4u) {
            (void)sim_inject_fault(ctx, static_cast<uint32_t>(get_le(rec.payload, 4)));
        } else if (rec.type == SDBOX_REC_STATE_KEYFRAME && rec.payload_len == sizeof(SimRenderState)) {
            SimRenderState recorded{}, live{};
            std::memcpy(&recorded, rec.payload, sizeof(recorded));
            sim_get_render_state(ctx, &live);
            for (int i = 0; i < 3; ++i) {
                if (std::fabs(recorded.pos[i] - live.pos[i]) > 1e-5f) { sim_destroy(ctx); return -2; }
            }
            ++kf_ok;
        }
    }
    if (out_final_state != nullptr) { sim_get_render_state(ctx, out_final_state); }
    if (out_keyframes_checked != nullptr) { *out_keyframes_checked = kf_ok; }
    sim_destroy(ctx);
    return (st == 0) ? 0 : -1;
}

}  // extern "C"
