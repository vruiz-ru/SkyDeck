import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { WeatherPresetId } from './sceneLifecycle';

export const HDRI_PRESET_PATHS: Record<WeatherPresetId, string> = {
  calm: '/assets/hdri/calm.hdr',
  windy: '/assets/hdri/windy.hdr',
  sunset: '/assets/hdri/sunset.hdr',
};

export interface SceneManifest {
  readonly id: string;
  readonly hdri: Partial<Record<WeatherPresetId, string>>;
  readonly glbUrl?: string;
  readonly dracoPath?: string;
  readonly ktx2Path?: string;
}

interface SkyParams {
  readonly turbidity: number; readonly rayleigh: number;
  readonly mieCoefficient: number; readonly mieDirectionalG: number;
  readonly sunPos: readonly [number, number, number];
  readonly envIntensity: number; readonly bgIntensity: number;
}

const SKY_PRESETS: Record<WeatherPresetId, SkyParams> = {
  calm: { turbidity: 2.8, rayleigh: 1.4, mieCoefficient: 0.004, mieDirectionalG: 0.82, sunPos: [36, 44, 24], envIntensity: 1.05, bgIntensity: 1.0 },
  windy: { turbidity: 7.5, rayleigh: 0.9, mieCoefficient: 0.012, mieDirectionalG: 0.72, sunPos: [-28, 30, 22], envIntensity: 0.88, bgIntensity: 0.92 },
  sunset: { turbidity: 8.5, rayleigh: 2.6, mieCoefficient: 0.008, mieDirectionalG: 0.88, sunPos: [-48, 8.5, -28], envIntensity: 1.15, bgIntensity: 1.05 },
};

export function parseSceneManifest(raw: unknown): SceneManifest {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawHdri = (obj.hdri && typeof obj.hdri === 'object' ? obj.hdri : {}) as Record<string, unknown>;
  const hdri: Partial<Record<WeatherPresetId, string>> = {};
  for (const k of ['calm', 'windy', 'sunset'] as const) {
    if (typeof rawHdri[k] === 'string' && rawHdri[k].startsWith('/assets/')) hdri[k] = rawHdri[k];
  }
  const safeAsset = (v: unknown): string | undefined => (typeof v === 'string' && v.startsWith('/assets/') ? v : undefined);
  return {
    id: typeof obj.id === 'string' && obj.id.length > 0 ? obj.id : 'synthetic-industrial',
    hdri, glbUrl: safeAsset(obj.glbUrl), dracoPath: safeAsset(obj.dracoPath), ktx2Path: safeAsset(obj.ktx2Path),
  };
}

/** Optional Draco/KTX2 GLB scenery. Loaders are dynamically imported so they never weigh on the main bundle. */
export async function loadOptionalGlbAsset(manifest: SceneManifest, renderer: THREE.WebGLRenderer | null): Promise<THREE.Group | null> {
  if (!manifest.glbUrl || !renderer) return null;
  const [{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
    import('three/examples/jsm/loaders/KTX2Loader.js'),
  ]);
  const loader = new GLTFLoader();
  const draco = manifest.dracoPath ? new DRACOLoader().setDecoderPath(manifest.dracoPath) : null;
  const ktx2 = manifest.ktx2Path ? new KTX2Loader().setTranscoderPath(manifest.ktx2Path).detectSupport(renderer) : null;
  if (draco) loader.setDRACOLoader(draco);
  if (ktx2) loader.setKTX2Loader(ktx2);
  try {
    return (await loader.loadAsync(manifest.glbUrl)).scene;
  } catch {
    return null;
  } finally {
    draco?.dispose(); ktx2?.dispose();
  }
}

export class EnvironmentManager {
  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer | null;
  private readonly sky: Sky;
  /** Own reference: thermal mode may swap `sky.material`, uniforms must always target the real Sky shader. */
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly sunVec = new THREE.Vector3();
  private readonly rgbeLoader = new RGBELoader();
  private pmrem: THREE.PMREMGenerator | null;
  private readonly envTargets = new Map<WeatherPresetId, THREE.WebGLRenderTarget>();
  private readonly hdriPaths: Record<WeatherPresetId, string>;
  private current: WeatherPresetId = 'calm';
  private loadSeq = 0;
  private disposed = false;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer | null, rawManifest?: unknown) {
    this.scene = scene;
    this.renderer = renderer;
    const manifest = parseSceneManifest(rawManifest ?? {});
    this.hdriPaths = {
      calm: manifest.hdri.calm ?? HDRI_PRESET_PATHS.calm,
      windy: manifest.hdri.windy ?? HDRI_PRESET_PATHS.windy,
      sunset: manifest.hdri.sunset ?? HDRI_PRESET_PATHS.sunset,
    };
    this.sky = new Sky();
    this.skyMat = this.sky.material;
    this.sky.name = 'sky-physical-fallback';
    this.sky.scale.setScalar(420);
    this.sky.userData.thermalHeat = 0.06;
    this.scene.add(this.sky);
    this.pmrem = renderer ? new THREE.PMREMGenerator(renderer) : null;
    this.pmrem?.compileEquirectangularShader();
    if (manifest.glbUrl && renderer) {
      void loadOptionalGlbAsset(manifest, renderer).then((g) => { if (g && !this.disposed) this.scene.add(g); });
    }
  }

  hasSkyFallback(): boolean { return this.sky.parent === this.scene; }

  applyWeather(preset: WeatherPresetId): void {
    if (this.disposed) return;
    this.current = preset;
    const cfg = SKY_PRESETS[preset], u = this.skyMat.uniforms;
    u.turbidity.value = cfg.turbidity; u.rayleigh.value = cfg.rayleigh;
    u.mieCoefficient.value = cfg.mieCoefficient; u.mieDirectionalG.value = cfg.mieDirectionalG;
    this.sunVec.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]).normalize();
    u.sunPosition.value.copy(this.sunVec);

    const cached = this.envTargets.get(preset);
    if (cached) { this.applyRenderTarget(cached, cfg); return; }
    this.showSkyFallback();
    if (!this.renderer || !this.pmrem || typeof window === 'undefined') return;

    const seq = ++this.loadSeq;
    this.rgbeLoader.load(
      this.hdriPaths[preset],
      (hdrTex) => {
        if (this.disposed || !this.pmrem) { hdrTex.dispose(); return; }
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        const rt = this.pmrem.fromEquirectangular(hdrTex);
        hdrTex.dispose();
        this.envTargets.get(preset)?.dispose();
        this.envTargets.set(preset, rt);
        if (seq === this.loadSeq) this.applyRenderTarget(rt, cfg);
      },
      undefined,
      () => { if (!this.disposed && seq === this.loadSeq) this.showSkyFallback(); },
    );
  }

  /** PMREM render targets are lost with the WebGL context: rebuild generator + cache and re-apply weather. */
  handleContextRestored(): void {
    if (this.disposed || !this.renderer) return;
    this.envTargets.forEach((rt) => rt.dispose());
    this.envTargets.clear();
    this.pmrem?.dispose();
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.applyWeather(this.current);
  }

  private showSkyFallback(): void {
    this.scene.environment = null;
    this.scene.background = null;
    this.sky.visible = true;
  }

  private applyRenderTarget(rt: THREE.WebGLRenderTarget, cfg: SkyParams): void {
    this.scene.environment = rt.texture;
    this.scene.background = rt.texture;
    this.scene.backgroundBlurriness = 0.015;
    this.scene.backgroundIntensity = cfg.bgIntensity;
    this.scene.environmentIntensity = cfg.envIntensity;
    this.sky.visible = false;
  }

  dispose(): { geometries: number; materials: number; renderTargets: number } {
    if (this.disposed) return { geometries: 0, materials: 0, renderTargets: 0 };
    this.disposed = true; this.loadSeq += 1;
    let renderTargets = 0;
    this.envTargets.forEach((rt) => { rt.dispose(); renderTargets += 1; });
    this.envTargets.clear();
    this.pmrem?.dispose();
    this.pmrem = null;
    this.scene.environment = null; this.scene.background = null;
    this.scene.remove(this.sky);
    const mats = new Set<THREE.Material>([this.skyMat]);
    for (const m of [this.sky.material, this.sky.userData.origMaterial, this.sky.userData.thermalMaterial]) {
      if (m instanceof THREE.Material) mats.add(m);
    }
    mats.forEach((m) => m.dispose());
    delete this.sky.userData.origMaterial; delete this.sky.userData.thermalMaterial;
    this.sky.geometry.dispose();
    return { geometries: 1, materials: mats.size, renderTargets };
  }
}
