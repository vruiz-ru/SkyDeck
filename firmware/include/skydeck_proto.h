#ifndef SKYDECK_PROTO_H
#define SKYDECK_PROTO_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    SKYDECK_OK                   =  0,
    ERR_MALFORMED_CBOR           = -1,
    ERR_VEHICLE_MISMATCH         = -2,
    ERR_INVALID_SIGNATURE        = -3,
    ERR_REPLAY_COUNTER           = -4,
    ERR_EXPIRED_COMMAND          = -5,
    ERR_PREARM_CHECK_FAILED      = -6,
    ERR_INVALID_TRANSITION       = -7,
    ERR_FAULT_INJECTION_DISABLED = -8
} skydeck_err_t;

typedef enum {
    SKYDECK_CMD_ARM            = 1u,
    SKYDECK_CMD_DISARM         = 2u,
    SKYDECK_CMD_TAKEOFF        = 3u,
    SKYDECK_CMD_LAND           = 4u,
    SKYDECK_CMD_RTL            = 5u,
    SKYDECK_CMD_SET_MODE       = 6u,
    SKYDECK_CMD_EMERGENCY_STOP = 7u
} skydeck_cmd_t;

typedef enum {
    SKYDECK_SIG_HMAC_SHA256 = 1u,
    SKYDECK_SIG_ED25519     = 2u
} skydeck_sig_type_t;

/* RFC 8949 short integer map keys for SignedCommand (1..7) */
#define SKYDECK_CMD_KEY_VEHICLE_ID 1u
#define SKYDECK_CMD_KEY_COUNTER    2u
#define SKYDECK_CMD_KEY_ISSUED_AT  3u
#define SKYDECK_CMD_KEY_CMD        4u
#define SKYDECK_CMD_KEY_PARAMS     5u
#define SKYDECK_CMD_KEY_SIG_TYPE   6u
#define SKYDECK_CMD_KEY_SIGNATURE  7u

/* RFC 8949 short integer map keys for TelemetryPacket (1..10) */
#define SKYDECK_TEL_KEY_VEHICLE_ID   1u
#define SKYDECK_TEL_KEY_SEQ          2u
#define SKYDECK_TEL_KEY_TS           3u
#define SKYDECK_TEL_KEY_POS          4u
#define SKYDECK_TEL_KEY_BATTERY_PCT  5u
#define SKYDECK_TEL_KEY_FSM_STATE    6u
#define SKYDECK_TEL_KEY_FLIGHT_MODE  7u
#define SKYDECK_TEL_KEY_LINK_QUALITY 8u
#define SKYDECK_TEL_KEY_FW_VERSION   9u
#define SKYDECK_TEL_KEY_AUTH_TAG     10u

skydeck_err_t skydeck_proto_smoke_check(void);

#ifdef __cplusplus
}
#endif

#endif /* SKYDECK_PROTO_H */
