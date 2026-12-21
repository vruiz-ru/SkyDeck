import * as THREE from 'three';
import { BvhSceneCollider } from './bvhCollider';
import { createPbrTextureSet, type PbrTextureSet } from './pbrTextures';

export type ExerciseId = 'free-flight' | 'inspection' | 'emergencies' | 'fpv-circuit';
export interface ArenaBox {
  readonly minX: number; readonly minY: number; readonly minZ: number;
  readonly maxX: number; readonly maxY: number; readonly maxZ: number; readonly label: string;
}
export interface GateDef {
  readonly id: number; readonly x: number; readonly y: number; readonly z: number; readonly radius: number; readonly yaw: number;
}
export interface ThermalTargetDef {
  readonly id: string; readonly label: string; readonly x: number; readonly y: number; readonly z: number; readonly tempC: number;
}
export interface ArenaData {
  readonly group: THREE.Group; readonly obstacles: readonly ArenaBox[]; readonly gates: readonly GateDef[];
  readonly thermalTargets: readonly ThermalTargetDef[]; readonly groundY: number; readonly bvhCollider: BvhSceneCollider;
}
export interface CollisionResult {
  hit: boolean; groundContact: boolean; impactG: number; penetration: number; readonly normal: Float32Array; friction: number;
}

const GATES_LAYOUT: readonly GateDef[] = [
  { id: 1, x: 0, y: 2.6, z: -14, radius: 2.2, yaw: 0 }, { id: 2, x: 10, y: 3.4, z: -28, radius: 2.2, yaw: -0.35 },
  { id: 3, x: 22, y: 4.0, z: -42, radius: 2.3, yaw: -0.8 }, { id: 4, x: 14, y: 3.0, z: -58, radius: 2.2, yaw: -2.2 },
  { id: 5, x: -6, y: 4.2, z: -60, radius: 2.3, yaw: -3.14 }, { id: 6, x: -22, y: 3.2, z: -46, radius: 2.2, yaw: 2.3 },
  { id: 7, x: -20, y: 2.8, z: -26, radius: 2.2, yaw: 1.4 }, { id: 8, x: -10, y: 2.6, z: -12, radius: 2.2, yaw: 0.7 },
];
const THERMAL_LAYOUT: readonly ThermalTargetDef[] = [
  { id: 'tx-north', label: 'Subestación Norte', x: 16, y: 1.5, z: -18, tempC: 78 },
  { id: 'cooling-stack', label: 'Torre Térmica', x: -18, y: 2.2, z: -34, tempC: 92 },
  { id: 'solar-inv', label: 'Inversor Solar', x: 4, y: 1.2, z: -44, tempC: 69 },
];
const BVH_REGISTRY = new WeakMap<readonly ArenaBox[], BvhSceneCollider>();

export function createCollisionResult(): CollisionResult {
  return { hit: false, groundContact: false, impactG: 0, penetration: 0, normal: new Float32Array([0, 1, 0]), friction: 0.85 };
}

function addBoxMesh(
  parent: THREE.Group, obstacles: ArenaBox[], w: number, h: number, d: number,
  x: number, y: number, z: number, mat: THREE.Material, label: string, heat = 0.22,
): void {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.thermalHeat = heat;
  parent.add(mesh);
  obstacles.push({ minX: x - w * 0.5, minY: y - h * 0.5, minZ: z - d * 0.5, maxX: x + w * 0.5, maxY: y + h * 0.5, maxZ: z + d * 0.5, label });
}

function buildSolarAndProps(group: THREE.Group, obstacles: ArenaBox[], pbr: PbrTextureSet, metalMat: THREE.Material): void {
  const coords: Array<[number, number]> = [];
  for (let r = 0; r < 4; r += 1) for (let c = 0; c < 5; c += 1) {
    const x = 13 + c * 4.2, z = -4 - r * 5.2;
    if (Math.hypot(x - 16, z + 18) > 4.2) coords.push([x, z]);
  }
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 4; c += 1) {
    const x = -14 - c * 4.2, z = -3 - r * 5.2;
    if (Math.hypot(x + 10, z + 12) > 4.5 && Math.hypot(x + 20, z + 26) > 4.5) coords.push([x, z]);
  }
  const panelMat = new THREE.MeshStandardMaterial({
    map: pbr.solar.map, normalMap: pbr.solar.normalMap, roughnessMap: pbr.solar.roughnessMap, roughness: 0.24, metalness: 0.42,
  });
  const panels = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 0.08, 1.9), panelMat, coords.length);
  const stands = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 1.15, 0.16), metalMat, coords.length * 2);
  panels.castShadow = true; panels.receiveShadow = true; panels.userData.thermalHeat = 0.62;
  stands.castShadow = true; stands.receiveShadow = true; stands.userData.thermalHeat = 0.26;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < coords.length; i += 1) {
    const [x, z] = coords[i];
    dummy.position.set(x, 1.15, z); dummy.rotation.set(0.42, 0, 0); dummy.updateMatrix(); panels.setMatrixAt(i, dummy.matrix);
    for (let s = 0; s < 2; s += 1) {
      dummy.position.set(x + (s === 0 ? -1.1 : 1.1), 0.56, z); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      stands.setMatrixAt(i * 2 + s, dummy.matrix);
    }
    obstacles.push({ minX: x - 1.6, minY: 0, minZ: z - 0.95, maxX: x + 1.6, maxY: 1.55, maxZ: z + 0.95, label: `solar-${i}` });
  }
  group.add(panels, stands);

  // Torres de alta tensión / comunicaciones
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 2.2, roughness: 0.25 });
  const legGeo = new THREE.BoxGeometry(0.24, 18, 0.24), crossGeo = new THREE.BoxGeometry(3.1, 0.18, 3.1);
  for (const [tx, tz] of [[36, -48], [-36, -50], [38, 10], [-36, 12]] as const) {
    const tg = new THREE.Group(); tg.position.set(tx, 0, tz);
    for (const sx of [-1.2, 1.2]) for (const sz of [-1.2, 1.2]) {
      const leg = new THREE.Mesh(legGeo, metalMat); leg.position.set(sx, 9, sz); leg.castShadow = true; tg.add(leg);
    }
    for (let y = 4; y <= 16; y += 4) { const r = new THREE.Mesh(crossGeo, metalMat); r.position.set(0, y, 0); r.castShadow = true; tg.add(r); }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), beaconMat);
    beacon.position.set(0, 18.4, 0); beacon.userData.thermalHeat = 0.72; tg.add(beacon); group.add(tg);
  }

  // Árboles perimetrales instanciados
  const treeCount = 44;
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4636, map: pbr.concrete.map, normalMap: pbr.concrete.normalMap, roughness: 0.94 });
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0x3b5932, map: pbr.grass.map, normalMap: pbr.grass.normalMap, roughnessMap: pbr.grass.roughnessMap, roughness: 0.9,
  });
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.34, 2.8, 8), trunkMat, treeCount);
  const cA = new THREE.InstancedMesh(new THREE.ConeGeometry(2.1, 5.2, 9), foliageMat, treeCount);
  const cB = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 4.0, 9), foliageMat, treeCount);
  trunks.castShadow = true; cA.castShadow = true; cB.castShadow = true; cA.receiveShadow = true; cB.receiveShadow = true;
  for (let i = 0; i < treeCount; i += 1) {
    const ang = (i / treeCount) * Math.PI * 2, rad = 46 + ((i * 19) % 34), sc = 0.8 + ((i * 7) % 7) * 0.1;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad - 20;
    dummy.scale.setScalar(sc); dummy.rotation.set(0, ang, 0);
    dummy.position.set(x, 1.4 * sc, z); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 4.6 * sc, z); dummy.updateMatrix(); cA.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 7.1 * sc, z); dummy.updateMatrix(); cB.setMatrixAt(i, dummy.matrix);
  }
  group.add(trunks, cA, cB);
}

export function createSyntheticArena(pbrInput?: PbrTextureSet): ArenaData {
  const pbr = pbrInput ?? createPbrTextureSet(8);
  const group = new THREE.Group();
  group.name = 'synthetic-test-arena';
  const obstacles: ArenaBox[] = [];

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(340, 340),
    new THREE.MeshStandardMaterial({ map: pbr.grass.map, normalMap: pbr.grass.normalMap, roughnessMap: pbr.grass.roughnessMap, roughness: 0.94, metalness: 0.02 }),
  );
  ground.rotation.x = -Math.PI * 0.5; ground.receiveShadow = true; ground.userData.thermalHeat = 0.14;
  group.add(ground);

  const runway = new THREE.Mesh(
    new THREE.BoxGeometry(11, 0.04, 78),
    new THREE.MeshStandardMaterial({ map: pbr.asphalt.map, normalMap: pbr.asphalt.normalMap, roughnessMap: pbr.asphalt.roughnessMap, roughness: 0.88, metalness: 0.04 }),
  );
  runway.position.set(0, 0.02, -21); runway.receiveShadow = true; runway.userData.thermalHeat = 0.28;
  group.add(runway);

  const helipad = new THREE.Mesh(
    new THREE.CylinderGeometry(3.5, 3.65, 0.05, 48),
    new THREE.MeshStandardMaterial({ map: pbr.helipad.map, normalMap: pbr.helipad.normalMap, roughnessMap: pbr.helipad.roughnessMap, roughness: 0.82, metalness: 0.05 }),
  );
  helipad.position.set(0, 0.032, 0); helipad.receiveShadow = true; helipad.userData.thermalHeat = 0.34;
  group.add(helipad);

  const concreteMat = new THREE.MeshStandardMaterial({ map: pbr.concrete.map, normalMap: pbr.concrete.normalMap, roughnessMap: pbr.concrete.roughnessMap, roughness: 0.86, metalness: 0.06 });
  const metalMat = new THREE.MeshStandardMaterial({ map: pbr.metal.map, normalMap: pbr.metal.normalMap, roughnessMap: pbr.metal.roughnessMap, roughness: 0.38, metalness: 0.78 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ec5e8, roughnessMap: pbr.metal.roughnessMap, normalMap: pbr.metal.normalMap, normalScale: new THREE.Vector2(0.06, 0.06),
    roughness: 0.08, metalness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.7,
  });

  // Hangar industrial con cerchas metálicas y ventanales reflectantes
  addBoxMesh(group, obstacles, 14, 5.2, 0.6, 0, 2.6, 18, concreteMat, 'hangar-back', 0.25);
  addBoxMesh(group, obstacles, 0.6, 5.2, 10, -7, 2.6, 13, concreteMat, 'hangar-left', 0.25);
  addBoxMesh(group, obstacles, 0.6, 5.2, 10, 7, 2.6, 13, concreteMat, 'hangar-right', 0.25);
  addBoxMesh(group, obstacles, 14.8, 0.5, 10.8, 0, 5.35, 13, metalMat, 'hangar-roof', 0.3);
  for (let z = 8.4; z <= 17.2; z += 2.9) {
    const truss = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.24, 0.22), metalMat);
    truss.position.set(0, 4.92, z); truss.castShadow = true; group.add(truss);
  }
  for (const sx of [-7.34, 7.34]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.8, 7.6), glassMat); w.position.set(sx, 3.2, 13); group.add(w);
  }
  const backWin = new THREE.Mesh(new THREE.BoxGeometry(10.6, 1.5, 0.1), glassMat);
  backWin.position.set(0, 3.5, 17.64); group.add(backWin);

  buildSolarAndProps(group, obstacles, pbr, metalMat);

  // Puertas FPV LED profesionales con arcos y banderas
  const ledOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.5, roughness: 0.28 });
  const ledCyan = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.5, roughness: 0.28 });
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, map: pbr.metal.map, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
  for (let i = 0; i < GATES_LAYOUT.length; i += 1) {
    const g = GATES_LAYOUT[i], h = g.y + g.radius * 0.65;
    const gg = new THREE.Group(); gg.position.set(g.x, 0, g.z); gg.rotation.y = g.yaw;
    const postGeo = new THREE.BoxGeometry(0.24, h, 0.24);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, metalMat); post.position.set(side * g.radius, h * 0.5, 0); post.castShadow = true;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.9, 0.28), ledOrange);
      strip.position.set(side * (g.radius - 0.14), h * 0.5, 0); strip.userData.thermalHeat = 0.48;
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.8), flagMat);
      flag.position.set(side * (g.radius + 0.48), h - 1.2, 0); flag.castShadow = true;
      gg.add(post, strip, flag);
      const px = g.x + side * g.radius * Math.cos(g.yaw), pz = g.z - side * g.radius * Math.sin(g.yaw);
      obstacles.push({ minX: px - 0.2, minY: 0, minZ: pz - 0.2, maxX: px + 0.2, maxY: h, maxZ: pz + 0.2, label: `gate-${g.id}` });
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(g.radius * 2 + 0.45, 0.26, 0.28), ledCyan);
    bar.position.set(0, h, 0); bar.castShadow = true; bar.userData.thermalHeat = 0.55;
    gg.add(bar); group.add(gg);
  }

  // Focos térmicos industriales
  const hotMat = new THREE.MeshStandardMaterial({ color: 0xb45309, emissive: 0x9a3412, emissiveIntensity: 0.7, map: pbr.metal.map, roughness: 0.35, metalness: 0.72 });
  for (let i = 0; i < THERMAL_LAYOUT.length; i += 1) {
    const t = THERMAL_LAYOUT[i];
    addBoxMesh(group, obstacles, 2.4, t.y * 1.4, 2.2, t.x, t.y * 0.7, t.z, concreteMat, t.id, 0.45);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.9, 16), hotMat);
    core.position.set(t.x, t.y * 1.4 + 0.45, t.z); core.castShadow = true; core.userData.thermalHeat = 0.97;
    group.add(core);
  }

  const bvhCollider = new BvhSceneCollider(obstacles, 0);
  BVH_REGISTRY.set(obstacles, bvhCollider);
  group.userData.bvhCollider = bvhCollider;
  group.userData.pbrSet = pbr;
  return { group, obstacles, gates: GATES_LAYOUT, thermalTargets: THERMAL_LAYOUT, groundY: 0, bvhCollider };
}

export function checkDroneCollision5Points(
  pos: ArrayLike<number>, quat: ArrayLike<number>, vel: ArrayLike<number>,
  armLength: number, obstacles: readonly ArenaBox[], groundY: number, out: CollisionResult,
): CollisionResult {
  const bvh = BVH_REGISTRY.get(obstacles);
  if (bvh && groundY === 0) return bvh.check5Points(pos, quat, vel, armLength, out);
  out.hit = false; out.groundContact = false; out.impactG = 0; out.penetration = 0;
  out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0; out.friction = 0.85;
  const px = pos[0], py = pos[1], pz = pos[2], qx = quat[0], qy = quat[1], qz = quat[2], qw = quat[3];
  const vx = vel[0], vy = vel[1], vz = vel[2], d = Math.max(0.06, armLength) * 0.70710678, margin = 0.05;
  for (let p = 0; p < 5; p += 1) {
    const bx = p === 0 ? 0 : (p === 1 || p === 4 ? d : -d), by = p === 0 ? -0.04 : 0.02, bz = p === 0 ? 0 : (p === 1 || p === 2 ? -d : d);
    const tx = 2 * (qy * bz - qz * by), ty = 2 * (qz * bx - qx * bz), tz = 2 * (qx * by - qy * bx);
    const wx = px + bx + qw * tx + (qy * tz - qz * ty), wy = py + by + qw * ty + (qz * tx - qx * tz), wz = pz + bz + qw * tz + (qx * ty - qy * tx);
    if (wy < groundY) {
      const pen = groundY - wy, gForce = Math.max(0, -vy) / (9.81 * 0.035);
      if (!out.hit || (out.groundContact && pen > out.penetration) || gForce > out.impactG) {
        out.hit = true; out.groundContact = true; out.penetration = Math.max(out.penetration, pen);
        out.impactG = Math.max(out.impactG, gForce); out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0;
      }
    }
    for (let i = 0; i < obstacles.length; i += 1) {
      const b = obstacles[i];
      if (wx < b.minX - margin || wx > b.maxX + margin || wy < b.minY - margin || wy > b.maxY + margin || wz < b.minZ - margin || wz > b.maxZ + margin) continue;
      const dx0 = wx - (b.minX - margin), dx1 = (b.maxX + margin) - wx, dy0 = wy - (b.minY - margin), dy1 = (b.maxY + margin) - wy;
      const dz0 = wz - (b.minZ - margin), dz1 = (b.maxZ + margin) - wz;
      let pen = dx0, nx = -1, ny = 0, nz = 0;
      if (dx1 < pen) { pen = dx1; nx = 1; ny = 0; nz = 0; } if (dy0 < pen) { pen = dy0; nx = 0; ny = -1; nz = 0; }
      if (dy1 < pen) { pen = dy1; nx = 0; ny = 1; nz = 0; } if (dz0 < pen) { pen = dz0; nx = 0; ny = 0; nz = -1; }
      if (dz1 < pen) { pen = dz1; nx = 0; ny = 0; nz = 1; }
      const gForce = Math.max(0, -(vx * nx + vy * ny + vz * nz)) / (9.81 * 0.03);
      if (!out.hit || gForce >= out.impactG || !out.groundContact) {
        out.hit = true; out.groundContact = false; out.penetration = Math.max(out.penetration, pen);
        out.impactG = Math.max(out.impactG, gForce); out.normal[0] = nx; out.normal[1] = ny; out.normal[2] = nz; out.friction = 0.5;
      }
    }
  }
  return out;
}
