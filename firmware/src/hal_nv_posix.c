#define _POSIX_C_SOURCE 200809L

#include "skydeck_hal_nv.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#define SKYDECK_NV_WIRE_LEN 16u

uint32_t skydeck_nv_crc32(const uint8_t* data, size_t len) {
    uint32_t crc = 0xFFFFFFFFu;
    for (size_t i = 0u; i < len; ++i) {
        crc ^= (uint32_t)data[i];
        for (uint32_t b = 0u; b < 8u; ++b) {
            uint32_t mask = (uint32_t)(-(int32_t)(crc & 1u));
            crc = (crc >> 1) ^ (0xEDB88320u & mask);
        }
    }
    return ~crc;
}

static void encode_rec(const skydeck_nv_record_t* r, uint8_t out[SKYDECK_NV_WIRE_LEN]) {
    for (size_t i = 0u; i < 8u; ++i) { out[i] = (uint8_t)(r->last_accepted_counter >> (i * 8u)); }
    for (size_t i = 0u; i < 4u; ++i) { out[8u + i] = (uint8_t)(r->boot_epoch >> (i * 8u)); }
    uint32_t crc = skydeck_nv_crc32(out, 12u);
    for (size_t i = 0u; i < 4u; ++i) { out[12u + i] = (uint8_t)(crc >> (i * 8u)); }
}

static int decode_rec(const uint8_t in[SKYDECK_NV_WIRE_LEN], skydeck_nv_record_t* r) {
    uint32_t stored_crc = 0u, epoch = 0u;
    uint64_t ctr = 0u;
    for (size_t i = 0u; i < 4u; ++i) { stored_crc |= ((uint32_t)in[12u + i] << (i * 8u)); }
    if (stored_crc != skydeck_nv_crc32(in, 12u)) { return -1; }
    for (size_t i = 0u; i < 8u; ++i) { ctr |= ((uint64_t)in[i] << (i * 8u)); }
    for (size_t i = 0u; i < 4u; ++i) { epoch |= ((uint32_t)in[8u + i] << (i * 8u)); }
    r->last_accepted_counter = ctr;
    r->boot_epoch            = epoch;
    r->crc32                 = stored_crc;
    return 0;
}

static int nv_posix_load(void* ctx, skydeck_nv_record_t* out_rec) {
    const skydeck_nv_posix_ctx_t* pctx = (const skydeck_nv_posix_ctx_t*)ctx;
    if ((pctx == NULL) || (out_rec == NULL)) { return -1; }
    int fd = open(pctx->path, O_RDONLY);
    if (fd < 0) {
        if (errno == ENOENT) { memset(out_rec, 0, sizeof(*out_rec)); return 0; }
        return -1;
    }
    uint8_t raw[SKYDECK_NV_WIRE_LEN];
    size_t got = 0u;
    while (got < sizeof(raw)) {
        ssize_t n = read(fd, raw + got, sizeof(raw) - got);
        if ((n < 0) && (errno == EINTR)) { continue; }
        if (n <= 0) { (void)close(fd); return -1; }
        got += (size_t)n;
    }
    (void)close(fd);
    return decode_rec(raw, out_rec);
}

static int nv_posix_save(void* ctx, const skydeck_nv_record_t* rec) {
    const skydeck_nv_posix_ctx_t* pctx = (const skydeck_nv_posix_ctx_t*)ctx;
    if ((pctx == NULL) || (rec == NULL)) { return -1; }
    char tmp_path[SKYDECK_NV_PATH_MAX + 8u];
    int n = snprintf(tmp_path, sizeof(tmp_path), "%s.tmp", pctx->path);
    if ((n <= 0) || ((size_t)n >= sizeof(tmp_path))) { return -1; }
    uint8_t raw[SKYDECK_NV_WIRE_LEN];
    encode_rec(rec, raw);

    int fd = open(tmp_path, O_WRONLY | O_CREAT | O_TRUNC, 0600);
    if (fd < 0) { return -1; }
    size_t sent = 0u;
    while (sent < sizeof(raw)) {
        ssize_t w = write(fd, raw + sent, sizeof(raw) - sent);
        if ((w < 0) && (errno == EINTR)) { continue; }
        if (w <= 0) { (void)close(fd); (void)unlink(tmp_path); return -1; }
        sent += (size_t)w;
    }
    int ok = (fsync(fd) == 0);
    ok = (close(fd) == 0) && ok;
    if (!ok || (rename(tmp_path, pctx->path) != 0)) {
        (void)unlink(tmp_path);
        return -1;
    }
    return 0;
}

int skydeck_hal_nv_posix_init(skydeck_hal_nv_t* nv, skydeck_nv_posix_ctx_t* storage_ctx,
                              const char* file_path) {
    if ((nv == NULL) || (storage_ctx == NULL) || (file_path == NULL)) { return -1; }
    size_t plen = strlen(file_path);
    if ((plen == 0u) || (plen >= (SKYDECK_NV_PATH_MAX - 5u))) { return -1; }
    memcpy(storage_ctx->path, file_path, plen + 1u);
    nv->ctx  = storage_ctx;
    nv->load = nv_posix_load;
    nv->save = nv_posix_save;
    return 0;
}
