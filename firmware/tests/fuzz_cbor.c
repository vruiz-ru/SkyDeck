#include "skydeck_fw.h"
#include "skydeck_proto.h"

#include <stddef.h>
#include <stdint.h>
#include <string.h>

int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size) {
    skydeck_signed_cmd_t cmd;
    (void)skydeck_cbor_decode_cmd(data, size, &cmd);

    skydeck_fw_config_t cfg;
    memset(&cfg, 0, sizeof(cfg));
    memcpy(cfg.vehicle_id, "SKYDECK-VEH-0001", SKYDECK_VEHICLE_ID_LEN);
    for (size_t i = 0u; i < SKYDECK_HMAC_LEN; ++i) {
        cfg.hmac_key[i] = (uint8_t)i;
    }
    cfg.geofence_radius_m  = 100.0f;
    cfg.geofence_max_alt_m = 50.0f;
    cfg.failsafe_ms        = 1500u;
    cfg.allowed_modes_mask = 0x3Fu;

    skydeck_fw_t fw;
    if (skydeck_fw_init(&fw, &cfg, NULL) == SKYDECK_OK) {
        (void)skydeck_fw_process_cbor(&fw, data, size, 1700000000000ULL);
    }
    return 0;
}
