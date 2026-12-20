#include "skydeck_crypto.h"
#include "skydeck_fw.h"
#include "skydeck_hal_nv.h"
#include "skydeck_proto.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#if defined(SKYDECK_FORCE_TARGET_SIM_ZERO)
#  undef SKYDECK_TARGET_SIM
#  define SKYDECK_TARGET_SIM 0
#endif

#define ASSERT_EQ(actual, expected)                                             \
    do {                                                                        \
        long long _a = (long long)(actual);                                     \
        long long _e = (long long)(expected);                                   \
        if (_a != _e) {                                                         \
            fprintf(stderr, "FAIL %s:%d: %s == %lld (expected %lld)\n",         \
                    __FILE__, __LINE__, #actual, _a, _e);                       \
            exit(EXIT_FAILURE);                                                 \
        }                                                                       \
    } while (0)

static const uint8_t k_veh_id[16] = {
    'S','K','Y','D','E','C','K','-','V','E','H','-','0','0','0','1'
};
static const uint64_t k_base_ts = 1700000000000ULL;

static void init_cfg(skydeck_fw_config_t* cfg) {
    memset(cfg, 0, sizeof(*cfg));
    memcpy(cfg->vehicle_id, k_veh_id, 16u);
    for (size_t i = 0u; i < 32u; ++i) { cfg->hmac_key[i] = (uint8_t)i; }
    cfg->geofence_radius_m   = 100.0f;
    cfg->geofence_max_alt_m  = 50.0f;
    cfg->failsafe_ms         = 1500u;
    cfg->allowed_modes_mask  = 0x3Fu;
    cfg->default_flight_mode = 1u;
    cfg->fw_version          = 0x0100u;
}

static size_t build_signed(uint8_t* out, size_t cap,
                           const uint8_t veh[16], const uint8_t key[32],
                           uint64_t ctr, uint64_t issued_at, uint8_t cmd_id,
                           const uint8_t* params, size_t params_len) {
    skydeck_signed_cmd_t c;
    memset(&c, 0, sizeof(c));
    memcpy(c.vehicle_id, veh, 16u);
    c.counter = ctr; c.issued_at = issued_at; c.cmd = cmd_id;
    c.params_len = params_len;
    if (params_len > 0u) { memcpy(c.params, params, params_len); }
    c.sig_type = SKYDECK_SIG_HMAC_SHA256;
    c.signature_len = SKYDECK_HMAC_LEN;

    uint8_t payload[192];
    size_t plen = 0u, out_len = 0u;
    ASSERT_EQ(skydeck_cbor_encode_cmd_payload(&c, payload, sizeof(payload), &plen), SKYDECK_OK);
    skydeck_hmac_sha256(key, 32u, payload, plen, c.signature);
    ASSERT_EQ(skydeck_cbor_encode_cmd(&c, out, cap, &out_len), SKYDECK_OK);
    return out_len;
}

static size_t read_vector(const char* path, uint8_t* buf, size_t cap) {
    FILE* f = fopen(path, "rb");
    ASSERT_EQ(f != NULL, 1);
    size_t n = fread(buf, 1u, cap, f);
    fclose(f);
    return n;
}

static void test_cbor_and_vector(void) {
    uint8_t vec[128], bad[128], reenc[128], tbuf[192];
    size_t vlen = read_vector(SKYDECK_SOURCE_DIR "/specs/test-vectors/cbor_arm_valid.bin",
                              vec, sizeof(vec));
    ASSERT_EQ(vlen, 72u);

    skydeck_signed_cmd_t dec;
    ASSERT_EQ(skydeck_cbor_decode_cmd(vec, vlen, &dec), SKYDECK_OK);
    ASSERT_EQ(memcmp(dec.vehicle_id, k_veh_id, 16u), 0);
    ASSERT_EQ(dec.counter, 1u);
    ASSERT_EQ(dec.issued_at, k_base_ts);
    ASSERT_EQ(dec.cmd, SKYDECK_CMD_ARM);
    ASSERT_EQ(dec.signature_len, 32u);

    /* Truncated / corrupt / trailing bytes -> ERR_MALFORMED_CBOR (-1) */
    ASSERT_EQ(skydeck_cbor_decode_cmd(vec, 0u, &dec), ERR_MALFORMED_CBOR);
    ASSERT_EQ(skydeck_cbor_decode_cmd(vec, vlen - 1u, &dec), ERR_MALFORMED_CBOR);
    ASSERT_EQ(skydeck_cbor_decode_cmd(vec, 10u, &dec), ERR_MALFORMED_CBOR);
    memcpy(bad, vec, vlen); bad[0] = 0xA6u;
    ASSERT_EQ(skydeck_cbor_decode_cmd(bad, vlen, &dec), ERR_MALFORMED_CBOR);
    memcpy(bad, vec, vlen); bad[vlen] = 0x00u;
    ASSERT_EQ(skydeck_cbor_decode_cmd(bad, vlen + 1u, &dec), ERR_MALFORMED_CBOR);

    skydeck_fw_config_t cfg;
    skydeck_fw_t fw;
    init_cfg(&cfg);
    size_t rlen = build_signed(reenc, sizeof(reenc), k_veh_id, cfg.hmac_key,
                               1u, k_base_ts, SKYDECK_CMD_ARM, NULL, 0u);
    ASSERT_EQ(rlen, vlen);
    ASSERT_EQ(memcmp(reenc, vec, vlen), 0);

    ASSERT_EQ(skydeck_fw_init(&fw, &cfg, NULL), SKYDECK_OK);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, vec, vlen, k_base_ts), SKYDECK_OK);
    ASSERT_EQ(fw.fsm_state, SKYDECK_FSM_ARMED);

    float pos[3] = { 1.0f, 2.5f, -3.0f };
    size_t tlen = 0u;
    ASSERT_EQ(skydeck_fw_encode_telemetry(&fw, pos, k_base_ts, tbuf, sizeof(tbuf), &tlen), SKYDECK_OK);
    ASSERT_EQ(tbuf[0], 0xAAu);
    ASSERT_EQ(tlen > 70u, 1);
    ASSERT_EQ(skydeck_fw_encode_telemetry(&fw, pos, k_base_ts, tbuf, 16u, &tlen), ERR_MALFORMED_CBOR);
}

static int fail_nv_load(void* ctx, skydeck_nv_record_t* r) {
    (void)ctx; memset(r, 0, sizeof(*r)); return 0;
}
static int fail_nv_save(void* ctx, const skydeck_nv_record_t* r) {
    int* allow = (int*)ctx; (void)r; return (*allow != 0) ? 0 : -1;
}

static void test_security_and_replay(void) {
    uint8_t vec[128], flipped[128], buf[192];
    size_t vlen = read_vector(SKYDECK_SOURCE_DIR "/specs/test-vectors/cbor_arm_valid.bin",
                              vec, sizeof(vec));
#if (SKYDECK_TARGET_SIM == 0)
    const char* nv_path = "/tmp/skydeck_test_nv_lote01_nosim.bin";
#else
    const char* nv_path = "/tmp/skydeck_test_nv_lote01_sim.bin";
#endif
    remove(nv_path);

    skydeck_hal_nv_t nv;
    skydeck_nv_posix_ctx_t nv_ctx;
    ASSERT_EQ(skydeck_hal_nv_posix_init(&nv, &nv_ctx, nv_path), 0);

    skydeck_fw_config_t cfg;
    skydeck_fw_t fw, fw_reboot;
    init_cfg(&cfg);
    ASSERT_EQ(skydeck_fw_init(&fw, &cfg, &nv), SKYDECK_OK);
    ASSERT_EQ(fw.boot_epoch, 1u);

    /* 1-bit flip -> -3 */
    memcpy(flipped, vec, vlen); flipped[vlen - 1u] ^= 0x01u;
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, flipped, vlen, k_base_ts), ERR_INVALID_SIGNATURE);

    /* Vehicle mismatch -> -2 */
    static const uint8_t other_veh[16] = {
        'S','K','Y','D','E','C','K','-','V','E','H','-','9','9','9','9'
    };
    size_t len = build_signed(buf, sizeof(buf), other_veh, cfg.hmac_key,
                              1u, k_base_ts, SKYDECK_CMD_ARM, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), ERR_VEHICLE_MISMATCH);

    /* Expired (> 5000 ms) -> -5 */
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, vec, vlen, k_base_ts + 5001ULL), ERR_EXPIRED_COMMAND);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, vec, vlen, k_base_ts - 5001ULL), ERR_EXPIRED_COMMAND);

    /* UINT64_MAX counter -> -4 */
    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       UINT64_MAX, k_base_ts, SKYDECK_CMD_ARM, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), ERR_REPLAY_COUNTER);

    /* Accept counter=1, reject replay <= last, and survive reboot via hal_nv_storage */
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, vec, vlen, k_base_ts + 5000ULL), SKYDECK_OK);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, vec, vlen, k_base_ts), ERR_REPLAY_COUNTER);

    ASSERT_EQ(skydeck_fw_init(&fw_reboot, &cfg, &nv), SKYDECK_OK);
    ASSERT_EQ(fw_reboot.last_accepted_counter, 1u);
    ASSERT_EQ(fw_reboot.boot_epoch, 2u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw_reboot, vec, vlen, k_base_ts), ERR_REPLAY_COUNTER);

    skydeck_fw_set_clock_offset(&fw_reboot, -10000);
    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       2u, k_base_ts, SKYDECK_CMD_ARM, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw_reboot, buf, len, k_base_ts + 10000ULL), SKYDECK_OK);
    remove(nv_path);

    /* Fail-closed NV save: failed save must not mutate FSM state or counter */
    int allow_save = 1;
    skydeck_hal_nv_t fnv = { &allow_save, fail_nv_load, fail_nv_save };
    skydeck_fw_t fw_fail;
    ASSERT_EQ(skydeck_fw_init(&fw_fail, &cfg, &fnv), SKYDECK_OK);
    allow_save = 0;
    ASSERT_EQ(skydeck_fw_process_cbor(&fw_fail, vec, vlen, k_base_ts), ERR_REPLAY_COUNTER);
    ASSERT_EQ(fw_fail.fsm_state, SKYDECK_FSM_DISARMED);
    ASSERT_EQ(fw_fail.last_accepted_counter, 0u);
}

static void test_fsm_flight_and_safety(void) {
    skydeck_fw_config_t cfg;
    skydeck_fw_t fw;
    uint8_t buf[192];
    init_cfg(&cfg);
    ASSERT_EQ(skydeck_fw_init(&fw, &cfg, NULL), SKYDECK_OK);

    /* Invalid DISARMED -> GOTO -> -7 */
    size_t len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                              1u, k_base_ts, SKYDECK_CMD_GOTO, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), ERR_INVALID_TRANSITION);

    /* Pre-arm high throttle & critical battery -> -6 */
    skydeck_fw_update_sensors(&fw, 0.35f, 85u, 98u);
    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       2u, k_base_ts, SKYDECK_CMD_ARM, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), ERR_PREARM_CHECK_FAILED);

    skydeck_fw_update_sensors(&fw, 0.0f, 10u, 98u);
    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       3u, k_base_ts, SKYDECK_CMD_ARM, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), ERR_PREARM_CHECK_FAILED);

    /* Valid ARM -> ARMED -> GOTO -> ACTIVE; reject mid-flight DISARM -> -7 */
    skydeck_fw_update_sensors(&fw, 0.0f, 85u, 98u);
    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       4u, k_base_ts, SKYDECK_CMD_ARM, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), SKYDECK_OK);
    ASSERT_EQ(fw.fsm_state, SKYDECK_FSM_ARMED);

    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       5u, k_base_ts, SKYDECK_CMD_GOTO, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), SKYDECK_OK);
    ASSERT_EQ(fw.fsm_state, SKYDECK_FSM_ACTIVE);

    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       6u, k_base_ts, SKYDECK_CMD_DISARM, NULL, 0u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), ERR_INVALID_TRANSITION);

    /* Geofence 3D: OK, WARN (>=90% radius & alt), BREACH -> RTL */
    float p_ok[3] = { 50.0f, 20.0f, 0.0f }, p_warn[3] = { 92.0f, 10.0f, 0.0f };
    float p_alt_w[3] = { 0.0f, 46.0f, 0.0f }, p_breach[3] = { 105.0f, 10.0f, 0.0f };
    ASSERT_EQ(skydeck_fw_eval_geofence(&fw, p_ok), SKYDECK_GEOFENCE_OK);
    ASSERT_EQ(skydeck_fw_eval_geofence(&fw, p_warn), SKYDECK_GEOFENCE_WARN);
    ASSERT_EQ(skydeck_fw_eval_geofence(&fw, p_alt_w), SKYDECK_GEOFENCE_WARN);
    ASSERT_EQ(skydeck_fw_eval_geofence(&fw, p_breach), SKYDECK_GEOFENCE_BREACH);
    ASSERT_EQ(fw.fsm_state, SKYDECK_FSM_RTL);

    /* Retake control via SET_MODE -> ACTIVE, then failsafe timeout -> RTL */
    uint8_t mode = 2u;
    len = build_signed(buf, sizeof(buf), k_veh_id, cfg.hmac_key,
                       7u, k_base_ts, SKYDECK_CMD_SET_MODE, &mode, 1u);
    ASSERT_EQ(skydeck_fw_process_cbor(&fw, buf, len, k_base_ts), SKYDECK_OK);
    ASSERT_EQ(fw.fsm_state, SKYDECK_FSM_ACTIVE);
    ASSERT_EQ(fw.flight_mode, 2u);

    skydeck_fw_heartbeat(&fw, k_base_ts);
    skydeck_fw_tick(&fw, p_ok, k_base_ts + 1000ULL);
    ASSERT_EQ(fw.fsm_state, SKYDECK_FSM_ACTIVE);
    skydeck_fw_tick(&fw, p_ok, k_base_ts + 1600ULL);
    ASSERT_EQ(fw.fsm_state, SKYDECK_FSM_RTL);

    /* Fault injection gate */
    skydeck_err_t ferr = skydeck_fw_inject_fault(&fw, 0x01u);
#if (SKYDECK_TARGET_SIM == 0)
    ASSERT_EQ(ferr, ERR_FAULT_INJECTION_DISABLED);
    ASSERT_EQ(fw.active_faults_mask, 0u);
#else
    ASSERT_EQ(ferr, SKYDECK_OK);
    ASSERT_EQ(fw.active_faults_mask, 0x01u);
#endif
}

int main(void) {
    test_cbor_and_vector();
    test_security_and_replay();
    test_fsm_flight_and_safety();
    return EXIT_SUCCESS;
}
