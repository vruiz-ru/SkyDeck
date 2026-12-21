import * as THREE from 'three';
import type { DroneArchetypeId } from '../sim/droneCatalog';
import type { SimRenderState } from '../sim/wasmBridge';
import { createSyntheticArena, type ArenaData } from './arenaBuilder';
import { createDroneMesh, updateDroneVisual, type DroneVisual } from './droneMesh';
import { EnvironmentManager } from './environmentLoader';
import { createPbrTextureSet } from './pbrTextures';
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
  readonly exposure: number;
}

export const WEATHER_PRESETS: Record<WeatherPresetId, WeatherConfig> = {
  calm: {
    id: 'calm', label: 'Calma', windMs: [0.4, 0, -0.3], turbulence: 0.15,
    skyHex: 0x87b7dc, fogHex: 0xb9d5ea, fogDensity: 0.0028,
    sunHex: 0xfff7e6, sunIntensity: 3.1, sunPos: [36, 44, 24], exposure: 1.06,
  },
  windy: {
    id: 'windy', label: 'Viento', windMs: [6.5, 0.3, -3.2], turbulence: 2.4,
    skyHex: 0x6f8296, fogHex: 0x9aa8b6, fogDensity: 0.0046,
    sunHex: 0xe2ebf5, sunIntensity: 2.1, sunPos: [-28, 30, 22], exposure: 0.98,
  },
  sunset: {
    id: 'sunset', label: 'Atardecer', windMs: [2.2, 0.1, -1.4], turbulence: 0.65,
    skyHex: 0x8b4c3b, fogHex: 0xc97b54, fogDensity: 0.0038,
    sunHex: 0xff9b54, sunIntensity: 3.3, sunPos: [-48, 12, -28], exposure: 1.12,
  },
};

const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap'] as const;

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
      for (let i = 0; i < TEX_KEYS.length; i += 1) {
        const tex = rec[TEX_KEYS[i]];
        if (tex instanceof THREE.Texture) textures.add(tex);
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
    const bvh = obj.userData.bvhCollider as { dispose?: () => void } | undefined;
    if (bvh && typeof bvh.dispose === 'function') bvh.dispose();
    const pbrSet = obj.userData.pbrSet as { dispose?: () => void } | undefined;
    if (pbrSet && typeof pbrSet.dispose === 'function') { pbrSet.dispose(); delete obj.userData.pbrSet; }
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
  private readonly env: EnvironmentManager;
  private drone: DroneVisual;
  private readonly bgColor = new THREE.Color(0x87b7dc);
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fog: THREE.FogExp2;
  private baseFovDeg = 65;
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
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = this.bgColor;
    this.fog = new THREE.FogExp2(0xb9d5ea, 0.0028);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(65, Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight), 0.05, 500);
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3b4238, 0.55);
    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 3.1);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 160;
    this.sunLight.shadow.camera.left = -46;
    this.sunLight.shadow.camera.right = 46;
    this.sunLight.shadow.camera.top = 46;
    this.sunLight.shadow.camera.bottom = -46;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.hemiLight, this.sunLight);

    this.env = new EnvironmentManager(this.scene, this.renderer);
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.arena = createSyntheticArena(createPbrTextureSet(maxAniso));
    this.scene.add(this.arena.group);
    this.drone = createDroneMesh(initialDrone);
    this.scene.add(this.drone.group);
    this.setWeather(initialWeather);

    this.onContextLost = (ev: Event) => { ev.preventDefault(); this.contextLost = true; onContextStatus?.(true); };
    this.onContextRestored = () => { this.contextLost = false; this.env.handleContextRestored(); onContextStatus?.(false); };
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
    this.renderer.toneMappingExposure = w.exposure;
    this.env.applyWeather(presetId);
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
    this.baseFovDeg = Math.max(50, Math.min(115, fovDeg));
    if (Math.abs(this.camera.fov - this.baseFovDeg) > 0.25) {
      this.camera.fov = this.baseFovDeg;
      this.camera.updateProjectionMatrix();
    }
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
      this.drone.group.position.set(0, 1.18 + Math.sin(elapsedSec * 2.0) * 0.06, 0);
      this.drone.group.rotation.set(0.05, elapsedSec * 0.42, Math.sin(elapsedSec * 1.3) * 0.035);
      for (let i = 0; i < this.drone.propellers.length; i += 1) {
        const dir = i % 2 === 0 ? 1 : -1;
        this.drone.propellers[i].visible = true;
        this.drone.propellers[i].rotation.y += dir * dtSec * 26;
        const disc = this.drone.propDiscs[i];
        if (disc) {
          disc.rotation.z += dir * dtSec * 16;
          (disc.material as THREE.MeshStandardMaterial).opacity = 0.28;
        }
      }
      this.camera.position.set(Math.sin(elapsedSec * 0.22) * 1.48, 1.54, Math.cos(elapsedSec * 0.22) * 1.48);
      this.tmpLook.set(0, 1.04, 0);
      this.camera.lookAt(this.tmpLook);
    } else {
      updateDroneVisual(this.drone, state, dtSec);
      const speed = Math.hypot(state.vel[0], state.vel[1], state.vel[2]);
      const targetFov = Math.min(118, this.baseFovDeg + Math.min(14, speed * 0.72));
      if (Math.abs(this.camera.fov - targetFov) > 0.15) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dtSec * 6);
        this.camera.updateProjectionMatrix();
      }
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
    this.env.dispose();
    disposeSceneResources(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
