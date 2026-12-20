#ifndef SKYDECK_CRYPTO_H
#define SKYDECK_CRYPTO_H

#include <stddef.h>
#include <stdint.h>

#include "skydeck_proto.h"

#ifdef __cplusplus
extern "C" {
#endif

#define SKYDECK_SHA256_LEN       32u
#define SKYDECK_HMAC_SHA256_LEN  32u
#define SKYDECK_SHA256_BLOCK_LEN 64u

typedef struct {
    uint32_t state[8];
    uint64_t bit_len;
    uint8_t  buf[SKYDECK_SHA256_BLOCK_LEN];
    size_t   buf_len;
} skydeck_sha256_ctx_t;

void skydeck_sha256_init(skydeck_sha256_ctx_t* ctx);
void skydeck_sha256_update(skydeck_sha256_ctx_t* ctx,
                           const uint8_t* data,
                           size_t len);
void skydeck_sha256_final(skydeck_sha256_ctx_t* ctx,
                          uint8_t out_hash[SKYDECK_SHA256_LEN]);
void skydeck_sha256(const uint8_t* data,
                    size_t len,
                    uint8_t out_hash[SKYDECK_SHA256_LEN]);

void skydeck_hmac_sha256(const uint8_t* key,
                         size_t key_len,
                         const uint8_t* data,
                         size_t data_len,
                         uint8_t out_mac[SKYDECK_HMAC_SHA256_LEN]);

int skydeck_ct_memcmp(const uint8_t* a, const uint8_t* b, size_t len);
void skydeck_secure_zero(void* ptr, size_t len);

skydeck_err_t skydeck_hmac_verify(const uint8_t key[SKYDECK_HMAC_SHA256_LEN],
                                  const uint8_t* data,
                                  size_t data_len,
                                  const uint8_t expected_mac[SKYDECK_HMAC_SHA256_LEN]);

#ifdef __cplusplus
}
#endif

#endif /* SKYDECK_CRYPTO_H */
