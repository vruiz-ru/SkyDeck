import * as THREE from 'three';
import type { DroneArchetypeId } from '../sim/droneCatalog';
import type { SimRenderState } from '../sim/wasmBridge';
import { createSyntheticArena, type ArenaData } from './arenaBuilder';
import { createDroneMesh, updateDroneVisual, type DroneVisual } from './droneMesh';
import { applyThermalMode, tickThermalUniforms, type ThermalPalette } from './thermalShader';

export type WeatherPresetId = 'calm' | 'windy' | 'sunset';
export type CameraMode = 'hangar' | 'dji' | 'fpv';

export interface WeatherConfig {
  readonly id: WeatherPresetId;
  readonly label: string;
  readonly windMs: readonly [number, number, number];
  readonly turbulence: number;
  readonly skyHex: number;
  readonly fogHex: number;
  readonly fogDensity: number;
  readonly sunHex: number;
  readonly sunIntensity: number;
  readonly sunPos: readonly [number, number, number];
}

export const WEATHER_PRESETS: Record<WeatherPresetId, WeatherConfig> = {
  calm: {
    id: 'calm', label: 'Calma', windMs: [0.4, 0, -0.3], turbulence: 0.15,
    skyHex: 0x0c192c, fogHex: 0x0c192c, fogDensity: 0.0055,
    sunHex: 0xe0f2fe, sunIntensity: 2.2, sunPos: [24, 38, 18],
  },
  windy: {
    id: 'windy', label: 'Viento', windMs: [6.5, 0.3, -3.2], turbulence: 2.4,
    skyHex: 0x162230, fogHex: 0x1e2c3c, fogDensity: 0.0085,
    sunHex: 0xcbd5e1, sunIntensity: 1.7, sunPos: [-22, 26, 20],
  },
  sunset: {
    id: 'sunset', label: 'Atardecer', windMs: [2.2, 0.1, -1.4], turbulence: 0.65,
    skyHex: 0x2a1829, fogHex: 0x3b1f2b, fogDensity: 0.007,
    sunHex: 0xfb923c, sunIntensity: 2.5, sunPos: [-32, 11, -24],
  },
};

export function disposeSceneResources(root: THREE.Object3D): {
  geometries: number; materials: number; textures: number;
} {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  const collectMat = (m: unknown): void => {
    if (!m) return;
    if (Array.isArray(m)) { for (let i = 0; i < m.length; i += 1) collectMat(m[i]); return; }
    if (m instanceof THREE.Material) {
      materials.add(m);
      const rec = m as unknown as Record<string, unknown>;
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
        if (rec[k] instanceof THREE.Texture) textures.add(rec[k] as THREE.Texture);
      }
    }
  };

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry) geometries.add(obj.geometry);
      collectMat(obj.material);
    }
    collectMat(obj.userData.origMaterial);
    collectMat(obj.userData.thermalMaterial);
  });

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
  root.clear();
  return { geometries: geometries.size, materials: materials.size, textures: textures.size };
}

export class SceneLifecycle {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly arena: ArenaData;
  private drone: DroneVisual;
  private readonly bgColor = new THREE.Color(0x0c192c);
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;
  private thermalPalette: ThermalPalette = 'off';
  private readonly thermalMats: THREE.ShaderMaterial[] = [];
  private contextLost = false;
  private disposed = false;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly fpvTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.28);
  private readonly onContextLost: (ev: Event) => void;
  private readonly onContextRestored: () => void;

  constructor(
    container: HTMLElement,
    initialDrone: DroneArchetypeId,
    initialWeather: WeatherPresetId,
    onContextStatus?: (lost: boolean) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = this.bgColor;
    this.fog = new THREE.FogExp2(0x0c192c, 0.0055);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(65, Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight), 0.05, 450);
    this.sunLight = new THREE.DirectionalLight(0xe0f2fe, 2.4);
    this.scene.add(new THREE.HemisphereLight(0xbae6fd, 0x334155, 1.4), this.sunLight);

    this.arena = createSyntheticArena();
    this.scene.add(this.arena.group);
    this.drone = createDroneMesh(initialDrone);
    this.scene.add(this.drone.group);
    this.setWeather(initialWeather);

    this.onContextLost = (ev: Event) => { ev.preventDefault(); this.contextLost = true; onContextStatus?.(true); };
    this.onContextRestored = () => { this.contextLost = false; onContextStatus?.(false); };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored, false);
  }

  setWeather(presetId: WeatherPresetId): WeatherConfig {
    const w = WEATHER_PRESETS[presetId];
    this.bgColor.setHex(w.skyHex);
    this.fog.color.setHex(w.fogHex);
    this.fog.density = w.fogDensity;
    this.sunLight.color.setHex(w.sunHex);
    this.sunLight.intensity = w.sunIntensity;
    this.sunLight.position.set(w.sunPos[0], w.sunPos[1], w.sunPos[2]);
    return w;
  }

  setDrone(archetypeId: DroneArchetypeId): void {
    if (this.drone.archetypeId === archetypeId) return;
    this.scene.remove(this.drone.group);
    disposeSceneResources(this.drone.group);
    this.drone = createDroneMesh(archetypeId);
    this.scene.add(this.drone.group);
    if (this.thermalPalette !== 'off') applyThermalMode(this.scene, this.thermalPalette, 0, this.thermalMats);
  }

  setThermalPalette(palette: ThermalPalette, elapsedSec: number): void {
    this.thermalPalette = palette;
    applyThermalMode(this.scene, palette, elapsedSec, this.thermalMats);
  }

  setCameraFov(fovDeg: number): void {
    const clamped = Math.max(50, Math.min(115, fovDeg));
    if (Math.abs(this.camera.fov - clamped) > 0.25) { this.camera.fov = clamped; this.camera.updateProjectionMatrix(); }
  }

  resize(width: number, height: number): void {
    if (this.disposed) return;
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(Math.max(1, width), Math.max(1, height));
  }

  renderFrame(state: Readonly<SimRenderState>, dtSec: number, elapsedSec: number, mode: CameraMode): void {
    if (this.disposed || this.contextLost) return;
    if (this.thermalPalette !== 'off') tickThermalUniforms(this.thermalMats, elapsedSec);

    if (mode === 'hangar') {
      this.drone.group.position.set(0, 1.55 + Math.sin(elapsedSec * 2.0) * 0.08, 0);
      this.drone.group.rotation.set(0.05, elapsedSec * 0.45, Math.sin(elapsedSec * 1.3) * 0.04);
      for (let i = 0; i < this.drone.propellers.length; i += 1) {
        this.drone.propellers[i].rotation.y += (i % 2 === 0 ? 1 : -1) * dtSec * 24;
      }
      this.camera.position.set(Math.sin(elapsedSec * 0.22) * 1.45, 1.85, Math.cos(elapsedSec * 0.22) * 1.45);
      this.tmpLook.set(0, 1.32, 0);
      this.camera.lookAt(this.tmpLook);
    } else {
      updateDroneVisual(this.drone, state, dtSec);
      this.tmpPos.set(state.pos[0], state.pos[1], state.pos[2]);
      this.tmpQuat.set(state.quat[0], state.quat[1], state.quat[2], state.quat[3]);
      if (mode === 'fpv') {
        this.tmpOffset.set(0, 0.04, -0.14).applyQuaternion(this.tmpQuat);
        this.camera.position.copy(this.tmpPos).add(this.tmpOffset);
        this.camera.quaternion.copy(this.tmpQuat).multiply(this.fpvTilt);
      } else {
        this.tmpOffset.set(0, 0.95, 2.55).applyQuaternion(this.tmpQuat);
        this.camera.position.lerp(this.tmpOffset.add(this.tmpPos), Math.min(1, dtSec * 8.5));
        this.tmpLook.set(0, 0.15 + Math.sin(state.gimbal_rad) * 1.8, -4.5).applyQuaternion(this.tmpQuat).add(this.tmpPos);
        this.camera.lookAt(this.tmpLook);
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.thermalMats.length = 0;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    disposeSceneResources(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
