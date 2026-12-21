import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  checkDroneCollision5Points,
  createCollisionResult,
  createSyntheticArena,
  type ArenaBox,
} from '../src/scene/arenaBuilder';
import { createDroneMesh, updateDroneVisual } from '../src/scene/droneMesh';
import { disposeSceneResources, WEATHER_PRESETS } from '../src/scene/sceneLifecycle';
import { applyThermalMode } from '../src/scene/thermalShader';
import { createEmptyRenderState, SimFsmState } from '../src/sim/wasmBridge';
import { getHudProfile } from '../src/ui/FlightHud';
import { HANGAR_EXERCISES } from '../src/ui/HangarOverlay';

describe('Lote 03-B — 3D Scene, 5-Point Collision, Lifecycle & Contextual HUD', () => {
  it('detects soft ground contact (penetration > 0, normal [0,1,0]) without crash and detects obstacle impact', () => {
    const arena = createSyntheticArena();
    expect(arena.gates).toHaveLength(8);
    expect(arena.thermalTargets).toHaveLength(3);
    expect(arena.obstacles.length).toBeGreaterThan(0);

    const out = createCollisionResult();
    const idQuat = new Float32Array([0, 0, 0, 1]);
    const softPos = new Float32Array([0, 0.01, 0]);
    const softVel = new Float32Array([0, -0.4, 0]);

    checkDroneCollision5Points(softPos, idQuat, softVel, 0.11, arena.obstacles, arena.groundY, out);
    expect(out.hit).toBe(true);
    expect(out.groundContact).toBe(true);
    expect(out.penetration).toBeGreaterThan(0);
    expect(out.normal[0]).toBeCloseTo(0, 5);
    expect(out.normal[1]).toBeCloseTo(1, 5);
    expect(out.normal[2]).toBeCloseTo(0, 5);
    expect(out.impactG).toBeLessThan(8);

    const wall: readonly ArenaBox[] = [
      { minX: -1, minY: 0, minZ: -5.5, maxX: 1, maxY: 4, maxZ: -4.5, label: 'test-wall' },
    ];
    const hitPos = new Float32Array([0, 2.0, -4.48]);
    const hitVel = new Float32Array([0, 0, -6.5]);

    const t0 = performance.now();
    checkDroneCollision5Points(hitPos, idQuat, hitVel, 0.115, wall, 0, out);
    const elapsedMs = performance.now() - t0;

    expect(out.hit).toBe(true);
    expect(out.groundContact).toBe(false);
    expect(out.penetration).toBeGreaterThan(0);
    expect(out.impactG).toBeGreaterThan(8);
    expect(elapsedMs).toBeLessThan(5);

    disposeSceneResources(arena.group);
  });

  it('selects DJI Fly HUD for micro-c0/industrial-c2 and FPV OSD for fpv-5inch/cinewhoop-c1', () => {
    expect(getHudProfile('micro-c0')).toBe('dji');
    expect(getHudProfile('industrial-c2')).toBe('dji');
    expect(getHudProfile('fpv-5inch')).toBe('fpv');
    expect(getHudProfile('cinewhoop-c1')).toBe('fpv');

    expect(HANGAR_EXERCISES).toHaveLength(4);
    expect(Object.keys(WEATHER_PRESETS)).toEqual(['calm', 'windy', 'sunset']);
  });

  it('disposes geometries and materials across 5 consecutive create/destroy cycles without throwing', () => {
    const archetypes = ['micro-c0', 'cinewhoop-c1', 'fpv-5inch', 'industrial-c2'] as const;
    const state = createEmptyRenderState();
    state.fsm_state = SimFsmState.ACTIVE;
    state.motor_rpm.set([7000, 7200, 6900, 7100]);

    for (let cycle = 0; cycle < 5; cycle += 1) {
      const root = new THREE.Scene();
      const arena = createSyntheticArena();
      const drone = createDroneMesh(archetypes[cycle % archetypes.length]);
      root.add(arena.group);
      root.add(drone.group);

      updateDroneVisual(drone, state, 1 / 60);
      if (cycle % 2 === 1) {
        applyThermalMode(root, 'ironbow', cycle * 0.5);
      }

      const freed = disposeSceneResources(root);
      expect(freed.geometries).toBeGreaterThan(5);
      expect(freed.materials).toBeGreaterThan(3);
      expect(root.children).toHaveLength(0);
    }
  });
});
