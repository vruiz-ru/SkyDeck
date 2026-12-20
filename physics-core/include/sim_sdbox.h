#ifndef SIM_SDBOX_H
#define SIM_SDBOX_H

#include "sim_core_api.h"
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define SDBOX_HEADER_SIZE       64u
#define SDBOX_RECORD_HDR_SIZE   8u
#define SDBOX_VERSION_V1        1u
#define SDBOX_TICK_HZ           240u
#define SDBOX_KEYFRAME_INTERVAL 1200u

typedef enum {
    SDBOX_REC_INPUT_FRAME    = 0x01u,
    SDBOX_REC_SIGNED_CMD     = 0x02u,
    SDBOX_REC_FAULT_EVENT    = 0x03u,
    SDBOX_REC_STATE_KEYFRAME = 0x04u
} SdboxRecordType;

typedef struct {
    uint8_t  magic[4];
    uint16_t version;
    uint16_t tick_hz;
    uint64_t rng_seed;
    uint8_t  drone_spec_sha256[32];
    uint64_t map_id_hash;
    uint32_t flags;
    uint32_t reserved;
} SdboxHeader;

#if defined(__cplusplus)
static_assert(sizeof(SdboxHeader) == 64, "SdboxHeader must be 64 bytes");
#else
_Static_assert(sizeof(SdboxHeader) == 64, "SdboxHeader must be 64 bytes");
#endif

typedef struct {
    uint8_t        type;
    uint32_t       tick;
    const uint8_t* payload;
    uint16_t       payload_len;
} SdboxRecordView;

typedef struct { uint8_t* buf; size_t cap; size_t len; } SdboxWriter;
typedef struct { const uint8_t* buf; size_t len; size_t pos; } SdboxReader;

void sdbox_header_init(SdboxHeader* hdr, uint64_t rng_seed,
                       const uint8_t spec_sha256[32], uint64_t map_id_hash, uint32_t flags);
int  sdbox_header_encode(const SdboxHeader* hdr, uint8_t out_64b[64]);
int  sdbox_header_decode(const uint8_t in_64b[64], SdboxHeader* out_hdr);

int  sdbox_writer_init(SdboxWriter* w, uint8_t* buf, size_t cap, const SdboxHeader* hdr);
int  sdbox_writer_write_input(SdboxWriter* w, uint32_t tick, const SimControlInput* input);
int  sdbox_writer_write_cmd(SdboxWriter* w, uint32_t tick, uint64_t now_ms,
                            const uint8_t* cbor, size_t cbor_len);
int  sdbox_writer_write_fault(SdboxWriter* w, uint32_t tick, uint32_t fault_mask);
int  sdbox_writer_write_keyframe(SdboxWriter* w, uint32_t tick, const SimRenderState* state);
int  sdbox_writer_maybe_keyframe(SdboxWriter* w, uint32_t tick, const SimRenderState* state);

int  sdbox_reader_init(SdboxReader* r, const uint8_t* buf, size_t len, SdboxHeader* out_hdr);
int  sdbox_reader_next(SdboxReader* r, SdboxRecordView* out_rec);

int  sdbox_replay(const uint8_t* buf, size_t len, const SimDroneSpec* spec,
                  const uint8_t hmac_key[32], float home_x, float home_y, float home_z,
                  SimRenderState* out_final_state, uint32_t* out_keyframes_checked);

#ifdef __cplusplus
}
#endif
#endif /* SIM_SDBOX_H */
