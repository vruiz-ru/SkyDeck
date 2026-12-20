#include "skydeck_crypto.h"

#include <string.h>

static const uint32_t k_sha256_k[64] = {
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
    0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
    0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
    0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
    0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
    0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
    0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
    0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
};

static uint32_t rotr32(uint32_t x, uint32_t n) { return (x >> n) | (x << (32u - n)); }

static uint32_t load_be32(const uint8_t* p) {
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | (uint32_t)p[3];
}

static void store_be32(uint8_t* p, uint32_t v) {
    p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16);
    p[2] = (uint8_t)(v >> 8);  p[3] = (uint8_t)(v);
}

static void sha256_transform(skydeck_sha256_ctx_t* ctx, const uint8_t block[64]) {
    uint32_t w[64];
    for (size_t i = 0u; i < 16u; ++i) { w[i] = load_be32(block + (i * 4u)); }
    for (size_t i = 16u; i < 64u; ++i) {
        uint32_t s0 = rotr32(w[i - 15u], 7u) ^ rotr32(w[i - 15u], 18u) ^ (w[i - 15u] >> 3);
        uint32_t s1 = rotr32(w[i - 2u], 17u) ^ rotr32(w[i - 2u], 19u) ^ (w[i - 2u] >> 10);
        w[i] = w[i - 16u] + s0 + w[i - 7u] + s1;
    }

    uint32_t a = ctx->state[0], b = ctx->state[1], c = ctx->state[2], d = ctx->state[3];
    uint32_t e = ctx->state[4], f = ctx->state[5], g = ctx->state[6], h = ctx->state[7];
    for (size_t i = 0u; i < 64u; ++i) {
        uint32_t s1 = rotr32(e, 6u) ^ rotr32(e, 11u) ^ rotr32(e, 25u);
        uint32_t t1 = h + s1 + ((e & f) ^ ((~e) & g)) + k_sha256_k[i] + w[i];
        uint32_t s0 = rotr32(a, 2u) ^ rotr32(a, 13u) ^ rotr32(a, 22u);
        uint32_t t2 = s0 + ((a & b) ^ (a & c) ^ (b & c));
        h = g; g = f; f = e; e = d + t1;
        d = c; c = b; b = a; a = t1 + t2;
    }

    ctx->state[0] += a; ctx->state[1] += b; ctx->state[2] += c; ctx->state[3] += d;
    ctx->state[4] += e; ctx->state[5] += f; ctx->state[6] += g; ctx->state[7] += h;
    skydeck_secure_zero(w, sizeof(w));
}

void skydeck_sha256_init(skydeck_sha256_ctx_t* ctx) {
    if (ctx == NULL) { return; }
    ctx->state[0] = 0x6a09e667u; ctx->state[1] = 0xbb67ae85u;
    ctx->state[2] = 0x3c6ef372u; ctx->state[3] = 0xa54ff53au;
    ctx->state[4] = 0x510e527fu; ctx->state[5] = 0x9b05688cu;
    ctx->state[6] = 0x1f83d9abu; ctx->state[7] = 0x5be0cd19u;
    ctx->bit_len = 0u;
    ctx->buf_len = 0u;
}

void skydeck_sha256_update(skydeck_sha256_ctx_t* ctx, const uint8_t* data, size_t len) {
    if ((ctx == NULL) || ((data == NULL) && (len > 0u))) { return; }
    size_t idx = 0u;
    while (idx < len) {
        size_t take = SKYDECK_SHA256_BLOCK_LEN - ctx->buf_len;
        if (take > (len - idx)) { take = len - idx; }
        memcpy(ctx->buf + ctx->buf_len, data + idx, take);
        ctx->buf_len += take;
        idx += take;
        if (ctx->buf_len == SKYDECK_SHA256_BLOCK_LEN) {
            sha256_transform(ctx, ctx->buf);
            ctx->bit_len += 512u;
            ctx->buf_len = 0u;
        }
    }
}

void skydeck_sha256_final(skydeck_sha256_ctx_t* ctx, uint8_t out_hash[SKYDECK_SHA256_LEN]) {
    if ((ctx == NULL) || (out_hash == NULL)) { return; }
    ctx->bit_len += (uint64_t)ctx->buf_len * 8u;
    ctx->buf[ctx->buf_len++] = 0x80u;
    if (ctx->buf_len > 56u) {
        memset(ctx->buf + ctx->buf_len, 0, SKYDECK_SHA256_BLOCK_LEN - ctx->buf_len);
        sha256_transform(ctx, ctx->buf);
        ctx->buf_len = 0u;
    }
    memset(ctx->buf + ctx->buf_len, 0, 56u - ctx->buf_len);
    for (size_t i = 0u; i < 8u; ++i) {
        ctx->buf[56u + i] = (uint8_t)(ctx->bit_len >> (56u - (i * 8u)));
    }
    sha256_transform(ctx, ctx->buf);
    for (size_t i = 0u; i < 8u; ++i) { store_be32(out_hash + (i * 4u), ctx->state[i]); }
    skydeck_secure_zero(ctx, sizeof(*ctx));
}

void skydeck_sha256(const uint8_t* data, size_t len, uint8_t out_hash[SKYDECK_SHA256_LEN]) {
    skydeck_sha256_ctx_t ctx;
    skydeck_sha256_init(&ctx);
    skydeck_sha256_update(&ctx, data, len);
    skydeck_sha256_final(&ctx, out_hash);
}

void skydeck_hmac_sha256(const uint8_t* key, size_t key_len, const uint8_t* data,
                         size_t data_len, uint8_t out_mac[SKYDECK_HMAC_SHA256_LEN]) {
    uint8_t k_block[SKYDECK_SHA256_BLOCK_LEN];
    uint8_t ipad[SKYDECK_SHA256_BLOCK_LEN];
    uint8_t opad[SKYDECK_SHA256_BLOCK_LEN];
    uint8_t inner[SKYDECK_SHA256_LEN];
    skydeck_sha256_ctx_t ctx;

    if ((key == NULL) || (out_mac == NULL)) { return; }
    memset(k_block, 0, sizeof(k_block));
    if (key_len > SKYDECK_SHA256_BLOCK_LEN) { skydeck_sha256(key, key_len, k_block); }
    else if (key_len > 0u) { memcpy(k_block, key, key_len); }

    for (size_t i = 0u; i < SKYDECK_SHA256_BLOCK_LEN; ++i) {
        ipad[i] = (uint8_t)(k_block[i] ^ 0x36u);
        opad[i] = (uint8_t)(k_block[i] ^ 0x5cu);
    }
    skydeck_sha256_init(&ctx);
    skydeck_sha256_update(&ctx, ipad, sizeof(ipad));
    skydeck_sha256_update(&ctx, data, data_len);
    skydeck_sha256_final(&ctx, inner);

    skydeck_sha256_init(&ctx);
    skydeck_sha256_update(&ctx, opad, sizeof(opad));
    skydeck_sha256_update(&ctx, inner, sizeof(inner));
    skydeck_sha256_final(&ctx, out_mac);

    skydeck_secure_zero(k_block, sizeof(k_block));
    skydeck_secure_zero(ipad, sizeof(ipad));
    skydeck_secure_zero(opad, sizeof(opad));
    skydeck_secure_zero(inner, sizeof(inner));
}

int skydeck_ct_memcmp(const uint8_t* a, const uint8_t* b, size_t len) {
    if ((a == NULL) || (b == NULL)) { return 1; }
    volatile uint8_t diff = 0u;
    for (size_t i = 0u; i < len; ++i) {
        diff = (uint8_t)(diff | (uint8_t)(a[i] ^ b[i]));
    }
    return (int)diff;
}

void skydeck_secure_zero(void* ptr, size_t len) {
    if (ptr == NULL) { return; }
    volatile uint8_t* p = (volatile uint8_t*)ptr;
    for (size_t i = 0u; i < len; ++i) { p[i] = 0u; }
}

skydeck_err_t skydeck_hmac_verify(const uint8_t key[SKYDECK_HMAC_SHA256_LEN],
                                  const uint8_t* data, size_t data_len,
                                  const uint8_t expected_mac[SKYDECK_HMAC_SHA256_LEN]) {
    if ((key == NULL) || (expected_mac == NULL)) { return ERR_INVALID_SIGNATURE; }
    uint8_t calc[SKYDECK_HMAC_SHA256_LEN];
    skydeck_hmac_sha256(key, SKYDECK_HMAC_SHA256_LEN, data, data_len, calc);
    int diff = skydeck_ct_memcmp(calc, expected_mac, SKYDECK_HMAC_SHA256_LEN);
    skydeck_secure_zero(calc, sizeof(calc));
    return (diff == 0) ? SKYDECK_OK : ERR_INVALID_SIGNATURE;
}
