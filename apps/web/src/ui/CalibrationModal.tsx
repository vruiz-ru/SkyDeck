import type { ReactElement } from 'react';
import type { ChannelOrder, GamepadPresetId, StickMode } from '../input/inputManager';
import { SimFaultMask, type SimControlInput } from '../sim/wasmBridge';

export interface CalibrationModalProps {
  open: boolean;
  stickMode: StickMode;
  channelOrder: ChannelOrder;
  preset: GamepadPresetId;
  deadzone: number;
  activeFaultsMask: number;
  liveInput: Readonly<SimControlInput>;
  onStickModeChange: (mode: StickMode) => void;
  onChannelOrderChange: (order: ChannelOrder) => void;
  onPresetChange: (preset: GamepadPresetId) => void;
  onDeadzoneChange: (dz: number) => void;
  onToggleFault: (maskBit: number) => void;
  onClearFaults: () => void;
  onResetDrone: () => void;
  onClose: () => void;
}

const FAULT_OPTIONS: readonly { readonly bit: number; readonly label: string }[] = [
  { bit: SimFaultMask.GPS_LOSS, label: 'Pérdida GPS -> ATTI' },
  { bit: SimFaultMask.WIND_GUST, label: 'Ráfaga de Viento' },
  { bit: SimFaultMask.LINK_JAM, label: 'Jamming Enlace -> RTL' },
  { bit: SimFaultMask.BATTERY_SAG, label: 'Caída Batería' },
];

export function CalibrationModal(props: CalibrationModalProps): ReactElement | null {
  if (!props.open) return null;
  const {
    stickMode, channelOrder, preset, deadzone, activeFaultsMask, liveInput,
    onStickModeChange, onChannelOrderChange, onPresetChange, onDeadzoneChange,
    onToggleFault, onClearFaults, onResetDrone, onClose,
  } = props;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Ajustes Avanzados">
      <div className="modal-card" data-testid="calibration-modal">
        <div className="panel-head">
          <h2>Ajustes Avanzados y Calibración</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            Cerrar (Esc)
          </button>
        </div>

        <div className="modal-grid">
          <section className="modal-section">
            <h3>Mando y Ejes</h3>
            <div className="setting-row">
              <span>Stick Mode</span>
              <div className="pill-group">
                <button type="button" className={`choice-pill ${stickMode === 'mode2' ? 'active' : ''}`} onClick={() => onStickModeChange('mode2')}>Mode 2</button>
                <button type="button" className={`choice-pill ${stickMode === 'mode1' ? 'active' : ''}`} onClick={() => onStickModeChange('mode1')}>Mode 1</button>
              </div>
            </div>

            <div className="setting-row">
              <span>Orden Canales</span>
              <div className="pill-group">
                <button type="button" className={`choice-pill ${channelOrder === 'AETR' ? 'active' : ''}`} onClick={() => onChannelOrderChange('AETR')}>AETR</button>
                <button type="button" className={`choice-pill ${channelOrder === 'TAER' ? 'active' : ''}`} onClick={() => onChannelOrderChange('TAER')}>TAER</button>
              </div>
            </div>

            <div className="setting-row">
              <span>Preset Emisora</span>
              <div className="pill-group">
                <button type="button" className={`choice-pill ${preset === 'dji-fpv' ? 'active' : ''}`} onClick={() => onPresetChange('dji-fpv')}>DJI FPV</button>
                <button type="button" className={`choice-pill ${preset === 'radiomaster-aetr' ? 'active' : ''}`} onClick={() => onPresetChange('radiomaster-aetr')}>RadioMaster</button>
              </div>
            </div>

            <label className="setting-row">
              <span>Deadzone ({Math.round(deadzone * 100)}%)</span>
              <input
                type="range"
                min={0.02}
                max={0.1}
                step={0.01}
                value={deadzone}
                onChange={(e) => onDeadzoneChange(Number(e.target.value))}
              />
            </label>

            <div className="axis-readout">
              <span>THR {(liveInput.throttle * 100).toFixed(0)}%</span>
              <span>YAW {liveInput.yaw.toFixed(2)}</span>
              <span>PIT {liveInput.pitch.toFixed(2)}</span>
              <span>ROL {liveInput.roll.toFixed(2)}</span>
            </div>
            <p className="muted-msg">Teclado: W/S gas · A/D guiñada · Flechas cabeceo/alabeo · Rueda gimbal · H RTL · M modo · R reset</p>
          </section>

          <section className="modal-section">
            <h3>Inyección Local de Fallos (SIM)</h3>
            <div className="fault-grid">
              {FAULT_OPTIONS.map((f) => {
                const on = (activeFaultsMask & f.bit) !== 0;
                return (
                  <button
                    key={f.bit}
                    type="button"
                    className={`choice-pill ${on ? 'active-warn' : ''}`}
                    onClick={() => onToggleFault(f.bit)}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
            <div className="setting-row">
              <button type="button" className="choice-pill" onClick={onClearFaults}>Limpiar Fallos</button>
              <button type="button" className="choice-pill active" onClick={onResetDrone}>Reiniciar Dron (R)</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
