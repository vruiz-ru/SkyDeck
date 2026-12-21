import type { SimDroneSpec } from './droneCatalog';

export const SIM_CORE_ABI_VERSION = 1;
export const SIM_CONTROL_INPUT_BYTES = 24;
export const SIM_RENDER_STATE_BYTES = 88;
export const SIM_DRONE_SPEC_BYTES = 100;
const CBOR_SCRATCH_BYTES = 256;

export const enum SimFsmState {
  DISARMED = 0, ARMED = 1, ACTIVE = 2, RTL = 3, LANDED = 4, CRASHED = 5,
}
export const enum SimFlightMode {
  DJI_CINE = 0, DJI_NORMAL = 1, DJI_SPORT = 2, FPV_ANGLE = 3, FPV_ACRO = 4, ATTI = 5,
}
export const enum SimSwitchMask {
  ARM = 1 << 0, RTL = 1 << 1, EMERGENCY = 1 << 2, RESET = 1 << 3, MODE_NEXT = 1 << 4,
}
export const enum SimFaultMask {
  NONE = 0, GPS_LOSS = 1 << 0, LINK_JAM = 1 << 1, WIND_GUST = 1 << 2, BATTERY_SAG = 1 << 3,
}

export interface SimControlInput {
  throttle: number; yaw: number; pitch: number; roll: number; gimbal_pitch: number;
  switches: number; reserved: number;
}

export interface SimRenderState {
  readonly pos: Float32Array;
  readonly quat: Float32Array;
  readonly vel: Float32Array;
  readonly ang_vel: Float32Array;
  readonly motor_rpm: Float32Array;
  gimbal_rad: number; battery_volts: number; active_faults_mask: number;
  battery_pct: number; fsm_state: number; flight_mode: number;
  geofence_warn: number; gps_fix: number; link_quality: number;
}

export interface WasmPhysicsExports {
  readonly HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _sim_get_abi_version(): number;
  _sim_create(specPtr: number, hmacKeyPtr: number, rngSeed: bigint): number;
  _sim_destroy(ctx: number): void;
  _sim_reset(ctx: number, homeX: number, homeY: number, homeZ: number): void;
  _sim_step(ctx: number, inputPtr: number, dtSec: number): void;
  _sim_set_environment(ctx: number, windPtr: number, turbulence: number): void;
  _sim_inject_fault(ctx: number, faultMask: number): number;
  _sim_heartbeat(ctx: number, nowMs: bigint): void;
  _sim_apply_signed_cbor(ctx: number, cborPtr: number, cborLen: number, nowMs: bigint): number;
  _sim_get_render_state(ctx: number, outStatePtr: number): void;
}

export function createEmptyRenderState(): SimRenderState {
  return {
    pos: new Float32Array(3), quat: new Float32Array([0, 0, 0, 1]),
    vel: new Float32Array(3), ang_vel: new Float32Array(3), motor_rpm: new Float32Array(4),
    gimbal_rad: 0, battery_volts: 0, active_faults_mask: 0, battery_pct: 100,
    fsm_state: SimFsmState.DISARMED, flight_mode: SimFlightMode.DJI_NORMAL,
    geofence_warn: 0, gps_fix: 1, link_quality: 100,
  };
}

export function writeSimControlInput(dv: DataView, off: number, inp: SimControlInput): void {
  dv.setFloat32(off + 0, inp.throttle, true);
  dv.setFloat32(off + 4, inp.yaw, true);
  dv.setFloat32(off + 8, inp.pitch, true);
  dv.setFloat32(off + 12, inp.roll, true);
  dv.setFloat32(off + 16, inp.gimbal_pitch, true);
  dv.setUint16(off + 20, inp.switches & 0xffff, true);
  dv.setUint16(off + 22, inp.reserved & 0xffff, true);
}

export function writeSimDroneSpec(dv: DataView, off: number, spec: SimDroneSpec): void {
  dv.setFloat32(off + 0, spec.mass_kg, true);
  for (let i = 0; i < 3; i += 1) {
    dv.setFloat32(off + 4 + i * 4, spec.inertia_diag[i], true);
    dv.setFloat32(off + 36 + i * 4, spec.rc_rate[i], true);
    dv.setFloat32(off + 48 + i * 4, spec.super_rate[i], true);
    dv.setFloat32(off + 60 + i * 4, spec.expo[i], true);
  }
  dv.setFloat32(off + 16, spec.arm_length_m, true);
  dv.setFloat32(off + 20, spec.max_thrust_n, true);
  dv.setFloat32(off + 24, spec.motor_tau_s, true);
  dv.setFloat32(off + 28, spec.drag_quad, true);
  dv.setFloat32(off + 32, spec.wind_area_m2, true);
  dv.setFloat32(off + 72, spec.gimbal_limits_deg[0], true);
  dv.setFloat32(off + 76, spec.gimbal_limits_deg[1], true);
  dv.setFloat32(off + 80, spec.battery_r_int_ohm, true);
  dv.setUint16(off + 84, spec.battery_mah, true);
  dv.setUint8(off + 86, spec.battery_cells);
  dv.setUint8(off + 87, spec.allowed_modes_mask);
  dv.setFloat32(off + 88, spec.geofence_radius_m, true);
  dv.setFloat32(off + 92, spec.geofence_max_alt_m, true);
  dv.setUint32(off + 96, spec.failsafe_ms, true);
}

export function readSimRenderState(dv: DataView, off: number, out: SimRenderState): SimRenderState {
  for (let i = 0; i < 3; i += 1) {
    out.pos[i] = dv.getFloat32(off + i * 4, true);
    out.vel[i] = dv.getFloat32(off + 28 + i * 4, true);
    out.ang_vel[i] = dv.getFloat32(off + 40 + i * 4, true);
  }
  for (let i = 0; i < 4; i += 1) {
    out.quat[i] = dv.getFloat32(off + 12 + i * 4, true);
    out.motor_rpm[i] = dv.getFloat32(off + 52 + i * 4, true);
  }
  out.gimbal_rad = dv.getFloat32(off + 68, true);
  out.battery_volts = dv.getFloat32(off + 72, true);
  out.active_faults_mask = dv.getUint32(off + 76, true);
  out.battery_pct = dv.getUint8(off + 80);
  out.fsm_state = dv.getUint8(off + 81);
  out.flight_mode = dv.getUint8(off + 82);
  out.geofence_warn = dv.getUint8(off + 83);
  out.gps_fix = dv.getUint8(off + 84);
  out.link_quality = dv.getUint8(off + 85);
  return out;
}

export class WasmSimBridge {
  private readonly mod: WasmPhysicsExports;
  private ctx: number;
  private readonly inputPtr: number;
  private readonly statePtr: number;
  private readonly cborPtr: number;
  private readonly windPtr: number;
  private view: DataView;
  private readonly renderState = createEmptyRenderState();

  constructor(mod: WasmPhysicsExports, spec: SimDroneSpec, hmacKey: Uint8Array, rngSeed: bigint) {
    const abi = mod._sim_get_abi_version();
    if (abi !== SIM_CORE_ABI_VERSION) {
      throw new Error(`WASM ABI mismatch: expected ${SIM_CORE_ABI_VERSION}, got ${abi}`);
    }
    if (hmacKey.length !== 32) throw new Error('HMAC key must be 32 bytes');
    this.mod = mod;
    this.view = new DataView(mod.HEAPU8.buffer);
    const specPtr = mod._malloc(SIM_DRONE_SPEC_BYTES);
    const keyPtr = mod._malloc(32);
    this.inputPtr = mod._malloc(SIM_CONTROL_INPUT_BYTES);
    this.statePtr = mod._malloc(SIM_RENDER_STATE_BYTES);
    this.cborPtr = mod._malloc(CBOR_SCRATCH_BYTES);
    this.windPtr = mod._malloc(12);
    this.syncView();
    writeSimDroneSpec(this.view, specPtr, spec);
    mod.HEAPU8.set(hmacKey, keyPtr);
    this.ctx = mod._sim_create(specPtr, keyPtr, rngSeed);
    mod._free(specPtr);
    mod._free(keyPtr);
  }

  private syncView(): DataView {
    if (this.view.buffer !== this.mod.HEAPU8.buffer) {
      this.view = new DataView(this.mod.HEAPU8.buffer);
    }
    return this.view;
  }

  step(input: SimControlInput, dtSec: number): Readonly<SimRenderState> {
    writeSimControlInput(this.syncView(), this.inputPtr, input);
    this.mod._sim_step(this.ctx, this.inputPtr, dtSec);
    this.mod._sim_get_render_state(this.ctx, this.statePtr);
    return readSimRenderState(this.syncView(), this.statePtr, this.renderState);
  }

  reset(x: number, y: number, z: number): void { this.mod._sim_reset(this.ctx, x, y, z); }
  heartbeat(nowMs: number): void { this.mod._sim_heartbeat(this.ctx, BigInt(Math.trunc(nowMs))); }
  injectFault(mask: number): number { return this.mod._sim_inject_fault(this.ctx, mask); }

  setEnvironment(wind: readonly [number, number, number], turbulence: number): void {
    const dv = this.syncView();
    dv.setFloat32(this.windPtr, wind[0], true);
    dv.setFloat32(this.windPtr + 4, wind[1], true);
    dv.setFloat32(this.windPtr + 8, wind[2], true);
    this.mod._sim_set_environment(this.ctx, this.windPtr, turbulence);
  }

  applySignedCbor(frame: Uint8Array, nowMs: number): number {
    if (frame.byteLength > CBOR_SCRATCH_BYTES) return -1;
    this.mod.HEAPU8.set(frame, this.cborPtr);
    return this.mod._sim_apply_signed_cbor(this.ctx, this.cborPtr, frame.byteLength, BigInt(Math.trunc(nowMs)));
  }

  dispose(): void {
    if (this.ctx === 0) return;
    this.mod._sim_destroy(this.ctx);
    this.mod._free(this.inputPtr);
    this.mod._free(this.statePtr);
    this.mod._free(this.cborPtr);
    this.mod._free(this.windPtr);
    this.ctx = 0;
  }
}

export function createMockWasmModule(abiVersion = SIM_CORE_ABI_VERSION): WasmPhysicsExports {
  const HEAPU8 = new Uint8Array(4096);
  const dv = new DataView(HEAPU8.buffer);
  let nextPtr = 64, altY = 0;
  return {
    HEAPU8,
    _malloc(size) { const p = nextPtr; nextPtr = (nextPtr + size + 7) & ~7; return p; },
    _free() { /* bump allocator mock */ },
    _sim_get_abi_version() { return abiVersion; },
    _sim_create() { return 1; },
    _sim_destroy() { /* noop */ },
    _sim_reset(_c, _x, y) { altY = y; },
    _sim_step(_c, inpPtr, dt) { altY += dv.getFloat32(inpPtr, true) * dt; },
    _sim_set_environment() { /* noop */ },
    _sim_inject_fault() { return 0; },
    _sim_heartbeat() { /* noop */ },
    _sim_apply_signed_cbor() { return 0; },
    _sim_get_render_state(_c, outPtr) {
      dv.setFloat32(outPtr + 4, altY, true);
      dv.setFloat32(outPtr + 24, 1.0, true);
      dv.setUint8(outPtr + 80, 99);
      dv.setUint8(outPtr + 84, 1);
      dv.setUint8(outPtr + 85, 100);
    },
  };
}
