#include "skydeck_crypto.h"
#include "skydeck_fw.h"

#include <string.h>

#if defined(SKYDECK_FORCE_TARGET_SIM_ZERO)
#  undef SKYDECK_TARGET_SIM
#  define SKYDECK_TARGET_SIM 0
#endif

#ifndef SKYDECK_TARGET_SIM
#  define SKYDECK_TARGET_SIM 0
#endif

/* 6x7 FSM transition table: rows=states (0..5), cols=commands (1..7 -> 0..6) */
static const int8_t k_fsm_table[6][7] = {
    /*             ARM  DISARM  SET_MODE  GOTO  RTL   LAND  E_STOP */
    /* DISARMED */ { 1,   -1,     0,      -1,   -1,   -1,    0 },
    /* ARMED    */ {-1,    0,     1,       2,    3,    4,    0 },
    /* ACTIVE   */ {-1,   -1,     2,       2,    3,    4,    0 },
    /* RTL      */ {-1,   -1,     2,       2,    3,    4,    0 },
    /* LANDED   */ { 1,    0,     4,      -1,   -1,   -1,    0 },
    /* CRASHED  */ {-1,    0,    -1,      -1,   -1,   -1,    0 }
};

static int persist_nv_counter(const skydeck_fw_t* fw, uint64_t counter) {
    if ((fw->nv == NULL) || (fw->nv->save == NULL)) { return 0; }
    skydeck_nv_record_t rec = { counter, fw->boot_epoch, 0u };
    return fw->nv->save(fw->nv->ctx, &rec);
}

static int check_time_window(uint64_t now_ms, int64_t offset_ms, uint64_t issued_at) {
    uint64_t adj_now = 0u;
    if (offset_ms >= 0) {
        uint64_t off = (uint64_t)offset_ms;
        if (now_ms > (UINT64_MAX - off)) { return 0; }
        adj_now = now_ms + off;
    } else {
        uint64_t abs_off = (uint64_t)(-(offset_ms + 1)) + 1u;
        if (now_ms < abs_off) { return 0; }
        adj_now = now_ms - abs_off;
    }
    uint64_t diff = (adj_now >= issued_at) ? (adj_now - issued_at) : (issued_at - adj_now);
    return (diff <= SKYDECK_CMD_MAX_AGE_MS) ? 1 : 0;
}

static float read_le_f32(const uint8_t p[4]) {
    uint32_t bits = (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
                    ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
    float out = 0.0f;
    memcpy(&out, &bits, sizeof(out));
    return out;
}

skydeck_err_t skydeck_fw_init(skydeck_fw_t* fw, const skydeck_fw_config_t* cfg,
                              skydeck_hal_nv_t* nv) {
    if ((fw == NULL) || (cfg == NULL)) { return ERR_INVALID_TRANSITION; }
    memset(fw, 0, sizeof(*fw));
    fw->cfg          = *cfg;
    fw->nv           = nv;
    fw->battery_pct  = 100u;
    fw->link_quality = 100u;
    fw->fsm_state    = (uint8_t)SKYDECK_FSM_DISARMED;
    fw->flight_mode  = cfg->default_flight_mode;
    if (fw->cfg.fw_version == 0u) { fw->cfg.fw_version = SKYDECK_FW_VERSION_DEFAULT; }

    if ((nv != NULL) && (nv->load != NULL)) {
        skydeck_nv_record_t rec;
        if (nv->load(nv->ctx, &rec) != 0) { return ERR_REPLAY_COUNTER; }
        fw->last_accepted_counter = rec.last_accepted_counter;
        fw->boot_epoch            = rec.boot_epoch + 1u;
        if (persist_nv_counter(fw, fw->last_accepted_counter) != 0) { return ERR_REPLAY_COUNTER; }
    }
    return SKYDECK_OK;
}

void skydeck_fw_set_home(skydeck_fw_t* fw, float x, float y, float z) {
    if (fw != NULL) { fw->home_pos[0] = x; fw->home_pos[1] = y; fw->home_pos[2] = z; }
}

void skydeck_fw_set_clock_offset(skydeck_fw_t* fw, int64_t offset_ms) {
    if (fw != NULL) { fw->clock_offset_ms = offset_ms; }
}

void skydeck_fw_update_sensors(skydeck_fw_t* fw, float throttle,
                               uint8_t battery_pct, uint8_t link_quality) {
    if (fw == NULL) { return; }
    fw->throttle = throttle; fw->battery_pct = battery_pct; fw->link_quality = link_quality;
}

void skydeck_fw_heartbeat(skydeck_fw_t* fw, uint64_t now_ms) {
    if (fw != NULL) { fw->last_heartbeat_ms = now_ms; fw->has_heartbeat = 1u; }
}

void skydeck_fw_notify_takeoff(skydeck_fw_t* fw) {
    if ((fw != NULL) && (fw->fsm_state == (uint8_t)SKYDECK_FSM_ARMED)) {
        fw->fsm_state = (uint8_t)SKYDECK_FSM_ACTIVE;
    }
}

void skydeck_fw_notify_crash(skydeck_fw_t* fw) {
    if (fw != NULL) { fw->fsm_state = (uint8_t)SKYDECK_FSM_CRASHED; }
}

skydeck_geofence_t skydeck_fw_eval_geofence(skydeck_fw_t* fw, const float pos[3]) {
    if ((fw == NULL) || (pos == NULL)) { return SKYDECK_GEOFENCE_OK; }
    float dx = pos[0] - fw->home_pos[0];
    float alt = pos[1] - fw->home_pos[1];
    float dz = pos[2] - fw->home_pos[2];
    float dist_sq = (dx * dx) + (dz * dz);

    skydeck_geofence_t st = SKYDECK_GEOFENCE_OK;
    if (fw->cfg.geofence_radius_m > 0.0f) {
        float r_max = fw->cfg.geofence_radius_m;
        float r_warn = 0.9f * r_max;
        if (!(dist_sq <= (r_max * r_max))) { st = SKYDECK_GEOFENCE_BREACH; }
        else if (dist_sq >= (r_warn * r_warn)) { st = SKYDECK_GEOFENCE_WARN; }
    }
    if ((st != SKYDECK_GEOFENCE_BREACH) && (fw->cfg.geofence_max_alt_m > 0.0f)) {
        float a_max = fw->cfg.geofence_max_alt_m;
        float a_warn = 0.9f * a_max;
        if (!(alt <= a_max)) { st = SKYDECK_GEOFENCE_BREACH; }
        else if (alt >= a_warn) { st = SKYDECK_GEOFENCE_WARN; }
    }
    fw->geofence_status = (uint8_t)st;
    if ((st == SKYDECK_GEOFENCE_BREACH) && (fw->fsm_state == (uint8_t)SKYDECK_FSM_ACTIVE)) {
        fw->fsm_state = (uint8_t)SKYDECK_FSM_RTL;
    }
    return st;
}

void skydeck_fw_tick(skydeck_fw_t* fw, const float pos[3], uint64_t now_ms) {
    if (fw == NULL) { return; }
    if (pos != NULL) { (void)skydeck_fw_eval_geofence(fw, pos); }
    if ((fw->fsm_state == (uint8_t)SKYDECK_FSM_ACTIVE) && (fw->has_heartbeat != 0u) &&
        (fw->cfg.failsafe_ms > 0u) && (now_ms > fw->last_heartbeat_ms) &&
        ((now_ms - fw->last_heartbeat_ms) > (uint64_t)fw->cfg.failsafe_ms)) {
        fw->fsm_state = (uint8_t)SKYDECK_FSM_RTL;
    }
}

skydeck_err_t skydeck_fw_process_cbor(skydeck_fw_t* fw, const uint8_t* cbor_buf,
                                      size_t cbor_len, uint64_t now_ms) {
    if ((fw == NULL) || (cbor_buf == NULL)) { return ERR_MALFORMED_CBOR; }
    skydeck_signed_cmd_t cmd;
    skydeck_err_t err = skydeck_cbor_decode_cmd(cbor_buf, cbor_len, &cmd);
    if (err != SKYDECK_OK) { return err; }
    if (skydeck_ct_memcmp(cmd.vehicle_id, fw->cfg.vehicle_id, SKYDECK_VEHICLE_ID_LEN) != 0) {
        return ERR_VEHICLE_MISMATCH;
    }
    if (cmd.sig_type != SKYDECK_SIG_HMAC_SHA256) { return ERR_INVALID_SIGNATURE; }

    uint8_t payload[192];
    size_t plen = 0u;
    if (skydeck_cbor_encode_cmd_payload(&cmd, payload, sizeof(payload), &plen) != SKYDECK_OK) {
        return ERR_MALFORMED_CBOR;
    }
    err = skydeck_hmac_verify(fw->cfg.hmac_key, payload, plen, cmd.signature);
    skydeck_secure_zero(payload, sizeof(payload));
    if (err != SKYDECK_OK) { return ERR_INVALID_SIGNATURE; }

    if ((cmd.counter == UINT64_MAX) || (fw->last_accepted_counter == UINT64_MAX) ||
        (cmd.counter <= fw->last_accepted_counter)) {
        return ERR_REPLAY_COUNTER;
    }
    if (check_time_window(now_ms, fw->clock_offset_ms, cmd.issued_at) == 0) {
        return ERR_EXPIRED_COMMAND;
    }
    if ((fw->fsm_state >= 6u) || (cmd.cmd < 1u) || (cmd.cmd > 7u)) {
        return ERR_INVALID_TRANSITION;
    }
    int8_t next_state = k_fsm_table[fw->fsm_state][cmd.cmd - 1u];
    if (next_state < 0) { return ERR_INVALID_TRANSITION; }

    uint8_t new_mode = fw->flight_mode;
    float new_target[3] = { fw->target_pos[0], fw->target_pos[1], fw->target_pos[2] };
    if (cmd.cmd == SKYDECK_CMD_ARM) {
        if ((!(fw->throttle >= 0.0f && fw->throttle <= SKYDECK_PREARM_MAX_THROTTLE)) ||
            (fw->battery_pct <= SKYDECK_PREARM_CRIT_BATTERY_PCT)) {
            return ERR_PREARM_CHECK_FAILED;
        }
    } else if (cmd.cmd == SKYDECK_CMD_SET_MODE) {
        if ((cmd.params_len != 1u) || (cmd.params[0] >= 6u) ||
            ((fw->cfg.allowed_modes_mask & (uint8_t)(1u << cmd.params[0])) == 0u)) {
            return ERR_INVALID_TRANSITION;
        }
        new_mode = cmd.params[0];
    } else if (cmd.cmd == SKYDECK_CMD_GOTO) {
        if ((cmd.params_len != 0u) && (cmd.params_len != 12u)) { return ERR_INVALID_TRANSITION; }
        if (cmd.params_len == 12u) {
            new_target[0] = read_le_f32(cmd.params + 0u);
            new_target[1] = read_le_f32(cmd.params + 4u);
            new_target[2] = read_le_f32(cmd.params + 8u);
        }
    }

    if (persist_nv_counter(fw, cmd.counter) != 0) {
        return ERR_REPLAY_COUNTER;
    }
    fw->flight_mode           = new_mode;
    fw->target_pos[0]         = new_target[0];
    fw->target_pos[1]         = new_target[1];
    fw->target_pos[2]         = new_target[2];
    fw->fsm_state             = (uint8_t)next_state;
    fw->last_accepted_counter = cmd.counter;
    fw->last_heartbeat_ms     = now_ms;
    fw->has_heartbeat         = 1u;
    return SKYDECK_OK;
}

skydeck_err_t skydeck_fw_encode_telemetry(skydeck_fw_t* fw, const float pos[3], uint64_t now_ms,
                                          uint8_t* out_buf, size_t out_cap, size_t* out_len) {
    if ((fw == NULL) || (pos == NULL)) { return ERR_MALFORMED_CBOR; }
    skydeck_telemetry_t tel;
    memset(&tel, 0, sizeof(tel));
    memcpy(tel.vehicle_id, fw->cfg.vehicle_id, SKYDECK_VEHICLE_ID_LEN);
    tel.seq = ++fw->telemetry_seq; tel.ts = now_ms;
    tel.pos[0] = pos[0]; tel.pos[1] = pos[1]; tel.pos[2] = pos[2];
    tel.battery_pct = fw->battery_pct; tel.fsm_state = fw->fsm_state;
    tel.flight_mode = fw->flight_mode; tel.link_quality = fw->link_quality;
    tel.fw_version  = fw->cfg.fw_version;
    return skydeck_cbor_encode_telemetry(&tel, fw->cfg.hmac_key, out_buf, out_cap, out_len);
}

skydeck_err_t skydeck_fw_inject_fault(skydeck_fw_t* fw, uint32_t fault_mask) {
#if (SKYDECK_TARGET_SIM == 0)
    (void)fw; (void)fault_mask;
    return ERR_FAULT_INJECTION_DISABLED;
#else
    if (fw == NULL) { return ERR_INVALID_TRANSITION; }
    fw->active_faults_mask |= fault_mask;
    return SKYDECK_OK;
#endif
}
