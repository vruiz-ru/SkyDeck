#include "skydeck_crypto.h"
#include "skydeck_proto.h"

#include <string.h>

#define CBOR_UINT  0u
#define CBOR_BSTR  2u
#define CBOR_ARRAY 4u
#define CBOR_MAP   5u

static int w_head(uint8_t* buf, size_t cap, size_t* off, uint8_t major, uint64_t val) {
    size_t extra = 0u;
    uint8_t ai = 0u;
    if (val < 24u) { ai = (uint8_t)val; }
    else if (val <= 0xFFu) { ai = 24u; extra = 1u; }
    else if (val <= 0xFFFFu) { ai = 25u; extra = 2u; }
    else if (val <= 0xFFFFFFFFu) { ai = 26u; extra = 4u; }
    else { ai = 27u; extra = 8u; }
    if ((cap - *off) < (1u + extra)) { return -1; }
    buf[(*off)++] = (uint8_t)((major << 5) | ai);
    for (size_t i = 0u; i < extra; ++i) {
        buf[(*off)++] = (uint8_t)(val >> ((extra - 1u - i) * 8u));
    }
    return 0;
}

static int w_kuint(uint8_t* b, size_t cap, size_t* off, uint64_t k, uint64_t v) {
    return (w_head(b, cap, off, CBOR_UINT, k) == 0 && w_head(b, cap, off, CBOR_UINT, v) == 0) ? 0 : -1;
}

static int w_kbstr(uint8_t* b, size_t cap, size_t* off, uint64_t k, const uint8_t* d, size_t n) {
    if ((w_head(b, cap, off, CBOR_UINT, k) != 0) || (w_head(b, cap, off, CBOR_BSTR, n) != 0) ||
        ((cap - *off) < n) || ((n > 0u) && (d == NULL))) {
        return -1;
    }
    if (n > 0u) {
        memcpy(b + *off, d, n);
        *off += n;
    }
    return 0;
}

static int w_f32(uint8_t* b, size_t cap, size_t* off, float v) {
    if ((cap - *off) < 5u) { return -1; }
    uint32_t bits = 0u;
    memcpy(&bits, &v, sizeof(bits));
    b[(*off)++] = 0xFAu;
    b[(*off)++] = (uint8_t)(bits >> 24);
    b[(*off)++] = (uint8_t)(bits >> 16);
    b[(*off)++] = (uint8_t)(bits >> 8);
    b[(*off)++] = (uint8_t)(bits);
    return 0;
}

static int r_head(const uint8_t* buf, size_t len, size_t* off, uint8_t major, uint64_t* out) {
    if (*off >= len) { return -1; }
    uint8_t head = buf[(*off)++];
    if ((head >> 5) != major) { return -1; }
    uint8_t ai = (uint8_t)(head & 0x1Fu);
    if (ai < 24u) { *out = (uint64_t)ai; return 0; }
    size_t extra = (ai == 24u) ? 1u : (ai == 25u) ? 2u : (ai == 26u) ? 4u : (ai == 27u) ? 8u : 0u;
    if ((extra == 0u) || ((len - *off) < extra)) { return -1; }
    uint64_t v = 0u;
    for (size_t i = 0u; i < extra; ++i) {
        v = (v << 8) | (uint64_t)buf[(*off)++];
    }
    if (((ai == 24u) && (v < 24u)) || ((ai == 25u) && (v <= 0xFFu)) ||
        ((ai == 26u) && (v <= 0xFFFFu)) || ((ai == 27u) && (v <= 0xFFFFFFFFu))) {
        return -1;
    }
    *out = v;
    return 0;
}

static int r_kuint(const uint8_t* b, size_t len, size_t* off, uint64_t key, uint64_t* out) {
    uint64_t k = 0u;
    return ((r_head(b, len, off, CBOR_UINT, &k) == 0) && (k == key) &&
            (r_head(b, len, off, CBOR_UINT, out) == 0)) ? 0 : -1;
}

static int r_kbstr(const uint8_t* b, size_t len, size_t* off, uint64_t key,
                   uint8_t* out, size_t max_cap, size_t* out_len) {
    uint64_t k = 0u, blen = 0u;
    if ((r_head(b, len, off, CBOR_UINT, &k) != 0) || (k != key) ||
        (r_head(b, len, off, CBOR_BSTR, &blen) != 0) ||
        (blen > (uint64_t)max_cap) || (blen > (uint64_t)(len - *off))) {
        return -1;
    }
    if (blen > 0u) {
        memcpy(out, b + *off, (size_t)blen);
        *off += (size_t)blen;
    }
    *out_len = (size_t)blen;
    return 0;
}

static int encode_cmd_1_to_6(const skydeck_signed_cmd_t* c, uint8_t* b, size_t cap, size_t* off) {
    if ((c->params_len > SKYDECK_MAX_PARAMS_LEN) ||
        (c->cmd < SKYDECK_CMD_ARM) || (c->cmd > SKYDECK_CMD_EMERGENCY_STOP)) {
        return -1;
    }
    if (w_kbstr(b, cap, off, SKYDECK_CMD_KEY_VEHICLE_ID, c->vehicle_id, SKYDECK_VEHICLE_ID_LEN) != 0 ||
        w_kuint(b, cap, off, SKYDECK_CMD_KEY_COUNTER, c->counter) != 0 ||
        w_kuint(b, cap, off, SKYDECK_CMD_KEY_ISSUED_AT, c->issued_at) != 0 ||
        w_kuint(b, cap, off, SKYDECK_CMD_KEY_CMD, c->cmd) != 0 ||
        w_kbstr(b, cap, off, SKYDECK_CMD_KEY_PARAMS, c->params, c->params_len) != 0 ||
        w_kuint(b, cap, off, SKYDECK_CMD_KEY_SIG_TYPE, c->sig_type) != 0) {
        return -1;
    }
    return 0;
}

skydeck_err_t skydeck_cbor_decode_cmd(const uint8_t* buf, size_t len, skydeck_signed_cmd_t* out) {
    if ((buf == NULL) || (out == NULL) || (len == 0u)) {
        return ERR_MALFORMED_CBOR;
    }
    memset(out, 0, sizeof(*out));
    size_t off = 0u, blen = 0u;
    uint64_t map_len = 0u, cmd_val = 0u, st_val = 0u;

    if ((r_head(buf, len, &off, CBOR_MAP, &map_len) != 0) || (map_len != 7u) ||
        (r_kbstr(buf, len, &off, SKYDECK_CMD_KEY_VEHICLE_ID, out->vehicle_id,
                 SKYDECK_VEHICLE_ID_LEN, &blen) != 0) || (blen != SKYDECK_VEHICLE_ID_LEN) ||
        (r_kuint(buf, len, &off, SKYDECK_CMD_KEY_COUNTER, &out->counter) != 0) ||
        (r_kuint(buf, len, &off, SKYDECK_CMD_KEY_ISSUED_AT, &out->issued_at) != 0) ||
        (r_kuint(buf, len, &off, SKYDECK_CMD_KEY_CMD, &cmd_val) != 0) ||
        (cmd_val < SKYDECK_CMD_ARM) || (cmd_val > SKYDECK_CMD_EMERGENCY_STOP) ||
        (r_kbstr(buf, len, &off, SKYDECK_CMD_KEY_PARAMS, out->params,
                 SKYDECK_MAX_PARAMS_LEN, &out->params_len) != 0) ||
        (r_kuint(buf, len, &off, SKYDECK_CMD_KEY_SIG_TYPE, &st_val) != 0) ||
        ((st_val != SKYDECK_SIG_HMAC_SHA256) && (st_val != SKYDECK_SIG_ED25519))) {
        return ERR_MALFORMED_CBOR;
    }
    out->cmd      = (uint8_t)cmd_val;
    out->sig_type = (uint8_t)st_val;
    size_t want = (out->sig_type == SKYDECK_SIG_HMAC_SHA256) ? SKYDECK_HMAC_LEN : SKYDECK_MAX_SIG_LEN;
    if ((r_kbstr(buf, len, &off, SKYDECK_CMD_KEY_SIGNATURE, out->signature,
                 SKYDECK_MAX_SIG_LEN, &out->signature_len) != 0) ||
        (out->signature_len != want) || (off != len)) {
        return ERR_MALFORMED_CBOR;
    }
    return SKYDECK_OK;
}

skydeck_err_t skydeck_cbor_encode_cmd_payload(const skydeck_signed_cmd_t* cmd,
                                              uint8_t* out_buf, size_t out_cap, size_t* out_len) {
    if ((cmd == NULL) || (out_buf == NULL) || (out_len == NULL)) { return ERR_MALFORMED_CBOR; }
    size_t off = 0u;
    if ((w_head(out_buf, out_cap, &off, CBOR_MAP, 6u) != 0) ||
        (encode_cmd_1_to_6(cmd, out_buf, out_cap, &off) != 0)) {
        return ERR_MALFORMED_CBOR;
    }
    *out_len = off;
    return SKYDECK_OK;
}

skydeck_err_t skydeck_cbor_encode_cmd(const skydeck_signed_cmd_t* cmd,
                                      uint8_t* out_buf, size_t out_cap, size_t* out_len) {
    if ((cmd == NULL) || (out_buf == NULL) || (out_len == NULL) ||
        (cmd->signature_len > SKYDECK_MAX_SIG_LEN)) {
        return ERR_MALFORMED_CBOR;
    }
    size_t off = 0u;
    if ((w_head(out_buf, out_cap, &off, CBOR_MAP, 7u) != 0) ||
        (encode_cmd_1_to_6(cmd, out_buf, out_cap, &off) != 0) ||
        (w_kbstr(out_buf, out_cap, &off, SKYDECK_CMD_KEY_SIGNATURE,
                 cmd->signature, cmd->signature_len) != 0)) {
        return ERR_MALFORMED_CBOR;
    }
    *out_len = off;
    return SKYDECK_OK;
}

skydeck_err_t skydeck_cbor_encode_telemetry(const skydeck_telemetry_t* t,
                                            const uint8_t hmac_key[SKYDECK_HMAC_LEN],
                                            uint8_t* out_buf, size_t out_cap, size_t* out_len) {
    if ((t == NULL) || (out_buf == NULL) || (out_len == NULL)) { return ERR_MALFORMED_CBOR; }
    uint8_t p[128];
    size_t poff = 0u;
    if (w_head(p, sizeof(p), &poff, CBOR_MAP, 9u) != 0 ||
        w_kbstr(p, sizeof(p), &poff, SKYDECK_TEL_KEY_VEHICLE_ID, t->vehicle_id, SKYDECK_VEHICLE_ID_LEN) != 0 ||
        w_kuint(p, sizeof(p), &poff, SKYDECK_TEL_KEY_SEQ, t->seq) != 0 ||
        w_kuint(p, sizeof(p), &poff, SKYDECK_TEL_KEY_TS, t->ts) != 0 ||
        w_head(p, sizeof(p), &poff, CBOR_UINT, SKYDECK_TEL_KEY_POS) != 0 ||
        w_head(p, sizeof(p), &poff, CBOR_ARRAY, 3u) != 0 ||
        w_f32(p, sizeof(p), &poff, t->pos[0]) != 0 ||
        w_f32(p, sizeof(p), &poff, t->pos[1]) != 0 ||
        w_f32(p, sizeof(p), &poff, t->pos[2]) != 0 ||
        w_kuint(p, sizeof(p), &poff, SKYDECK_TEL_KEY_BATTERY_PCT, t->battery_pct) != 0 ||
        w_kuint(p, sizeof(p), &poff, SKYDECK_TEL_KEY_FSM_STATE, t->fsm_state) != 0 ||
        w_kuint(p, sizeof(p), &poff, SKYDECK_TEL_KEY_FLIGHT_MODE, t->flight_mode) != 0 ||
        w_kuint(p, sizeof(p), &poff, SKYDECK_TEL_KEY_LINK_QUALITY, t->link_quality) != 0 ||
        w_kuint(p, sizeof(p), &poff, SKYDECK_TEL_KEY_FW_VERSION, t->fw_version) != 0) {
        return ERR_MALFORMED_CBOR;
    }

    uint8_t tag[SKYDECK_HMAC_LEN];
    if (hmac_key != NULL) {
        skydeck_hmac_sha256(hmac_key, SKYDECK_HMAC_LEN, p, poff, tag);
    } else {
        memcpy(tag, t->auth_tag, SKYDECK_HMAC_LEN);
    }

    size_t off = 0u;
    if ((out_cap < (poff + 35u)) || (w_head(out_buf, out_cap, &off, CBOR_MAP, 10u) != 0)) {
        skydeck_secure_zero(tag, sizeof(tag));
        return ERR_MALFORMED_CBOR;
    }
    memcpy(out_buf + off, p + 1u, poff - 1u);
    off += (poff - 1u);
    int rc = w_kbstr(out_buf, out_cap, &off, SKYDECK_TEL_KEY_AUTH_TAG, tag, SKYDECK_HMAC_LEN);
    skydeck_secure_zero(tag, sizeof(tag));
    if (rc != 0) { return ERR_MALFORMED_CBOR; }
    *out_len = off;
    return SKYDECK_OK;
}
