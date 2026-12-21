import { describe, expect, it } from 'vitest';
import {
  InputManager,
  type GamepadLike,
  type InputEvent,
} from '../src/input/inputManager';
import { SimSwitchMask, type SimControlInput } from '../src/sim/wasmBridge';

function makeInput(): SimControlInput {
  return {
    throttle: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    gimbal_pitch: 0,
    switches: 0,
    reserved: 0,
  };
}

function makePad(id: string, axes: number[], buttons: number[] = []): GamepadLike {
  return {
    id,
    connected: true,
    axes,
    buttons: buttons.map((v) => ({ pressed: v > 0.5, value: v })),
  };
}

describe('InputManager — Mode 2/Mode 1, deadzone, inversion, keyboard fallback & hot-plug RTL', () => {
  it('maps Mode 2 vs Mode 1 sticks accurately', () => {
    const mgr = new InputManager({ preset: 'dji-fpv', stickMode: 'mode2', deadzone: 0.02 });
    const pad = makePad('DJI FPV Controller', [0.4, -0.8, 0.5, -0.6]);
    const out = makeInput();

    mgr.poll(out, [pad]);
    expect(out.yaw).toBeCloseTo(0.4, 2);
    expect(out.throttle).toBeGreaterThan(0.8);
    expect(out.roll).toBeCloseTo(0.5, 2);
    expect(out.pitch).toBeCloseTo(0.6, 2);

    mgr.setStickMode('mode1');
    mgr.poll(out, [pad]);
    expect(out.pitch).toBeCloseTo(0.8, 2);
    expect(out.throttle).toBeGreaterThan(0.7);
  });

  it('applies deadzone clamping [0.02..0.10] and axis inversion', () => {
    const mgr = new InputManager({ preset: 'radiomaster-aetr', deadzone: 0.08 });
    const out = makeInput();

    mgr.poll(out, [makePad('RadioMaster TX16S', [0.05, 0.05, -1.0, 0.05])]);
    expect(out.roll).toBe(0);
    expect(out.pitch).toBe(0);
    expect(out.yaw).toBe(0);

    mgr.setAxisCalibration('roll', { inverted: true });
    mgr.poll(out, [makePad('RadioMaster TX16S', [0.6, 0.0, 0.0, 0.0])]);
    expect(out.roll).toBeLessThan(-0.5);
  });

  it('falls back non-blockingly to keyboard when no gamepad is connected', () => {
    const mgr = new InputManager();
    const out = makeInput();
    mgr.onKeyDown('KeyW');
    mgr.onKeyDown('ArrowRight');
    mgr.onKeyDown('Space');

    mgr.poll(out, []);
    expect(out.throttle).toBeGreaterThan(0.5);
    expect(out.roll).toBeGreaterThan(0.5);
    expect((out.switches & SimSwitchMask.ARM) !== 0).toBe(true);
  });

  it('triggers SIM_SW_RTL and emits disconnect event when active gamepad disconnects in flight', () => {
    const mgr = new InputManager();
    const events: InputEvent[] = [];
    mgr.onEvent((ev) => events.push(ev));

    const out = makeInput();
    const pad = makePad('DJI FPV Controller', [0, 0, 0, 0]);
    mgr.setFlightActive(true);
    mgr.poll(out, [pad]);
    expect((out.switches & SimSwitchMask.RTL) !== 0).toBe(false);

    mgr.poll(out, []);
    expect((out.switches & SimSwitchMask.RTL) !== 0).toBe(true);
    expect(events.some((e) => e.type === 'gamepad-disconnected' && e.failsafeRtl)).toBe(true);
  });
});
