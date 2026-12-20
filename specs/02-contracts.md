# 02 — Contratos Técnicos Congelados de SkyDeck

## 1. ABI C Estable (`physics-core/include/sim_core_api.h`)
~~~c
#ifndef SIM_CORE_API_H
#define SIM_CORE_API_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

#define SIM_CORE_ABI_VERSION 1u

typedef enum {
    SIM_FSM_DISARMED = 0, SIM_FSM_ARMED = 1, SIM_FSM_ACTIVE = 2,
    SIM_FSM_RTL = 3, SIM_FSM_LANDED = 4, SIM_FSM_CRASHED = 5
} SimFsmState;

typedef enum {
    SIM_MODE_DJI_CINE = 0, SIM_MODE_DJI_NORMAL = 1, SIM_MODE_DJI_SPORT = 2,
    SIM_MODE_FPV_ANGLE = 3, SIM_MODE_FPV_ACRO = 4, SIM_MODE_ATTI = 5
} SimFlightMode;

typedef enum {
    SIM_SW_ARM = (1u << 0), SIM_SW_RTL = (1u << 1), SIM_SW_EMERGENCY = (1u << 2),
    SIM_SW_RESET = (1u << 3), SIM_SW_MODE_NEXT = (1u << 4)
} SimSwitchMask;

typedef enum {
    SIM_FAULT_NONE = 0u, SIM_FAULT_GPS_LOSS = (1u << 0), SIM_FAULT_LINK_JAM = (1u << 1),
    SIM_FAULT_WIND_GUST = (1u << 2), SIM_FAULT_BATTERY_SAG = (1u << 3)
} SimFaultMask;

typedef struct {
    float throttle; float yaw; float pitch; float roll; float gimbal_pitch;
    uint16_t switches; uint16_t reserved;
} SimControlInput;

typedef struct {
    float mass_kg; float inertia_diag[3]; float arm_length_m; float max_thrust_n;
    float motor_tau_s; float drag_quad; float wind_area_m2;
    float rc_rate[3]; float super_rate[3]; float expo[3]; float gimbal_limits_deg[2];
    float battery_r_int_ohm; uint16_t battery_mah; uint8_t battery_cells; uint8_t allowed_modes_mask;
    float geofence_radius_m; float geofence_max_alt_m; uint32_t failsafe_ms;
} SimDroneSpec;

typedef struct {
    float pos[3]; float quat[4]; float vel[3]; float ang_vel[3]; float motor_rpm[4];
    float gimbal_rad; float battery_pct; float battery_volts; uint32_t active_faults_mask;
    uint8_t fsm_state; uint8_t flight_mode; uint8_t geofence_warn; uint8_t gps_fix;
    uint8_t link_quality; uint8_t reserved[3];
} SimRenderState;

#if defined(__cplusplus)
static_assert(sizeof(SimControlInput) == 24, "SimControlInput must be 24 bytes");
static_assert(sizeof(SimRenderState)  == 88, "SimRenderState must be 88 bytes");
#else
_Static_assert(sizeof(SimControlInput) == 24, "SimControlInput must be 24 bytes");
_Static_assert(sizeof(SimRenderState)  == 88, "SimRenderState must be 88 bytes");
#endif

typedef struct SimContext SimContext;

uint32_t    sim_get_abi_version(void);
SimContext* sim_create(const SimDroneSpec* spec, const uint8_t hmac_key[32], uint64_t rng_seed);
void        sim_destroy(SimContext* ctx);
void        sim_reset(SimContext* ctx, float home_x, float home_y, float home_z);
void        sim_step(SimContext* ctx, const SimControlInput* input, float dt_sec);
void        sim_resolve_contact(SimContext* ctx, const float normal[3], float penetration_m, float friction);
void        sim_notify_collision(SimContext* ctx, float impact_g);
void        sim_set_environment(SimContext* ctx, const float wind_ms[3], float turbulence);
int32_t     sim_inject_fault(SimContext* ctx, uint32_t fault_mask);
void        sim_heartbeat(SimContext* ctx, uint64_t now_ms);
int32_t     sim_apply_signed_cbor(SimContext* ctx, const uint8_t* cbor_buf, size_t cbor_len, uint64_t now_ms);
void        sim_get_render_state(const SimContext* ctx, SimRenderState* out_state);
size_t      sim_encode_telemetry_cbor(SimContext* ctx, uint64_t now_ms, uint8_t* out_buf, size_t out_cap);

#ifdef __cplusplus
}
#endif
#endif /* SIM_CORE_API_H */
~~~

## 2. Protocolo CBOR (`firmware/include/skydeck_proto.h`)
- Claves enteras cortas (RFC 8949 determinista, `no-malloc`).
- `SignedCommand`: `{1: vehicle_id(bstr16), 2: counter(u64), 3: issued_at(u64), 4: cmd(u8: 1=ARM..7=EMERGENCY_STOP), 5: params, 6: sig_type(1=HMAC_SHA256, 2=ED25519), 7: signature}`.
- `TelemetryPacket`: `{1: vehicle_id(bstr16), 2: seq(u64), 3: ts(u64), 4: pos([f32;3]), 5: battery_pct(u8), 6: fsm_state(u8), 7: flight_mode(u8), 8: link_quality(u8), 9: fw_version(u16), 10: auth_tag(bstr32)}`.
- `skydeck_err_t`: `0=SKYDECK_OK`, `-1=ERR_MALFORMED_CBOR`, `-2=ERR_VEHICLE_MISMATCH`, `-3=ERR_INVALID_SIGNATURE`, `-4=ERR_REPLAY_COUNTER`, `-5=ERR_EXPIRED_COMMAND`, `-6=ERR_PREARM_CHECK_FAILED`, `-7=ERR_INVALID_TRANSITION`, `-8=ERR_FAULT_INJECTION_DISABLED`.

## 3. 4 Arquetipos Calibrados (`assets/drones/*.json`)
- `micro-c0.json`: mass 0.249, inertia `[0.0008,0.0014,0.0008]`, arm 0.11, thrust 5.4, tau 0.055, drag 0.18, wind_area 0.025, 2S/2590mAh/0.060ohm, gimbal `[-90,60]` fov 82, modes `DJI_CINE,DJI_NORMAL,DJI_SPORT,ATTI`, audio 290Hz/0.0.
- `cinewhoop-c1.json`: mass 0.380, inertia `[0.0016,0.0028,0.0016]`, arm 0.095, thrust 14.9, tau 0.032, drag 0.34, wind_area 0.035, 4S/2150mAh/0.035ohm, gimbal `[-85,80]` fov 155, modes `DJI_NORMAL,DJI_SPORT,FPV_ACRO,ATTI`, audio 360Hz/0.75.
- `fpv-5inch.json`: mass 0.650, inertia `[0.0032,0.0055,0.0032]`, arm 0.115, thrust 60.5, tau 0.018, drag 0.22, wind_area 0.020, 6S/1300mAh/0.022ohm, gimbal `[15,45]` fov 120, modes `FPV_ANGLE,FPV_ACRO`, audio 420Hz/0.10.
- `industrial-c2.json`: mass 3.500, inertia `[0.085,0.140,0.085]`, arm 0.335, thrust 103.0, tau 0.095, drag 0.45, wind_area 0.110, 6S/5880mAh/0.018ohm, gimbal `[-120,45]` fov 65 + Zoom/IR, modes `DJI_CINE,DJI_NORMAL,DJI_SPORT,ATTI`, audio 145Hz/0.0.

## 4. Escenarios (`assets/maps/<id>/manifest.json`)
- Campos: `id`, `version`, `visual_glb`, `collision_glb`, `hdri_presets` (`calm`, `windy`, `sunset`), `spawn` (`pos`, `yaw_deg`), `default_geofence` (`radius_m`, `max_alt_m`), `fpv_gates[]`, `inspection_targets[]`.
- Incluye `synthetic-test-arena` (0 KB, procedural) para CI y fallback.

## 5. Matriz `RBAC x OrgCapabilities`
- Anillo 1 (Simulador 3D, Hangar, Mandos, Blackbox propia, QR Móvil): `PILOT`, `ADMIN` (siempre ON).
- `fpvRacing`: `PILOT`, `ADMIN` (write); `OBSERVER`, `INSPECTOR` (read).
- `fleetGcs`: `PILOT` (propio), `ADMIN` (flota), `OBSERVER`/`INSPECTOR` (read).
- `instructorLive` (+ `is_simulated=true`): solo `ADMIN`.
- `auditHashChain`: `INSPECTOR`, `ADMIN`.
- `orgAdmin`: solo `ADMIN`.

## 6. Formato `.sdbox` y Vectores Compartidos (`specs/test-vectors/`)
- `.sdbox` Header (64 B): `magic("SDBX",4B)`, `version(u16)`, `tick_hz(u16=240)`, `rng_seed(u64)`, `drone_spec_sha256(32B)`, `map_id_hash(8B)`, `flags(u32)`, `reserved(4B)`.
- `.sdbox` Registros: `0x01 INPUT_FRAME` (tick u32 + 24 B), `0x02 SIGNED_CMD`, `0x03 FAULT_EVENT`, `0x04 STATE_KEYFRAME` cada 1200 ticks (tick u32 + 88 B).
- WebRTC DataChannels: `osd` (40 B, unordered) y `ctrl` (24 B = `SimControlInput`, unordered).
