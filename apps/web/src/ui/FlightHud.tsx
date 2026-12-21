import type { ReactElement } from 'react';
import type { CameraMode } from '../scene/sceneLifecycle';
import type { ThermalPalette } from '../scene/thermalShader';
import type { DroneArchetypeId } from '../sim/droneCatalog';
import { SimFaultMask, SimFlightMode, SimFsmState, type SimRenderState } from '../sim/wasmBridge';

export type HudProfile = 'dji' | 'fpv';

export function getHudProfile(archetypeId: DroneArchetypeId): HudProfile {
  return archetypeId === 'fpv-5inch' || archetypeId === 'cinewhoop-c1' ? 'fpv' : 'dji';
}

export interface HudTelemetry {
  altM: number;
  speedMs: number;
  homeDistM: number;
  batteryPct: number;
  batteryVolts: number;
  cells: number;
  gimbalDeg: number;
  fsmState: number;
  flightMode: number;
  geofenceWarn: number;
  gpsFix: number;
  linkQuality: number;
  faultsMask: number;
  pitchDeg: number;
  rollDeg: number;
  flightSec: number;
  gatesPassed: number;
}

export function createInitialTelemetry(): HudTelemetry {
  return {
    altM: 0, speedMs: 0, homeDistM: 0, batteryPct: 100, batteryVolts: 0, cells: 2, gimbalDeg: 0,
    fsmState: SimFsmState.DISARMED, flightMode: SimFlightMode.DJI_NORMAL, geofenceWarn: 0,
    gpsFix: 1, linkQuality: 100, faultsMask: 0, pitchDeg: 0, rollDeg: 0, flightSec: 0, gatesPassed: 0,
  };
}

export function buildHudTelemetry(st: Readonly<SimRenderState>, cells: number, flightSec: number, gatesPassed: number): HudTelemetry {
  const qx = st.quat[0], qy = st.quat[1], qz = st.quat[2], qw = st.quat[3];
  const sinP = Math.max(-1, Math.min(1, 2 * (qw * qx - qy * qz)));
  return {
    altM: Math.max(0, st.pos[1]), speedMs: Math.hypot(st.vel[0], st.vel[1], st.vel[2]), homeDistM: Math.hypot(st.pos[0], st.pos[2]),
    batteryPct: st.battery_pct, batteryVolts: st.battery_volts, cells, gimbalDeg: (st.gimbal_rad * 180) / Math.PI,
    fsmState: st.fsm_state, flightMode: st.flight_mode, geofenceWarn: st.geofence_warn, gpsFix: st.gps_fix,
    linkQuality: st.link_quality, faultsMask: st.active_faults_mask, pitchDeg: (Math.asin(sinP) * 180) / Math.PI,
    rollDeg: (Math.atan2(2 * (qw * qz + qx * qy), 1 - 2 * (qx * qx + qz * qz)) * 180) / Math.PI, flightSec, gatesPassed,
  };
}

export interface FlightHudProps {
  archetypeId: DroneArchetypeId;
  droneName: string;
  telemetry: HudTelemetry;
  cameraMode: CameraMode;
  thermalPalette: ThermalPalette;
  onToggleCamera: () => void;
  onCycleThermal: () => void;
  onTriggerRth: () => void;
  onResetDrone: () => void;
  onExitFlight: () => void;
  onOpenSettings: () => void;
}

const MODE_NAMES: Record<number, string> = {
  [SimFlightMode.DJI_CINE]: 'CINE',
  [SimFlightMode.DJI_NORMAL]: 'NORMAL',
  [SimFlightMode.DJI_SPORT]: 'SPORT',
  [SimFlightMode.FPV_ANGLE]: 'ANGLE',
  [SimFlightMode.FPV_ACRO]: 'ACRO',
  [SimFlightMode.ATTI]: 'ATTI',
};

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const d = Math.floor((sec * 10) % 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

export function FlightHud(props: FlightHudProps): ReactElement {
  const {
    archetypeId, droneName, telemetry: t, cameraMode, thermalPalette,
    onToggleCamera, onCycleThermal, onTriggerRth, onResetDrone, onExitFlight, onOpenSettings,
  } = props;

  const profile = getHudProfile(archetypeId);
  const modeLabel = MODE_NAMES[t.flightMode] ?? 'NORMAL';
  const cellVolts = t.cells > 0 ? t.batteryVolts / t.cells : 0;
  const isAtti = t.flightMode === SimFlightMode.ATTI || t.gpsFix === 0 || (t.faultsMask & SimFaultMask.GPS_LOSS) !== 0;
  const isCrashed = t.fsmState === SimFsmState.CRASHED;
  const isRtl = t.fsmState === SimFsmState.RTL;
  const isGeofence = t.geofenceWarn > 0;
  const pitchShift = Math.max(-28, Math.min(28, t.pitchDeg * 0.9));

  return (
    <div className={`overlay-shell hud-shell hud-${profile}`} data-testid={`hud-${profile}`}>
      <div className="hud-top-stack">
        <header className="hud-topbar">
          <div className="hud-cluster">
            <span className="hud-chip hud-chip-accent">{modeLabel}</span>
            <span className="hud-chip">{droneName}</span>
            {profile === 'dji' ? (
              <span className={`hud-chip ${isAtti ? 'chip-warn' : ''}`}>
                {isAtti ? 'GPS OFF' : 'GPS 18 SAT'}
              </span>
            ) : (
              <span className="hud-chip">LQ {t.linkQuality}%</span>
            )}
          </div>

          <div className="hud-cluster">
            <span className="hud-chip">
              {profile === 'dji'
                ? `BAT ${t.batteryPct}% · ${t.batteryVolts.toFixed(1)}V`
                : `T ${formatClock(t.flightSec)}`}
            </span>
            <button type="button" className="icon-btn" onClick={onExitFlight} data-testid="exit-flight-btn">
              Hangar
            </button>
            <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="Ajustes">
              ⚙ Esc
            </button>
          </div>
        </header>

        <div className="hud-alerts" aria-live="polite">
          {isAtti && <span className="alert-pill alert-warn">ATTI · SIN GPS</span>}
          {isGeofence && <span className="alert-pill alert-warn">GEOFENCE ACTIVO</span>}
          {isRtl && <span className="alert-pill alert-info">RTL · VOLVIENDO A HOME</span>}
          {isCrashed && (
            <button type="button" className="alert-pill alert-danger" onClick={onResetDrone}>
              CRASHED · Pulsa R para reiniciar
            </button>
          )}
        </div>
      </div>

      <div className="hud-middle">
        <svg className="horizon-svg" viewBox="-80 -50 160 100" aria-hidden="true">
          <g transform={`rotate(${-t.rollDeg.toFixed(1)}) translate(0 ${pitchShift.toFixed(1)})`}>
            <line x1="-46" y1="0" x2="-14" y2="0" stroke="currentColor" strokeWidth="1.6" />
            <line x1="14" y1="0" x2="46" y2="0" stroke="currentColor" strokeWidth="1.6" />
            <line x1="-22" y1="-16" x2="22" y2="-16" stroke="currentColor" strokeWidth="1" opacity="0.55" />
            <line x1="-22" y1="16" x2="22" y2="16" stroke="currentColor" strokeWidth="1" opacity="0.55" />
          </g>
          <circle cx="0" cy="0" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>

        {profile === 'dji' && (
          <aside className="hud-rail">
            <div className="rail-metric">
              <span className="metric-lbl">GIMBAL</span>
              <span className="metric-val">{t.gimbalDeg.toFixed(0)}°</span>
            </div>
            <button type="button" className="rail-btn" onClick={onTriggerRth} data-testid="rth-btn">
              RTH
            </button>
            {archetypeId === 'industrial-c2' && (
              <button
                type="button"
                className={`rail-btn ${thermalPalette !== 'off' ? 'active' : ''}`}
                onClick={onCycleThermal}
                data-testid="thermal-btn"
              >
                {thermalPalette === 'off' ? 'IR: OFF' : thermalPalette === 'white-hot' ? 'IR: W-HOT' : 'IR: IRON'}
              </button>
            )}
          </aside>
        )}
      </div>

      <footer className="hud-bottom">
        {profile === 'dji' ? (
          <>
            <div className="telemetry-strip">
              <div className="metric-box"><span className="metric-lbl">ALT</span><span className="metric-val">{t.altM.toFixed(1)} m</span></div>
              <div className="metric-box"><span className="metric-lbl">VEL</span><span className="metric-val">{t.speedMs.toFixed(1)} m/s</span></div>
              <div className="metric-box"><span className="metric-lbl">HOME</span><span className="metric-val">{t.homeDistM.toFixed(1)} m</span></div>
              <div className="metric-box"><span className="metric-lbl">ENLACE</span><span className="metric-val">{t.linkQuality}%</span></div>
            </div>
            <div className="hud-cluster">
              <button type="button" className="choice-pill" onClick={onToggleCamera}>
                Cam: {cameraMode === 'fpv' ? 'FPV' : 'DJI'}
              </button>
              <button type="button" className="choice-pill" onClick={onResetDrone}>
                Reset (R)
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="osd-corner">
              <span>{cellVolts.toFixed(2)}V/c ({t.batteryVolts.toFixed(1)}V)</span>
              <span>BAT {t.batteryPct}%</span>
            </div>
            <div className="osd-corner osd-right">
              <span>{(t.speedMs * 3.6).toFixed(0)} km/h · {t.altM.toFixed(1)} m</span>
              <span>GATES {t.gatesPassed}/8 · R Reset</span>
            </div>
          </>
        )}
      </footer>
    </div>
  );
}
