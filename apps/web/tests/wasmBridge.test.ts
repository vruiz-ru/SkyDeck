import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getDroneArchetype, droneArchetypeToSimSpec } from '../src/sim/droneCatalog';
import {
  SIM_CONTROL_INPUT_BYTES,
  SIM_CORE_ABI_VERSION,
  SIM_RENDER_STATE_BYTES,
  SimFlightMode,
  SimFsmState,
  SimSwitchMask,
  WasmSimBridge,
  createMockWasmModule,
  readSimRenderState,
  writeSimControlInput,
  type SimControlInput,
  type SimRenderState,
} from '../src/sim/wasmBridge';

const CTRL_VECTOR_PATH = path.resolve(
  __dirname,
  '../../../specs/test-vectors/sim_control_input_24b.bin',
);

describe('wasmBridge — ABI 24B/88B layout and 0-alloc step loop', () => {
  it('serializes SimControlInput (24 B) byte-for-byte against sim_control_input_24b.bin', () => {
    const expected = new Uint8Array(readFileSync(CTRL_VECTOR_PATH));
    expect(expected.byteLength).toBe(SIM_CONTROL_INPUT_BYTES);

    const buf = new ArrayBuffer(SIM_CONTROL_INPUT_BYTES);
    const view = new DataView(buf);
    const input: SimControlInput = {
      throttle: 0.5,
      yaw: -0.25,
      pitch: 0.75,
      roll: -0.5,
      gimbal_pitch: 0.125,
      switches: SimSwitchMask.ARM,
      reserved: 0,
    };

    writeSimControlInput(view, 0, input);
    expect(Buffer.from(new Uint8Array(buf)).equals(Buffer.from(expected))).toBe(true);
  });

  it('reads SimRenderState (88 B) with exact C ABI offsets', () => {
    const buf = new ArrayBuffer(SIM_RENDER_STATE_BYTES);
    const dv = new DataView(buf);
    dv.setFloat32(0, 1.5, true);
    dv.setFloat32(4, 2.5, true);
    dv.setFloat32(8, -3.5, true);
    dv.setFloat32(12, 0.0, true);
    dv.setFloat32(24, 1.0, true);
    dv.setFloat32(52, 8500.0, true);
    dv.setFloat32(68, -0.5, true);
    dv.setFloat32(72, 15.2, true);
    dv.setUint32(76, 0x05, true);
    dv.setUint8(80, 88);
    dv.setUint8(81, SimFsmState.ACTIVE);
    dv.setUint8(82, SimFlightMode.DJI_NORMAL);
    dv.setUint8(83, 1);
    dv.setUint8(84, 1);
    dv.setUint8(85, 97);

    const out: SimRenderState = {
      pos: new Float32Array(3),
      quat: new Float32Array(4),
      vel: new Float32Array(3),
      ang_vel: new Float32Array(3),
      motor_rpm: new Float32Array(4),
      gimbal_rad: 0,
      battery_volts: 0,
      active_faults_mask: 0,
      battery_pct: 0,
      fsm_state: 0,
      flight_mode: 0,
      geofence_warn: 0,
      gps_fix: 0,
      link_quality: 0,
    };

    readSimRenderState(dv, 0, out);
    expect(out.pos[0]).toBeCloseTo(1.5, 5);
    expect(out.pos[2]).toBeCloseTo(-3.5, 5);
    expect(out.quat[3]).toBeCloseTo(1.0, 5);
    expect(out.motor_rpm[0]).toBeCloseTo(8500.0, 3);
    expect(out.gimbal_rad).toBeCloseTo(-0.5, 5);
    expect(out.battery_volts).toBeCloseTo(15.2, 4);
    expect(out.active_faults_mask).toBe(0x05);
    expect(out.battery_pct).toBe(88);
    expect(out.fsm_state).toBe(SimFsmState.ACTIVE);
    expect(out.flight_mode).toBe(SimFlightMode.DJI_NORMAL);
    expect(out.link_quality).toBe(97);
  });

  it('verifies ABI version and reuses render state object across step() calls', () => {
    const mod = createMockWasmModule(SIM_CORE_ABI_VERSION);
    const spec = droneArchetypeToSimSpec(getDroneArchetype('micro-c0'));
    const bridge = new WasmSimBridge(mod, spec, new Uint8Array(32), 42n);
    const input: SimControlInput = {
      throttle: 0.5,
      yaw: 0,
      pitch: 0,
      roll: 0,
      gimbal_pitch: 0,
      switches: 0,
      reserved: 0,
    };

    const s1 = bridge.step(input, 1 / 240);
    const s2 = bridge.step(input, 1 / 240);
    expect(s1).toBe(s2);
    bridge.dispose();

    const badMod = createMockWasmModule(99);
    expect(() => new WasmSimBridge(badMod, spec, new Uint8Array(32), 1n)).toThrow(/ABI/);
  });
});
