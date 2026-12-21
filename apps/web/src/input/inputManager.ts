import { SimSwitchMask, type SimControlInput } from '../sim/wasmBridge';

export type StickMode = 'mode2' | 'mode1';
export type ChannelOrder = 'AETR' | 'TAER';
export type GamepadPresetId = 'dji-fpv' | 'radiomaster-aetr';
export type ControlAxis = 'throttle' | 'yaw' | 'pitch' | 'roll';

export interface AxisCalibration {
  min: number;
  center: number;
  max: number;
  inverted: boolean;
}

export interface GamepadLike {
  readonly id: string;
  readonly connected: boolean;
  readonly axes: ReadonlyArray<number>;
  readonly buttons: ReadonlyArray<{ readonly pressed: boolean; readonly value: number }>;
}

export interface InputEvent {
  readonly type: 'gamepad-connected' | 'gamepad-disconnected';
  readonly id: string;
  readonly failsafeRtl: boolean;
}

export interface InputManagerOptions {
  preset?: GamepadPresetId;
  stickMode?: StickMode;
  channelOrder?: ChannelOrder;
  deadzone?: number;
}

const DEFAULT_CAL = (): AxisCalibration => ({ min: -1, center: 0, max: 1, inverted: false });
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export class InputManager {
  private preset: GamepadPresetId;
  private stickMode: StickMode;
  private channelOrder: ChannelOrder;
  private deadzone: number;
  private readonly cal: Record<ControlAxis, AxisCalibration> = {
    throttle: DEFAULT_CAL(),
    yaw: DEFAULT_CAL(),
    pitch: DEFAULT_CAL(),
    roll: DEFAULT_CAL(),
  };
  private readonly keys = new Set<string>();
  private readonly listeners = new Set<(ev: InputEvent) => void>();
  private activeGamepadId: string | null = null;
  private flightActive = false;
  private failsafeRtlLatched = false;
  private gimbalPitch = 0;

  constructor(opts: InputManagerOptions = {}) {
    this.preset = opts.preset ?? 'dji-fpv';
    this.stickMode = opts.stickMode ?? 'mode2';
    this.channelOrder = opts.channelOrder ?? 'AETR';
    this.deadzone = clamp(opts.deadzone ?? 0.04, 0.02, 0.10);
  }

  setPreset(preset: GamepadPresetId): void {
    this.preset = preset;
    if (preset === 'radiomaster-aetr') this.channelOrder = 'AETR';
  }

  setStickMode(mode: StickMode): void { this.stickMode = mode; }
  setChannelOrder(order: ChannelOrder): void { this.channelOrder = order; }
  setDeadzone(dz: number): void { this.deadzone = clamp(dz, 0.02, 0.10); }
  setFlightActive(active: boolean): void {
    this.flightActive = active;
    if (!active) this.failsafeRtlLatched = false;
  }

  setAxisCalibration(axis: ControlAxis, patch: Partial<AxisCalibration>): void {
    Object.assign(this.cal[axis], patch);
  }

  onKeyDown(code: string): void { this.keys.add(code); }
  onKeyUp(code: string): void { this.keys.delete(code); }
  onMouseWheel(deltaY: number): void {
    this.gimbalPitch = clamp(this.gimbalPitch - Math.sign(deltaY) * 0.05, -1, 1);
  }
  setGimbalPitch(value: number): void { this.gimbalPitch = clamp(value, -1, 1); }

  onEvent(cb: (ev: InputEvent) => void): () => void {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }

  handleGamepadDisconnected(id: string): void {
    if (this.activeGamepadId !== id) return;
    this.activeGamepadId = null;
    const failsafeRtl = this.flightActive;
    if (failsafeRtl) this.failsafeRtlLatched = true;
    this.emit({ type: 'gamepad-disconnected', id, failsafeRtl });
  }

  private emit(ev: InputEvent): void {
    for (const cb of this.listeners) cb(ev);
  }

  private normalizeAxis(raw: number, axis: ControlAxis): number {
    const c = this.cal[axis];
    let v = raw >= c.center
      ? (raw - c.center) / Math.max(1e-4, c.max - c.center)
      : (raw - c.center) / Math.max(1e-4, c.center - c.min);
    v = clamp(v, -1, 1);
    if (c.inverted) v = -v;
    if (axis !== 'throttle' && Math.abs(v) < this.deadzone) return 0;
    return v;
  }

  private readGamepadAxes(pad: GamepadLike, out: SimControlInput): void {
    const a = pad.axes;
    let rawRoll = 0, rawPitch = 0, rawThrottle = -1, rawYaw = 0;

    if (this.preset === 'radiomaster-aetr') {
      if (this.channelOrder === 'AETR') {
        rawRoll = a[0] ?? 0; rawPitch = a[1] ?? 0; rawThrottle = a[2] ?? -1; rawYaw = a[3] ?? 0;
      } else {
        rawThrottle = a[0] ?? -1; rawRoll = a[1] ?? 0; rawPitch = a[2] ?? 0; rawYaw = a[3] ?? 0;
      }
      if (this.stickMode === 'mode1') {
        const tmp = rawThrottle; rawThrottle = rawPitch; rawPitch = tmp;
      }
    } else {
      const lx = a[0] ?? 0, ly = -(a[1] ?? 0), rx = a[2] ?? 0, ry = -(a[3] ?? 0);
      rawYaw = lx;
      rawRoll = rx;
      if (this.stickMode === 'mode2') {
        rawThrottle = ly; rawPitch = ry;
      } else {
        rawPitch = ly; rawThrottle = ry;
      }
    }

    const thrNorm = this.normalizeAxis(rawThrottle, 'throttle');
    out.throttle = clamp((thrNorm + 1) * 0.5, 0, 1);
    out.yaw = this.normalizeAxis(rawYaw, 'yaw');
    out.pitch = this.normalizeAxis(rawPitch, 'pitch');
    out.roll = this.normalizeAxis(rawRoll, 'roll');
    out.gimbal_pitch = this.gimbalPitch;
  }

  private readKeyboard(out: SimControlInput): void {
    const up = this.keys.has('KeyW') ? 1 : 0;
    const dn = this.keys.has('KeyS') ? 1 : 0;
    const yawR = this.keys.has('KeyD') ? 1 : 0;
    const yawL = this.keys.has('KeyA') ? 1 : 0;
    const pFwd = this.keys.has('ArrowUp') ? 1 : 0;
    const pBack = this.keys.has('ArrowDown') ? 1 : 0;
    const rRight = this.keys.has('ArrowRight') ? 1 : 0;
    const rLeft = this.keys.has('ArrowLeft') ? 1 : 0;

    out.throttle = up && !dn ? 0.75 : dn && !up ? 0.1 : 0.5;
    out.yaw = (yawR - yawL) * 0.8;
    out.pitch = (pFwd - pBack) * 0.8;
    out.roll = (rRight - rLeft) * 0.8;
    out.gimbal_pitch = this.gimbalPitch;
  }

  private readSwitches(pad: GamepadLike | null): number {
    let sw = 0;
    if (this.keys.has('Space') || pad?.buttons[0]?.pressed) sw |= SimSwitchMask.ARM;
    if (this.keys.has('KeyH') || pad?.buttons[1]?.pressed || this.failsafeRtlLatched) {
      sw |= SimSwitchMask.RTL;
    }
    if (this.keys.has('KeyM') || pad?.buttons[2]?.pressed) sw |= SimSwitchMask.MODE_NEXT;
    if (this.keys.has('KeyR') || pad?.buttons[3]?.pressed) sw |= SimSwitchMask.RESET;
    return sw;
  }

  poll(out: SimControlInput, gamepads?: ReadonlyArray<GamepadLike | null>): SimControlInput {
    const pads = gamepads ?? (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []);
    let activePad: GamepadLike | null = null;
    for (let i = 0; i < pads.length; i += 1) {
      const p = pads[i];
      if (p && p.connected) { activePad = p; break; }
    }

    if (activePad) {
      if (this.activeGamepadId !== activePad.id) {
        this.activeGamepadId = activePad.id;
        this.failsafeRtlLatched = false;
        this.emit({ type: 'gamepad-connected', id: activePad.id, failsafeRtl: false });
      }
      this.readGamepadAxes(activePad, out);
    } else {
      if (this.activeGamepadId !== null) {
        this.handleGamepadDisconnected(this.activeGamepadId);
      }
      this.readKeyboard(out);
    }

    out.switches = this.readSwitches(activePad);
    out.reserved = 0;
    return out;
  }
}
