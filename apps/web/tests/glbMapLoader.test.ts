import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createCollisionResult } from '../src/scene/arenaBuilder';
import { loadMapFromManifest } from '../src/scene/glbMapLoader';
import { parseMapManifest, type MapManifest } from '../src/scene/mapManifest';

const MANIFEST_URL = new URL('../public/assets/maps/synthetic-test-arena/manifest.json', import.meta.url);
const RAW_MANIFEST = readFileSync(MANIFEST_URL, 'utf8');
const validManifest = (): MapManifest => parseMapManifest(RAW_MANIFEST);

function withGlb(manifest: MapManifest, visual = '/assets/maps/demo/scene.glb'): MapManifest {
  return { ...manifest, id: 'demo-map', visual_glb: visual, collision_glb: null };
}

function syntheticScene(): THREE.Group {
  const scene = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.BoxGeometry(20, 0.2, 20), new THREE.MeshStandardMaterial());
  ground.position.set(0, -0.1, 0);
  const obstacle = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  obstacle.position.set(2, 0.5, 0);
  scene.add(ground, obstacle);
  return scene;
}

describe('glbMapLoader — manifiesto declarativo', () => {
  it('carga y valida el manifest.json real de synthetic-test-arena', () => {
    const manifest = validManifest();
    expect(manifest.id).toBe('synthetic-test-arena');
    expect(manifest.visual_glb).toBeNull();
    expect(manifest.collision_glb).toBeNull();
    expect(manifest.spawn.pos).toHaveLength(3);
    expect(manifest.hdri_presets.calm).toBeTruthy();
    expect(manifest.fpv_gates.length).toBeGreaterThan(0);
    expect(manifest.inspection_targets.length).toBeGreaterThan(0);
  });

  it('rechaza JSON inválido, NaN/Inf, radios <= 0 y URLs remotas', () => {
    const base = validManifest();
    expect(() => parseMapManifest('{bad json')).toThrow();
    expect(() => parseMapManifest({ ...base, spawn: { ...base.spawn, pos: [NaN, 0, 0] } })).toThrow();
    expect(() => parseMapManifest({ ...base, spawn: { ...base.spawn, pos: [0, Infinity, 0] } })).toThrow();
    expect(() => parseMapManifest({ ...base, default_geofence: { ...base.default_geofence, radius_m: 0 } })).toThrow();
    expect(() => parseMapManifest({ ...base, visual_glb: 'https://cdn.example/scene.glb' })).toThrow();
    expect(() => parseMapManifest({ ...base, hdri_presets: { ...base.hdri_presets, sunset: 'http://evil/x.hdr' } })).toThrow();
  });
});

describe('glbMapLoader — carga GLB y colisión BVH', () => {
  it('activa sombras, construye BVH de 5 puntos y detecta suelo/obstáculo', async () => {
    const scene = syntheticScene();
    const loader = { loadAsync: async () => scene };
    const loaded = await loadMapFromManifest(withGlb(validManifest()), { loader });

    expect(loaded.fallbackUsed).toBe(false);
    expect(loaded.root).toBe(scene);
    expect(loaded.collider.hasBvh).toBe(true);
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        expect(obj.castShadow).toBe(true);
        expect(obj.receiveShadow).toBe(true);
      }
    });

    const out = createCollisionResult();
    loaded.collider.check5Points([0, 0.05, 0], [0, 0, 0, 1], [0, 0, 0], 0.2, out);
    expect(out.hit).toBe(true);
    const obstacleHit = createCollisionResult();
    loaded.collider.check5Points([2, 1.05, 0], [0, 0, 0, 1], [0, 0, 0], 0.2, obstacleHit);
    expect(obstacleHit.hit).toBe(true);
    const free = createCollisionResult();
    loaded.collider.check5Points([-4, 5, 0], [0, 0, 0, 1], [0, 0, 0], 0.2, free);
    expect(free.hit).toBe(false);
    loaded.dispose();
  });
});

describe('glbMapLoader — fallback seguro y limpieza VRAM', () => {
  it('degrada a synthetic-test-arena ante error y ejecuta 5 ciclos de dispose()', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = { loadAsync: async (): Promise<THREE.Object3D> => { throw new Error('404'); } };
    for (let i = 0; i < 5; i += 1) {
      const loaded = await loadMapFromManifest(withGlb(validManifest()), { loader: failing });
      expect(loaded.fallbackUsed).toBe(true);
      expect(loaded.root.name).toBe('synthetic-test-arena');
      expect(loaded.manifest.id).toBe('synthetic-test-arena');
      expect(() => loaded.dispose()).not.toThrow();
      expect(() => loaded.dispose()).not.toThrow();
    }
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('disposeLoadedMap libera geometrías, materiales y texturas del grafo cargado', async () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    const geoSpy = vi.spyOn(geometry, 'dispose');
    const matSpy = vi.spyOn(material, 'dispose');
    const texSpy = vi.spyOn(texture, 'dispose');
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(geometry, material));

    const loaded = await loadMapFromManifest(withGlb(validManifest()), { loader: { loadAsync: async () => scene } });
    expect(loaded.fallbackUsed).toBe(false);
    loaded.dispose();
    expect(geoSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
    expect(texSpy).toHaveBeenCalledTimes(1);
    expect(scene.children).toHaveLength(0);
  });
});
