import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { RotorAudioEngine } from './audio/rotorAudio';
import { InputManager, type ChannelOrder, type GamepadPresetId, type StickMode } from './input/inputManager';
import { checkDroneCollision5Points, createCollisionResult, type ExerciseId } from './scene/arenaBuilder';
import { SceneLifecycle, WEATHER_PRESETS, type CameraMode, type WeatherPresetId } from './scene/sceneLifecycle';
import type { ThermalPalette } from './scene/thermalShader';
import { LocalCommandSigner, SkydeckCmd } from './sim/cborSigner';
import { droneArchetypeToSimSpec, getDroneArchetype, type DroneArchetypeId } from './sim/droneCatalog';
import {
  createMockWasmModule, SimFaultMask, SimFsmState, SimSwitchMask, WasmSimBridge,
  type SimControlInput, type WasmPhysicsExports,
} from './sim/wasmBridge';
import { CalibrationModal } from './ui/CalibrationModal';
import { buildHudTelemetry, createInitialTelemetry, FlightHud, getHudProfile, type HudTelemetry } from './ui/FlightHud';
import { HANGAR_EXERCISES, HangarOverlay, type FlightLogEntry, type HangarTab } from './ui/HangarOverlay';

interface RawWasm extends Omit<WasmPhysicsExports, '_sim_create' | '_sim_heartbeat' | '_sim_apply_signed_cbor'> {
  _sim_create(sp: number, kp: number, lo: number, hi: number): number;
  _sim_resolve_contact(c: number, np: number, pen: number, fr: number): void;
  _sim_notify_collision(c: number, g: number): void;
  _sim_heartbeat(c: number, lo: number, hi: number): void;
  _sim_apply_signed_cbor(c: number, p: number, l: number, lo: number, hi: number): number;
}
interface SimRuntime {
  bridge: WasmSimBridge; signer: LocalCommandSigner;
  resolveContact: (nx: number, ny: number, nz: number, pen: number, fr: number) => void;
  notifyCollision: (g: number) => void; dispose: () => void;
}

const EMPTY_RPM = new Float32Array(4);
const IDLE_IN: SimControlInput = { throttle: 0, yaw: 0, pitch: 0, roll: 0, gimbal_pitch: 0, switches: 0, reserved: 0 };
const lo32 = (v: bigint): number => Number(v & 0xffffffffn) >>> 0;
const hi32 = (v: bigint): number => Number((v >> 32n) & 0xffffffffn) >>> 0;

function buildRuntime(raw: RawWasm | null, id: DroneArchetypeId): SimRuntime {
  const signer = new LocalCommandSigner(), spec = droneArchetypeToSimSpec(getDroneArchetype(id));
  if (!raw) {
    const bridge = new WasmSimBridge(createMockWasmModule(), spec, signer.key, 42n);
    return { bridge, signer, resolveContact: () => {}, notifyCollision: () => {}, dispose: () => bridge.dispose() };
  }
  let ctx = 0, dv = new DataView(raw.HEAPU8.buffer);
  const nPtr = raw._malloc(12);
  const mod: WasmPhysicsExports = {
    get HEAPU8() { return raw.HEAPU8; },
    _malloc: (s) => raw._malloc(s), _free: (p) => raw._free(p), _sim_get_abi_version: () => raw._sim_get_abi_version(),
    _sim_create: (sp, kp, sd) => (ctx = raw._sim_create(sp, kp, lo32(sd), hi32(sd))),
    _sim_destroy: (c) => { raw._sim_destroy(c); if (c === ctx) ctx = 0; },
    _sim_reset: (c, x, y, z) => raw._sim_reset(c, x, y, z), _sim_step: (c, ip, dt) => raw._sim_step(c, ip, dt),
    _sim_set_environment: (c, wp, tb) => raw._sim_set_environment(c, wp, tb), _sim_inject_fault: (c, m) => raw._sim_inject_fault(c, m),
    _sim_heartbeat: (c, ms) => raw._sim_heartbeat(c, lo32(ms), hi32(ms)),
    _sim_apply_signed_cbor: (c, p, l, ms) => raw._sim_apply_signed_cbor(c, p, l, lo32(ms), hi32(ms)),
    _sim_get_render_state: (c, op) => raw._sim_get_render_state(c, op),
  };
  const bridge = new WasmSimBridge(mod, spec, signer.key, 42n);
  return {
    bridge, signer,
    resolveContact: (nx, ny, nz, pen, fr) => {
      if (!ctx) return;
      if (dv.buffer !== raw.HEAPU8.buffer) dv = new DataView(raw.HEAPU8.buffer);
      dv.setFloat32(nPtr, nx, true); dv.setFloat32(nPtr + 4, ny, true); dv.setFloat32(nPtr + 8, nz, true);
      raw._sim_resolve_contact(ctx, nPtr, pen, fr);
    },
    notifyCollision: (g) => { if (ctx) raw._sim_notify_collision(ctx, g); },
    dispose: () => { bridge.dispose(); raw._free(nPtr); },
  };
}

export function App(): ReactElement {
  const [view, setView] = useState<'hangar' | 'flight'>('hangar');
  const [tab, setTab] = useState<HangarTab>('fly');
  const [droneId, setDroneId] = useState<DroneArchetypeId>('micro-c0');
  const [exercise, setExercise] = useState<ExerciseId>('free-flight');
  const [weather, setWeather] = useState<WeatherPresetId>('calm');
  const [cameraMode, setCameraMode] = useState<CameraMode>('dji');
  const [thermal, setThermal] = useState<ThermalPalette>('off');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inputCfg, setInputCfg] = useState<{ stickMode: StickMode; channelOrder: ChannelOrder; preset: GamepadPresetId; deadzone: number }>({ stickMode: 'mode2', channelOrder: 'AETR', preset: 'dji-fpv', deadzone: 0.04 });
  const [gamepadLabel, setGamepadLabel] = useState<string | null>(null);
  const [faultsMask, setFaultsMask] = useState(0);
  const [history, setHistory] = useState<readonly FlightLogEntry[]>([]);
  const [telemetry, setTelemetry] = useState<HudTelemetry>(createInitialTelemetry);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SceneLifecycle | null>(null);
  const rawWasmRef = useRef<RawWasm | null>(null);
  const rtRef = useRef<SimRuntime | null>(null);
  const inputRef = useRef(new InputManager());
  const audioRef = useRef(new RotorAudioEngine(getDroneArchetype('micro-c0').audio));
  const ctrlRef = useRef<SimControlInput>({ ...IDLE_IN });
  const colRef = useRef(createCollisionResult());
  const loopRef = useRef({
    view: 'hangar' as 'hangar' | 'flight', cameraMode: 'dji' as CameraMode, droneId: 'micro-c0' as DroneArchetypeId,
    weather: 'calm' as WeatherPresetId, faultsMask: 0, flightSec: 0, maxAltM: 0, gatesPassed: 0, nextGate: 0,
    prevReset: false, lastHbMs: 0, lastHudMs: 0, elapsedSec: 0,
  });

  const recreateRuntime = useCallback((id: DroneArchetypeId, w: WeatherPresetId) => {
    rtRef.current?.dispose();
    const rt = buildRuntime(rawWasmRef.current, id), wCfg = WEATHER_PRESETS[w];
    rt.bridge.setEnvironment(wCfg.windMs, wCfg.turbulence);
    rt.bridge.reset(0, 0.14, 0); rtRef.current = rt;
  }, []);
  const armAtSpawn = useCallback((faultOverride?: number) => {
    const rt = rtRef.current;
    if (!rt) return;
    const nowMs = Date.now(), mask = faultOverride ?? loopRef.current.faultsMask;
    rt.bridge.reset(0, 0.14, 0); rt.bridge.heartbeat(nowMs);
    rt.bridge.applySignedCbor(rt.signer.sign(SkydeckCmd.ARM, nowMs), nowMs);
    if (mask !== 0) rt.bridge.injectFault(mask);
    loopRef.current.lastHbMs = nowMs;
  }, []);
  useEffect(() => {
    let alive = true;
    const host = hostRef.current;
    if (!host) return undefined;
    const scene = new SceneLifecycle(host, 'micro-c0', 'calm');
    sceneRef.current = scene; recreateRuntime('micro-c0', 'calm');
    void (async () => {
      try {
        const url = new URL('/wasm/skydeck_physics_wasm.js', window.location.origin).href;
        const m = await (import(/* @vite-ignore */ url) as Promise<{ default: (o: object) => Promise<RawWasm> }>);
        const inst = await m.default({ locateFile: (f: string) => new URL(`/wasm/${f}`, window.location.origin).href });
        if (alive) { rawWasmRef.current = inst; recreateRuntime(loopRef.current.droneId, loopRef.current.weather); }
      } catch { /* mock fallback active */ }
    })();
    const unsub = inputRef.current.onEvent((ev) => setGamepadLabel(ev.type === 'gamepad-connected' ? ev.id : null));
    const onKD = (e: KeyboardEvent): void => { if (e.code === 'Escape') setSettingsOpen((p) => !p); else inputRef.current.onKeyDown(e.code); };
    const onKU = (e: KeyboardEvent): void => inputRef.current.onKeyUp(e.code);
    const onWh = (e: WheelEvent): void => inputRef.current.onMouseWheel(e.deltaY);
    const onRs = (): void => scene.resize(host.clientWidth, host.clientHeight);
    window.addEventListener('keydown', onKD); window.addEventListener('keyup', onKU);
    window.addEventListener('wheel', onWh, { passive: true }); window.addEventListener('resize', onRs);
    let rafId = 0, lastTs = performance.now();
    const tick = (now: number): void => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001)); lastTs = now;
      const ls = loopRef.current, rt = rtRef.current; ls.elapsedSec += dt;
      if (!rt) return;
      const inp = inputRef.current.poll(ctrlRef.current);
      if (ls.view !== 'flight') {
        audioRef.current.update(EMPTY_RPM, false);
        scene.renderFrame(rt.bridge.step(IDLE_IN, 0), dt, ls.elapsedSec, 'hangar'); return;
      }
      const resetDown = (inp.switches & SimSwitchMask.RESET) !== 0;
      if (resetDown && !ls.prevReset) armAtSpawn();
      ls.prevReset = resetDown;
      const nowMs = Date.now();
      if ((ls.faultsMask & SimFaultMask.LINK_JAM) === 0 && nowMs - ls.lastHbMs >= 250) { rt.bridge.heartbeat(nowMs); ls.lastHbMs = nowMs; }
      const st = rt.bridge.step(inp, dt), arch = getDroneArchetype(ls.droneId);
      const col = checkDroneCollision5Points(st.pos, st.quat, st.vel, arch.arm_length_m, scene.arena.obstacles, scene.arena.groundY, colRef.current);
      if (col.hit) {
        if (col.impactG > 8.0) rt.notifyCollision(col.impactG);
        else rt.resolveContact(col.normal[0], col.normal[1], col.normal[2], col.penetration, col.friction);
      }
      ls.flightSec += dt; if (st.pos[1] > ls.maxAltM) ls.maxAltM = st.pos[1];
      const g = scene.arena.gates[ls.nextGate % scene.arena.gates.length];
      if ((st.pos[0] - g.x) ** 2 + (st.pos[1] - g.y) ** 2 + (st.pos[2] - g.z) ** 2 < g.radius * g.radius) { ls.gatesPassed += 1; ls.nextGate += 1; }
      audioRef.current.update(st.motor_rpm, st.fsm_state >= SimFsmState.ARMED && st.fsm_state <= SimFsmState.RTL);
      scene.renderFrame(st, dt, ls.elapsedSec, ls.cameraMode);
      if (now - ls.lastHudMs >= 66) { ls.lastHudMs = now; setTelemetry(buildHudTelemetry(st, arch.battery.cells, ls.flightSec, ls.gatesPassed)); }
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      alive = false; cancelAnimationFrame(rafId); unsub();
      window.removeEventListener('keydown', onKD); window.removeEventListener('keyup', onKU);
      window.removeEventListener('wheel', onWh); window.removeEventListener('resize', onRs);
      audioRef.current.dispose(); rtRef.current?.dispose(); scene.dispose();
    };
  }, [armAtSpawn, recreateRuntime]);

  const onSelectDrone = (id: DroneArchetypeId): void => {
    const arch = getDroneArchetype(id);
    setDroneId(id); loopRef.current.droneId = id;
    sceneRef.current?.setDrone(id); sceneRef.current?.setCameraFov(arch.camera.fov_deg); audioRef.current.setProfile(arch.audio);
    if (id !== 'industrial-c2') { setThermal('off'); sceneRef.current?.setThermalPalette('off', 0); }
    recreateRuntime(id, weather);
  };
  const onSelectWeather = (w: WeatherPresetId): void => {
    setWeather(w); loopRef.current.weather = w;
    const cfg = sceneRef.current?.setWeather(w) ?? WEATHER_PRESETS[w];
    rtRef.current?.bridge.setEnvironment(cfg.windMs, cfg.turbulence);
  };
  const onTakeoff = (): void => {
    void audioRef.current.unlock();
    const arch = getDroneArchetype(droneId), cam: CameraMode = getHudProfile(droneId) === 'fpv' ? 'fpv' : 'dji';
    const fMask = exercise === 'emergencies' ? SimFaultMask.GPS_LOSS : 0;
    setFaultsMask(fMask); setCameraMode(cam); sceneRef.current?.setCameraFov(arch.camera.fov_deg);
    Object.assign(loopRef.current, { view: 'flight', cameraMode: cam, faultsMask: fMask, flightSec: 0, maxAltM: 0, gatesPassed: 0, nextGate: 0 });
    inputRef.current.setFlightActive(true); armAtSpawn(fMask); setView('flight');
  };
  const onExitFlight = (): void => {
    const ls = loopRef.current, ex = HANGAR_EXERCISES.find((e) => e.id === exercise);
    setHistory((p) => [{ id: `${Date.now()}`, droneName: getDroneArchetype(droneId).name, exerciseLabel: ex?.label ?? exercise, durationSec: ls.flightSec, maxAltM: ls.maxAltM, status: telemetry.fsmState === SimFsmState.CRASHED ? 'CRASH' : 'OK', timestamp: new Date().toLocaleTimeString() }, ...p.slice(0, 7)]);
    ls.view = 'hangar'; inputRef.current.setFlightActive(false); setThermal('off'); sceneRef.current?.setThermalPalette('off', 0); setView('hangar');
  };

  return (
    <main className="app-viewport" data-testid="skydeck-app">
      <div ref={hostRef} className="canvas-host" />
      {view === 'hangar' ? (
        <HangarOverlay
          activeTab={tab} onTabChange={setTab} selectedDrone={droneId} onSelectDrone={onSelectDrone}
          selectedExercise={exercise} onSelectExercise={setExercise} selectedWeather={weather} onSelectWeather={onSelectWeather}
          gamepadLabel={gamepadLabel} flightHistory={history} onTakeoff={onTakeoff} onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <FlightHud
          archetypeId={droneId} droneName={getDroneArchetype(droneId).name} telemetry={telemetry} cameraMode={cameraMode} thermalPalette={thermal}
          onToggleCamera={() => { const n: CameraMode = cameraMode === 'fpv' ? 'dji' : 'fpv'; setCameraMode(n); loopRef.current.cameraMode = n; }}
          onCycleThermal={() => { const n: ThermalPalette = thermal === 'off' ? 'white-hot' : thermal === 'white-hot' ? 'ironbow' : 'off'; setThermal(n); sceneRef.current?.setThermalPalette(n, loopRef.current.elapsedSec); }}
          onTriggerRth={() => { const rt = rtRef.current; if (rt) { const ms = Date.now(); rt.bridge.applySignedCbor(rt.signer.sign(SkydeckCmd.RTL, ms), ms); } }}
          onResetDrone={() => armAtSpawn()} onExitFlight={onExitFlight} onOpenSettings={() => setSettingsOpen(true)}
        />
      )}
      <CalibrationModal
        open={settingsOpen} {...inputCfg} activeFaultsMask={faultsMask} liveInput={ctrlRef.current}
        onStickModeChange={(stickMode) => { setInputCfg((c) => ({ ...c, stickMode })); inputRef.current.setStickMode(stickMode); }}
        onChannelOrderChange={(channelOrder) => { setInputCfg((c) => ({ ...c, channelOrder })); inputRef.current.setChannelOrder(channelOrder); }}
        onPresetChange={(preset) => { setInputCfg((c) => ({ ...c, preset })); inputRef.current.setPreset(preset); }}
        onDeadzoneChange={(deadzone) => { setInputCfg((c) => ({ ...c, deadzone })); inputRef.current.setDeadzone(deadzone); }}
        onToggleFault={(b) => { const n = (faultsMask ^ b) >>> 0; setFaultsMask(n); loopRef.current.faultsMask = n; rtRef.current?.bridge.injectFault(n); }}
        onClearFaults={() => { setFaultsMask(0); loopRef.current.faultsMask = 0; rtRef.current?.bridge.injectFault(0); }}
        onResetDrone={() => { armAtSpawn(); setSettingsOpen(false); }} onClose={() => setSettingsOpen(false)}
      />
    </main>
  );
}
