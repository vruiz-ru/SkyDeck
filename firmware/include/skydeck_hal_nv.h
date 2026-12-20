#ifndef SKYDECK_HAL_NV_H
#define SKYDECK_HAL_NV_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define SKYDECK_NV_PATH_MAX 256u

typedef struct {
    uint64_t last_accepted_counter;
    uint32_t boot_epoch;
    uint32_t crc32;
} skydeck_nv_record_t;

typedef struct {
    void* ctx;
    int (*load)(void* ctx, skydeck_nv_record_t* out_rec);
    int (*save)(void* ctx, const skydeck_nv_record_t* rec);
} skydeck_hal_nv_t;

typedef struct {
    char path[SKYDECK_NV_PATH_MAX];
} skydeck_nv_posix_ctx_t;

uint32_t skydeck_nv_crc32(const uint8_t* data, size_t len);

int skydeck_hal_nv_posix_init(skydeck_hal_nv_t* nv,
                              skydeck_nv_posix_ctx_t* storage_ctx,
                              const char* file_path);

#ifdef __cplusplus
}
#endif

#endif /* SKYDECK_HAL_NV_H */
