import * as THREE from 'three';
import type { DroneArchetypeId } from '../sim/droneCatalog';
import { SimFsmState, type SimRenderState } from '../sim/wasmBridge';
import { createDronePbrTextures } from './pbrTextures';

export interface DroneVisual {
  readonly group: THREE.Group;
  readonly propellers: readonly THREE.Object3D[];
  readonly propDiscs: readonly THREE.Mesh[];
  readonly ledMaterial: THREE.MeshStandardMaterial;
  readonly gimbalPivot: THREE.Group;
  readonly archetypeId: DroneArchetypeId;
}

interface DronePalette {
  body: number; accent: number; prop: number; armSpan: number;
  bodySize: readonly [number, number, number]; propRadius: number;
  ducted: boolean; skids: boolean; polymer: boolean;
}

const PALETTES: Record<DroneArchetypeId, DronePalette> = {
  'micro-c0': {
    body: 0xdbe2ea, accent: 0x38bdf8, prop: 0x1e293b, armSpan: 0.24,
    bodySize: [0.13, 0.056, 0.22], propRadius: 0.095, ducted: false, skids: false, polymer: true,
  },
  'cinewhoop-c1': {
    body: 0x262d38, accent: 0xf59e0b, prop: 0x0ea5e9, armSpan: 0.22,
    bodySize: [0.15, 0.066, 0.19], propRadius: 0.088, ducted: true, skids: false, polymer: false,
  },
  'fpv-5inch': {
    body: 0x181d25, accent: 0xa855f7, prop: 0x22d3ee, armSpan: 0.29,
    bodySize: [0.11, 0.052, 0.24], propRadius: 0.125, ducted: false, skids: false, polymer: false,
  },
  'industrial-c2': {
    body: 0x1e2530, accent: 0xfacc15, prop: 0x334155, armSpan: 0.52,
    bodySize: [0.27, 0.115, 0.34], propRadius: 0.20, ducted: false, skids: true, polymer: false,
  },
};

const MOTOR_SIGNS: readonly (readonly [number, number])[] = [[1, -1], [-1, -1], [-1, 1], [1, 1]];

const FSM_LED_HEX: Record<number, number> = {
  [SimFsmState.DISARMED]: 0x38bdf8, [SimFsmState.ARMED]: 0xf59e0b,
  [SimFsmState.ACTIVE]: 0x22c55e, [SimFsmState.RTL]: 0xa855f7,
  [SimFsmState.LANDED]: 0x14b8a6, [SimFsmState.CRASHED]: 0xef4444,
};

function setShadow(obj: THREE.Mesh, heat: number): THREE.Mesh {
  obj.castShadow = true;
  obj.receiveShadow = true;
  obj.userData.thermalHeat = heat;
  return obj;
}

export function createDroneMesh(archetypeId: DroneArchetypeId): DroneVisual {
  const cfg = PALETTES[archetypeId];
  const tex = createDronePbrTextures(4);
  const group = new THREE.Group();
  group.name = `drone-${archetypeId}`;
  group.userData.pbrSet = tex;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: cfg.body,
    map: cfg.polymer ? tex.metal.map : tex.carbon.map,
    normalMap: cfg.polymer ? tex.metal.normalMap : tex.carbon.normalMap,
    roughnessMap: cfg.polymer ? tex.metal.roughnessMap : tex.carbon.roughnessMap,
    roughness: cfg.polymer ? 0.54 : 0.34,
    metalness: cfg.polymer ? 0.12 : 0.38,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1, map: tex.metal.map, normalMap: tex.metal.normalMap, roughnessMap: tex.metal.roughnessMap,
    roughness: 0.26, metalness: 0.86,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xd97706, map: tex.metal.map, normalMap: tex.metal.normalMap, roughnessMap: tex.metal.roughnessMap, roughness: 0.34, metalness: 0.88,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accent, map: tex.metal.map, roughnessMap: tex.metal.roughnessMap, roughness: 0.3, metalness: 0.45,
  });
  const lipoMat = new THREE.MeshStandardMaterial({
    color: 0x111827, map: tex.carbon.map, roughness: 0.62, metalness: 0.15,
  });
  const lensGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x050b16, roughnessMap: tex.metal.roughnessMap, normalMap: tex.metal.normalMap, normalScale: new THREE.Vector2(0.08, 0.08),
    roughness: 0.05, metalness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 2.2,
  });
  const propMat = new THREE.MeshStandardMaterial({
    color: cfg.prop, map: tex.carbon.map, roughness: 0.32, metalness: 0.25,
  });
  const ledMaterial = new THREE.MeshStandardMaterial({
    color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.8, roughness: 0.2,
  });
  const portRedMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 2.0, roughness: 0.2 });
  const stbdGreenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 2.0, roughness: 0.2 });

  const [bw, bh, bd] = cfg.bodySize;
  group.add(setShadow(new THREE.Mesh(new THREE.BoxGeometry(bw, bh * 0.55, bd), bodyMat), 0.72));
  const topPlate = setShadow(new THREE.Mesh(new THREE.BoxGeometry(bw * 0.84, bh * 0.34, bd * 0.82), bodyMat), 0.64);
  topPlate.position.set(0, bh * 0.42, -bd * 0.03);
  const canopy = setShadow(new THREE.Mesh(new THREE.BoxGeometry(bw * 0.62, bh * 0.38, bd * 0.46), accentMat), 0.58);
  canopy.position.set(0, bh * 0.66, -bd * 0.12);
  group.add(topPlate, canopy);

  // Batería LiPo + correa Velcro
  const lipo = setShadow(new THREE.Mesh(new THREE.BoxGeometry(bw * 0.66, bh * 0.58, bd * 0.44), lipoMat), 0.8);
  lipo.position.set(0, bh * 0.88, bd * 0.14);
  const strap = setShadow(new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, bh * 0.64, bd * 0.11), accentMat), 0.48);
  strap.position.set(0, bh * 0.86, bd * 0.14);
  group.add(lipo, strap);

  // Gimbal real + cámara con lente de cristal reflectante
  const gimbalPivot = new THREE.Group();
  gimbalPivot.position.set(0, cfg.skids ? -bh * 0.78 : -bh * 0.12, -bd * 0.52);
  const yoke = setShadow(new THREE.Mesh(new THREE.BoxGeometry(bh * 1.15, bh * 0.24, bh * 0.32), metalMat), 0.65);
  yoke.position.set(0, bh * 0.36, 0);
  const camBody = setShadow(new THREE.Mesh(new THREE.BoxGeometry(bh * 0.85, bh * 0.78, bh * 0.75), bodyMat), 0.82);
  const barrel = setShadow(new THREE.Mesh(new THREE.CylinderGeometry(bh * 0.32, bh * 0.36, bh * 0.34, 16), metalMat), 0.78);
  barrel.rotation.x = Math.PI * 0.5; barrel.position.set(0, 0, -bh * 0.42);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(bh * 0.28, 16, 12), lensGlassMat);
  lens.scale.set(1, 1, 0.45); lens.position.set(0, 0, -bh * 0.56); lens.userData.thermalHeat = 0.74;
  gimbalPivot.add(yoke, camBody, barrel, lens);
  group.add(gimbalPivot);

  // LED trasero FSM + luces de navegación (babor rojo / estribor verde)
  const statusLed = new THREE.Mesh(new THREE.SphereGeometry(bh * 0.24, 10, 8), ledMaterial);
  statusLed.position.set(0, 0.008, bd * 0.54); statusLed.userData.thermalHeat = 0.85;
  group.add(statusLed);

  if (cfg.skids) {
    const skidGeo = new THREE.CylinderGeometry(0.014, 0.014, bd * 1.22, 10);
    const strutGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.18, 8);
    for (const sx of [-1, 1]) {
      const skid = setShadow(new THREE.Mesh(skidGeo, bodyMat), 0.35);
      skid.rotation.x = Math.PI * 0.5; skid.position.set(sx * bw * 0.66, -0.17, 0);
      const strutF = setShadow(new THREE.Mesh(strutGeo, metalMat), 0.35);
      strutF.position.set(sx * bw * 0.58, -0.09, -bd * 0.26);
      const strutR = setShadow(new THREE.Mesh(strutGeo, metalMat), 0.35);
      strutR.position.set(sx * bw * 0.58, -0.09, bd * 0.26);
      group.add(skid, strutF, strutR);
    }
  }

  // Brazos perfilados, motores brushless, LEDs de navegación y discos motion blur
  const propellers: THREE.Object3D[] = [];
  const propDiscs: THREE.Mesh[] = [];
  const d = cfg.armSpan * 0.70710678;
  for (const angle of [Math.PI * 0.25, -Math.PI * 0.25]) {
    const arm = setShadow(new THREE.Mesh(new THREE.BoxGeometry(cfg.armSpan * 2, 0.015, 0.028), bodyMat), 0.5);
    arm.rotation.y = angle;
    group.add(arm);
  }
  const bellGeo = new THREE.CylinderGeometry(0.024, 0.027, 0.024, 16);
  const statorGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.01, 14);
  const nutGeo = new THREE.ConeGeometry(0.009, 0.014, 10);
  const bladeGeo = new THREE.BoxGeometry(cfg.propRadius * 2, 0.004, 0.02);
  const discGeo = new THREE.CircleGeometry(cfg.propRadius, 24);
  const ductGeo = cfg.ducted ? new THREE.TorusGeometry(cfg.propRadius + 0.014, 0.012, 10, 24) : null;
  const navGeo = new THREE.SphereGeometry(0.009, 8, 6);

  for (let i = 0; i < 4; i += 1) {
    const [sx, sz] = MOTOR_SIGNS[i], mx = sx * d, mz = sz * d;
    const bell = setShadow(new THREE.Mesh(bellGeo, metalMat), 0.88); bell.position.set(mx, 0.022, mz);
    const stator = new THREE.Mesh(statorGeo, copperMat); stator.position.set(mx, 0.01, mz); stator.userData.thermalHeat = 0.92;
    const nut = new THREE.Mesh(nutGeo, accentMat); nut.position.set(mx, 0.046, mz);
    const nav = new THREE.Mesh(navGeo, sx < 0 ? portRedMat : stbdGreenMat);
    nav.position.set(mx * 0.92, -0.008, mz * 0.92);
    group.add(bell, stator, nut, nav);

    if (ductGeo) {
      const duct = setShadow(new THREE.Mesh(ductGeo, accentMat), 0.42);
      duct.rotation.x = Math.PI * 0.5; duct.position.set(mx, 0.032, mz);
      group.add(duct);
    }

    const hub = new THREE.Group(); hub.position.set(mx, 0.039, mz);
    const b1 = new THREE.Mesh(bladeGeo, propMat); b1.castShadow = true;
    const b2 = new THREE.Mesh(bladeGeo, propMat); b2.rotation.y = Math.PI * 0.5; b2.castShadow = true;
    hub.add(b1, b2); group.add(hub); propellers.push(hub);

    const discMat = new THREE.MeshStandardMaterial({
      map: tex.propBlur, transparent: true, opacity: 0.08, roughness: 0.35, metalness: 0.1,
      depthWrite: false, side: THREE.DoubleSide,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI * 0.5; disc.position.set(mx, 0.041, mz); disc.userData.thermalHeat = 0.25;
    group.add(disc); propDiscs.push(disc);
  }

  return { group, propellers, propDiscs, ledMaterial, gimbalPivot, archetypeId };
}

export function updateDroneVisual(visual: DroneVisual, state: Readonly<SimRenderState>, dtSec: number): void {
  visual.group.position.set(state.pos[0], state.pos[1], state.pos[2]);
  visual.group.quaternion.set(state.quat[0], state.quat[1], state.quat[2], state.quat[3]);
  visual.gimbalPivot.rotation.x = Math.max(-1.45, Math.min(0.45, state.gimbal_rad));

  for (let i = 0; i < 4 && i < visual.propellers.length; i += 1) {
    const rpm = Math.max(0, state.motor_rpm[i] ?? 0);
    const dir = i % 2 === 0 ? 1 : -1;
    visual.propellers[i].rotation.y += dir * ((rpm * Math.PI) / 30) * dtSec * 0.18;
    const blurAlpha = Math.min(0.76, Math.max(0.04, (rpm - 600) / 14000));
    const disc = visual.propDiscs[i];
    if (disc) {
      disc.rotation.z += dir * dtSec * (4 + blurAlpha * 28);
      const dm = disc.material as THREE.MeshStandardMaterial;
      dm.opacity = blurAlpha;
    }
    visual.propellers[i].visible = rpm < 9500;
  }

  const hex = FSM_LED_HEX[state.fsm_state] ?? 0x38bdf8;
  visual.ledMaterial.color.setHex(hex);
  visual.ledMaterial.emissive.setHex(hex);
}
