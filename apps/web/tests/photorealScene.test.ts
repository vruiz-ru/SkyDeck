import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { checkDroneCollision5Points, createCollisionResult, createSyntheticArena } from '../src/scene/arenaBuilder';
import { BvhSceneCollider } from '../src/scene/bvhCollider';
import { createDroneMesh, updateDroneVisual } from '../src/scene/droneMesh';
import { EnvironmentManager, HDRI_PRESET_PATHS, parseSceneManifest } from '../src/scene/environmentLoader';
import { createPbrTextureSet } from '../src/scene/pbrTextures';
import { disposeSceneResources, type WeatherPresetId } from '../src/scene/sceneLifecycle';
import { applyThermalMode } from '../src/scene/thermalShader';
import { createEmptyRenderState, SimFsmState } from '../src/sim/wasmBridge';

describe('Lote 03-C — Photoreal PBR, HDRI, BVH 5-Point & VRAM Lifecycle', () => {
  it('resolves all 3 weather HDRI presets to local files and runs headless Sky fallback', () => {
    const presets: readonly WeatherPresetId[] = ['calm', 'windy', 'sunset'];
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const preset of presets) {
      const urlPath = HDRI_PRESET_PATHS[preset];
      expect(urlPath).toBe(`/assets/hdri/${preset}.hdr`);
      const diskPath = path.join(publicDir, urlPath.replace(/^\//, ''));
      expect(existsSync(diskPath)).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(100_000);
    }

    const manifest = parseSceneManifest({
      id: 'industrial-solar', hdri: { calm: '/assets/hdri/calm.hdr' },
      glbUrl: '/assets/maps/industrial/scene.glb', dracoPath: '/assets/draco/', ktx2Path: '/assets/basis/',
    });
    expect(manifest.id).toBe('industrial-solar');
    expect(manifest.glbUrl).toBe('/assets/maps/industrial/scene.glb');

    const scene = new THREE.Scene();
    const env = new EnvironmentManager(scene, null);
    for (const preset of presets) { env.applyWeather(preset); expect(env.hasSkyFallback()).toBe(true); }
    scene.environment = new THREE.Texture();
    env.applyWeather('windy'); // uncached HDRI -> stale env must be cleared, Sky fallback shown
    expect(scene.environment).toBeNull();
    // Regression (review 03-C): thermal mode swaps Sky material -> setWeather must not throw, dispose must free original
    const sky = scene.getObjectByName('sky-physical-fallback') as THREE.Mesh;
    let skyFreed = 0;
    (sky.material as THREE.Material).addEventListener('dispose', () => { skyFreed += 1; });
    applyThermalMode(scene, 'ironbow', 0);
    expect(() => env.applyWeather('sunset')).not.toThrow();
    expect(() => env.handleContextRestored()).not.toThrow();
    const freed = env.dispose();
    expect(skyFreed).toBe(1);
    expect(freed.geometries).toBe(1);
    expect(freed.materials).toBe(2);
  });

  it('runs three-mesh-bvh 5-point collision for ground and hangar wall with indexed outward normals in < 0.1 ms', () => {
    const arena = createSyntheticArena();
    expect(arena.group.name).toBe('synthetic-test-arena');
    expect(arena.bvhCollider).toBeInstanceOf(BvhSceneCollider);
    expect(arena.bvhCollider.hasBvh).toBe(true);

    const out = createCollisionResult();
    const idQuat = new Float32Array([0, 0, 0, 1]);

    // Continuous ground contact
    arena.bvhCollider.check5Points(new Float32Array([0, 0.01, 0]), idQuat, new Float32Array([0, -0.35, 0]), 0.12, out);
    expect(out.hit).toBe(true);
    expect(out.groundContact).toBe(true);
    expect(out.penetration).toBeGreaterThan(0);
    expect(out.normal[0]).toBeCloseTo(0, 5);
    expect(out.normal[1]).toBeCloseTo(1, 5);
    expect(out.normal[2]).toBeCloseTo(0, 5);

    // Hangar back wall collision + regression check on indexed MeshBVH outward normal [0,0,-1]
    const wallPos = new Float32Array([0, 2.2, 17.64]);
    const wallVel = new Float32Array([0, 0, 7.5]);
    arena.bvhCollider.check5Points(wallPos, idQuat, wallVel, 0.14, out);
    expect(out.hit).toBe(true);
    expect(out.groundContact).toBe(false);
    expect(out.penetration).toBeGreaterThan(0);
    expect(out.impactG).toBeGreaterThan(8);
    expect(out.normal[0]).toBeCloseTo(0, 3);
    expect(out.normal[1]).toBeCloseTo(0, 3);
    expect(out.normal[2]).toBeCloseTo(-1, 3);

    const t0 = performance.now();
    for (let i = 0; i < 200; i += 1) {
      checkDroneCollision5Points(wallPos, idQuat, wallVel, 0.14, arena.obstacles, arena.groundY, out);
    }
    expect((performance.now() - t0) / 200).toBeLessThan(0.1);
    disposeSceneResources(arena.group);
  });

  it('builds 4 PBR drone archetypes with 4 propDiscs and disposes 5 full cycles cleanly', () => {
    const pbr = createPbrTextureSet();
    for (const set of [pbr.asphalt, pbr.helipad, pbr.concrete, pbr.carbon, pbr.solar, pbr.metal, pbr.grass]) {
      expect(set.map).toBeInstanceOf(THREE.Texture);
      expect(set.normalMap).toBeInstanceOf(THREE.Texture);
      expect(set.roughnessMap).toBeInstanceOf(THREE.Texture);
    }
    pbr.dispose();

    const archetypes = ['micro-c0', 'cinewhoop-c1', 'fpv-5inch', 'industrial-c2'] as const;
    const state = createEmptyRenderState();
    state.fsm_state = SimFsmState.ACTIVE;

    for (let cycle = 0; cycle < 5; cycle += 1) {
      const root = new THREE.Scene();
      const env = new EnvironmentManager(root, null);
      env.applyWeather(cycle % 3 === 0 ? 'calm' : cycle % 3 === 1 ? 'windy' : 'sunset');
      const arena = createSyntheticArena();
      const drone = createDroneMesh(archetypes[cycle % archetypes.length]);
      expect(drone.propDiscs).toHaveLength(4);
      expect(drone.propellers).toHaveLength(4);

      state.motor_rpm.set([500, 500, 500, 500]);
      updateDroneVisual(drone, state, 1 / 60);
      const lowOp = (drone.propDiscs[0].material as THREE.MeshStandardMaterial).opacity;
      state.motor_rpm.set([14000, 14500, 13800, 14200]);
      updateDroneVisual(drone, state, 1 / 60);
      expect((drone.propDiscs[0].material as THREE.MeshStandardMaterial).opacity).toBeGreaterThan(lowOp);

      // Regression: textures not bound to any material (propBlur/carbon in arena) must still be freed
      const arenaPbr = createPbrTextureSet(2);
      const arena2 = createSyntheticArena(arenaPbr);
      let orphanFreed = 0;
      arenaPbr.propBlur.addEventListener('dispose', () => { orphanFreed += 1; });
      arenaPbr.carbon.normalMap.addEventListener('dispose', () => { orphanFreed += 1; });
      root.add(arena.group, drone.group, arena2.group);
      if (cycle % 2 === 1) applyThermalMode(root, 'ironbow', cycle * 0.5);
      env.dispose();
      const freed = disposeSceneResources(root);
      expect(freed.geometries).toBeGreaterThan(10);
      expect(freed.materials).toBeGreaterThan(5);
      expect(freed.textures).toBeGreaterThan(5);
      expect(root.children).toHaveLength(0);
      expect(orphanFreed).toBe(2);
      expect(drone.group.userData.pbrSet).toBeUndefined();
      expect(arena2.group.userData.pbrSet).toBeUndefined();
    }
  });
});
