#ifndef SKYDECK_FW_H
#define SKYDECK_FW_H

#include <stddef.h>
#include <stdint.h>

#include "skydeck_hal_nv.h"
#include "skydeck_proto.h"

#ifdef __cplusplus
extern "C" {
#endif

#define SKYDECK_CMD_MAX_AGE_MS          5000ULL
#define SKYDECK_PREARM_MAX_THROTTLE     0.05f
#define SKYDECK_PREARM_CRIT_BATTERY_PCT 15u
#define SKYDECK_FW_VERSION_DEFAULT      0x0100u

typedef enum {
    SKYDECK_FSM_DISARMED = 0u,
    SKYDECK_FSM_ARMED    = 1u,
    SKYDECK_FSM_ACTIVE   = 2u,
    SKYDECK_FSM_RTL      = 3u,
    SKYDECK_FSM_LANDED   = 4u,
    SKYDECK_FSM_CRASHED  = 5u
} skydeck_fsm_state_t;

typedef enum {
    SKYDECK_GEOFENCE_OK     = 0u,
    SKYDECK_GEOFENCE_WARN   = 1u,
    SKYDECK_GEOFENCE_BREACH = 2u
} skydeck_geofence_t;

typedef struct {
    uint8_t  vehicle_id[SKYDECK_VEHICLE_ID_LEN];
    uint8_t  hmac_key[SKYDECK_HMAC_LEN];
    float    geofence_radius_m;
    float    geofence_max_alt_m;
    uint32_t failsafe_ms;
    uint8_t  allowed_modes_mask;
    uint8_t  default_flight_mode;
    uint16_t fw_version;
} skydeck_fw_config_t;

typedef struct {
    skydeck_fw_config_t cfg;
    skydeck_hal_nv_t*   nv;
    uint64_t            last_accepted_counter;
    uint32_t            boot_epoch;
    int64_t             clock_offset_ms;
    uint64_t            last_heartbeat_ms;
    uint64_t            telemetry_seq;
    float               home_pos[3];
    float               target_pos[3];
    float               throttle;
    uint32_t            active_faults_mask;
    uint8_t             battery_pct;
    uint8_t             fsm_state;
    uint8_t             flight_mode;
    uint8_t             geofence_status;
    uint8_t             link_quality;
    uint8_t             has_heartbeat;
} skydeck_fw_t;

skydeck_err_t skydeck_fw_init(skydeck_fw_t* fw,
                              const skydeck_fw_config_t* cfg,
                              skydeck_hal_nv_t* nv);

void skydeck_fw_set_home(skydeck_fw_t* fw, float x, float y, float z);
void skydeck_fw_set_clock_offset(skydeck_fw_t* fw, int64_t offset_ms);
void skydeck_fw_update_sensors(skydeck_fw_t* fw,
                               float throttle,
                               uint8_t battery_pct,
                               uint8_t link_quality);
void skydeck_fw_heartbeat(skydeck_fw_t* fw, uint64_t now_ms);
void skydeck_fw_notify_takeoff(skydeck_fw_t* fw);
void skydeck_fw_notify_crash(skydeck_fw_t* fw);

skydeck_geofence_t skydeck_fw_eval_geofence(skydeck_fw_t* fw, const float pos[3]);
void skydeck_fw_tick(skydeck_fw_t* fw, const float pos[3], uint64_t now_ms);

skydeck_err_t skydeck_fw_process_cbor(skydeck_fw_t* fw,
                                      const uint8_t* cbor_buf,
                                      size_t cbor_len,
                                      uint64_t now_ms);

skydeck_err_t skydeck_fw_encode_telemetry(skydeck_fw_t* fw,
                                          const float pos[3],
                                          uint64_t now_ms,
                                          uint8_t* out_buf,
                                          size_t out_cap,
                                          size_t* out_len);

skydeck_err_t skydeck_fw_inject_fault(skydeck_fw_t* fw, uint32_t fault_mask);

#ifdef __cplusplus
}
#endif

#endif /* SKYDECK_FW_H */
