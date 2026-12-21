import type { ReactElement } from 'react';
import type { ExerciseId } from '../scene/arenaBuilder';
import { WEATHER_PRESETS, type WeatherPresetId } from '../scene/sceneLifecycle';
import { DRONE_CATALOG, type DroneArchetypeId } from '../sim/droneCatalog';

export type HangarTab = 'fly' | 'flights';

export interface ExerciseOption {
  readonly id: ExerciseId;
  readonly label: string;
  readonly hint: string;
}

export const HANGAR_EXERCISES: readonly ExerciseOption[] = [
  { id: 'free-flight', label: 'Vuelo Libre', hint: 'Arena abierta 6-DOF' },
  { id: 'inspection', label: 'Inspección Técnica', hint: '3 focos térmicos IR' },
  { id: 'emergencies', label: 'Emergencias', hint: 'ATTI, viento y RTL' },
  { id: 'fpv-circuit', label: 'Circuito FPV', hint: '8 gates cronometrados' },
];

export interface FlightLogEntry {
  readonly id: string;
  readonly droneName: string;
  readonly exerciseLabel: string;
  readonly durationSec: number;
  readonly maxAltM: number;
  readonly status: string;
  readonly timestamp: string;
}

export interface HangarOverlayProps {
  activeTab: HangarTab;
  onTabChange: (tab: HangarTab) => void;
  selectedDrone: DroneArchetypeId;
  onSelectDrone: (id: DroneArchetypeId) => void;
  selectedExercise: ExerciseId;
  onSelectExercise: (id: ExerciseId) => void;
  selectedWeather: WeatherPresetId;
  onSelectWeather: (id: WeatherPresetId) => void;
  gamepadLabel: string | null;
  flightHistory: readonly FlightLogEntry[];
  onTakeoff: () => void;
  onOpenSettings: () => void;
}

const WEATHER_LIST = [WEATHER_PRESETS.calm, WEATHER_PRESETS.windy, WEATHER_PRESETS.sunset] as const;

export function HangarOverlay(props: HangarOverlayProps): ReactElement {
  const {
    activeTab, onTabChange, selectedDrone, onSelectDrone, selectedExercise, onSelectExercise,
    selectedWeather, onSelectWeather, gamepadLabel, flightHistory, onTakeoff, onOpenSettings,
  } = props;

  return (
    <div className="overlay-shell hangar-shell" data-testid="hangar-overlay">
      <header className="topbar">
        <div className="topbar-left">
          <span className="brand-mark">SKYDECK</span>
          <nav className="tab-group" aria-label="Navegación principal">
            <button type="button" className={`tab-btn ${activeTab === 'fly' ? 'active' : ''}`} onClick={() => onTabChange('fly')} data-testid="tab-fly">
              Volar
            </button>
            <button type="button" className={`tab-btn ${activeTab === 'flights' ? 'active' : ''}`} onClick={() => onTabChange('flights')} data-testid="tab-flights">
              Mis Vuelos
            </button>
          </nav>
        </div>

        <div className="topbar-right">
          <button type="button" className="pill-btn" onClick={onOpenSettings} data-testid="controller-pill">
            <span className={`dot ${gamepadLabel ? 'dot-ok' : 'dot-idle'}`} />
            {gamepadLabel ? `Mando: ${gamepadLabel.slice(0, 18)}` : 'Teclado · WASD'}
          </button>
          <button type="button" className="icon-btn" onClick={onOpenSettings} title="Ajustes avanzados (Esc)" aria-label="Ajustes avanzados">
            ⚙ Esc
          </button>
        </div>
      </header>

      {activeTab === 'fly' ? (
        <section className="hangar-dock" aria-label="Configuración de despegue">
          <div className="drone-grid">
            {DRONE_CATALOG.map((d) => {
              const massTxt = d.mass_kg < 1 ? `${Math.round(d.mass_kg * 1000)} g` : `${d.mass_kg.toFixed(1)} kg`;
              return (
                <button
                  key={d.id}
                  type="button"
                  className={`drone-card ${d.id === selectedDrone ? 'selected' : ''}`}
                  onClick={() => onSelectDrone(d.id)}
                  data-testid={`drone-card-${d.id}`}
                >
                  <div className="drone-card-head">
                    <span className="drone-name">{d.name}</span>
                    <span className="badge">{d.hud_style === 'fpv_osd' ? 'FPV' : 'DJI'}</span>
                  </div>
                  <div className="drone-meta">
                    <span>{d.category}</span>
                    <span>{massTxt} · {d.battery.cells}S</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="dock-actions">
            <div className="selector-row">
              <div className="pill-group" role="group" aria-label="Ejercicio">
                {HANGAR_EXERCISES.map((ex) => (
                  <button key={ex.id} type="button" className={`choice-pill ${selectedExercise === ex.id ? 'active' : ''}`} onClick={() => onSelectExercise(ex.id)} title={ex.hint}>
                    {ex.label}
                  </button>
                ))}
              </div>
              <div className="pill-group" role="group" aria-label="Clima">
                {WEATHER_LIST.map((w) => (
                  <button key={w.id} type="button" className={`choice-pill ${selectedWeather === w.id ? 'active' : ''}`} onClick={() => onSelectWeather(w.id)}>
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" className="takeoff-btn" onClick={onTakeoff} data-testid="takeoff-btn">
              Despegar
            </button>
          </div>
        </section>
      ) : (
        <section className="flights-panel" data-testid="flights-panel">
          <div className="panel-head">
            <h2>Mis Vuelos (Sesión Local)</h2>
            <button type="button" className="choice-pill active" onClick={() => onTabChange('fly')}>Nuevo Vuelo</button>
          </div>
          {flightHistory.length === 0 ? (
            <p className="muted-msg">Aún no hay vuelos registrados en esta sesión. Selecciona un dron y pulsa «Despegar».</p>
          ) : (
            <div className="flight-list">
              {flightHistory.map((f) => (
                <div key={f.id} className="flight-row">
                  <span>{f.droneName}</span>
                  <span>{f.exerciseLabel}</span>
                  <span>{f.durationSec.toFixed(1)} s · {f.maxAltM.toFixed(1)} m</span>
                  <span className="badge">{f.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
