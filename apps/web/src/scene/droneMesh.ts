import * as THREE from 'three';
import type { DroneArchetypeId } from '../sim/droneCatalog';
import { SimFsmState, type SimRenderState } from '../sim/wasmBridge';

export interface DroneVisual {
  readonly group: THREE.Group;
  readonly propellers: readonly THREE.Object3D[];
  readonly ledMaterial: THREE.MeshStandardMaterial;
  readonly archetypeId: DroneArchetypeId;
}

interface DronePalette {
  body: number;
  accent: number;
  prop: number;
  armSpan: number;
  bodySize: readonly [number, number, number];
  propRadius: number;
  ducted: boolean;
  skids: boolean;
}

const PALETTES: Record<DroneArchetypeId, DronePalette> = {
  'micro-c0': {
    body: 0xdbe4ee, accent: 0x38bdf8, prop: 0x1e293b,
    armSpan: 0.24, bodySize: [0.14, 0.06, 0.22], propRadius: 0.095, ducted: false, skids: false,
  },
  'cinewhoop-c1': {
    body: 0x1e293b, accent: 0xf59e0b, prop: 0x38bdf8,
    armSpan: 0.22, bodySize: [0.15, 0.07, 0.18], propRadius: 0.088, ducted: true, skids: false,
  },
  'fpv-5inch': {
    body: 0x111827, accent: 0xa855f7, prop: 0x22d3ee,
    armSpan: 0.29, bodySize: [0.11, 0.055, 0.24], propRadius: 0.125, ducted: false, skids: false,
  },
  'industrial-c2': {
    body: 0x0f172a, accent: 0xfacc15, prop: 0x475569,
    armSpan: 0.52, bodySize: [0.28, 0.12, 0.34], propRadius: 0.20, ducted: false, skids: true,
  },
};

const MOTOR_SIGNS: readonly (readonly [number, number])[] = [
  [1, -1], [-1, -1], [-1, 1], [1, 1],
];

const FSM_LED_HEX: Record<number, number> = {
  [SimFsmState.DISARMED]: 0x38bdf8,
  [SimFsmState.ARMED]: 0xf59e0b,
  [SimFsmState.ACTIVE]: 0x22c55e,
  [SimFsmState.RTL]: 0xa855f7,
  [SimFsmState.LANDED]: 0x14b8a6,
  [SimFsmState.CRASHED]: 0xef4444,
};

export function createDroneMesh(archetypeId: DroneArchetypeId): DroneVisual {
  const cfg = PALETTES[archetypeId];
  const group = new THREE.Group();
  group.name = `drone-${archetypeId}`;

  const bodyMat = new THREE.MeshStandardMaterial({ color: cfg.body, roughness: 0.42, metalness: 0.35 });
  const accentMat = new THREE.MeshStandardMaterial({ color: cfg.accent, roughness: 0.3, metalness: 0.4 });
  const propMat = new THREE.MeshStandardMaterial({ color: cfg.prop, roughness: 0.35, metalness: 0.2 });
  const ledMaterial = new THREE.MeshStandardMaterial({
    color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.6, roughness: 0.2,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(cfg.bodySize[0], cfg.bodySize[1], cfg.bodySize[2]), bodyMat);
  body.userData.thermalHeat = 0.72;
  group.add(body);

  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.bodySize[0] * 0.72, cfg.bodySize[1] * 0.55, cfg.bodySize[2] * 0.65),
    accentMat,
  );
  canopy.position.set(0, cfg.bodySize[1] * 0.62, -cfg.bodySize[2] * 0.08);
  canopy.userData.thermalHeat = 0.62;
  group.add(canopy);

  const cam = new THREE.Mesh(
    new THREE.SphereGeometry(cfg.bodySize[1] * 0.45, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.15, metalness: 0.8 }),
  );
  cam.position.set(0, cfg.skids ? -cfg.bodySize[1] * 0.75 : -0.005, -cfg.bodySize[2] * 0.52);
  cam.userData.thermalHeat = 0.82;
  group.add(cam);

  const led = new THREE.Mesh(new THREE.SphereGeometry(cfg.bodySize[1] * 0.26, 10, 8), ledMaterial);
  led.position.set(0, 0.01, cfg.bodySize[2] * 0.54);
  led.userData.thermalHeat = 0.85;
  group.add(led);

  if (cfg.skids) {
    const skidGeo = new THREE.BoxGeometry(0.025, 0.025, cfg.bodySize[2] * 1.15);
    const strutGeo = new THREE.BoxGeometry(0.02, 0.16, 0.02);
    for (const sx of [-1, 1]) {
      const skid = new THREE.Mesh(skidGeo, accentMat);
      skid.position.set(sx * cfg.bodySize[0] * 0.62, -0.17, 0);
      const strut = new THREE.Mesh(strutGeo, bodyMat);
      strut.position.set(sx * cfg.bodySize[0] * 0.55, -0.09, 0);
      group.add(skid, strut);
    }
  }

  const propellers: THREE.Object3D[] = [];
  const d = cfg.armSpan * 0.70710678;
  const armLen = cfg.armSpan * 2;
  for (const angle of [Math.PI * 0.25, -Math.PI * 0.25]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.018, 0.026), bodyMat);
    arm.rotation.y = angle;
    arm.userData.thermalHeat = 0.5;
    group.add(arm);
  }

  const motorGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.032, 12);
  const bladeGeo = new THREE.BoxGeometry(cfg.propRadius * 2, 0.006, 0.022);
  const ductGeo = cfg.ducted ? new THREE.TorusGeometry(cfg.propRadius + 0.014, 0.012, 8, 20) : null;

  for (let i = 0; i < 4; i += 1) {
    const [sx, sz] = MOTOR_SIGNS[i];
    const mx = sx * d;
    const mz = sz * d;
    const motor = new THREE.Mesh(motorGeo, accentMat);
    motor.position.set(mx, 0.02, mz);
    motor.userData.thermalHeat = 0.88;
    group.add(motor);

    if (ductGeo) {
      const duct = new THREE.Mesh(ductGeo, accentMat);
      duct.rotation.x = Math.PI * 0.5;
      duct.position.set(mx, 0.032, mz);
      duct.userData.thermalHeat = 0.42;
      group.add(duct);
    }

    const hub = new THREE.Group();
    hub.position.set(mx, 0.042, mz);
    const blade1 = new THREE.Mesh(bladeGeo, propMat);
    const blade2 = new THREE.Mesh(bladeGeo, propMat);
    blade2.rotation.y = Math.PI * 0.5;
    hub.add(blade1, blade2);
    group.add(hub);
    propellers.push(hub);
  }

  return { group, propellers, ledMaterial, archetypeId };
}

export function updateDroneVisual(
  visual: DroneVisual,
  state: Readonly<SimRenderState>,
  dtSec: number,
): void {
  visual.group.position.set(state.pos[0], state.pos[1], state.pos[2]);
  visual.group.quaternion.set(state.quat[0], state.quat[1], state.quat[2], state.quat[3]);

  for (let i = 0; i < 4 && i < visual.propellers.length; i += 1) {
    const rpm = Math.max(0, state.motor_rpm[i] ?? 0);
    const radPerSec = (rpm * Math.PI) / 30;
    const dir = i % 2 === 0 ? 1 : -1;
    visual.propellers[i].rotation.y += dir * radPerSec * dtSec * 0.18;
  }

  const hex = FSM_LED_HEX[state.fsm_state] ?? 0x38bdf8;
  visual.ledMaterial.color.setHex(hex);
  visual.ledMaterial.emissive.setHex(hex);
}
