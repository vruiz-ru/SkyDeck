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
    float gimbal_rad; float battery_volts; uint32_t active_faults_mask;
    uint8_t battery_pct; uint8_t fsm_state; uint8_t flight_mode; uint8_t geofence_warn;
    uint8_t gps_fix; uint8_t link_quality; uint8_t reserved[2];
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
