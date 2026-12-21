import * as THREE from 'three';

export type ExerciseId = 'free-flight' | 'inspection' | 'emergencies' | 'fpv-circuit';

export interface ArenaBox {
  readonly minX: number; readonly minY: number; readonly minZ: number;
  readonly maxX: number; readonly maxY: number; readonly maxZ: number;
  readonly label: string;
}

export interface GateDef {
  readonly id: number; readonly x: number; readonly y: number;
  readonly z: number; readonly radius: number; readonly yaw: number;
}

export interface ThermalTargetDef {
  readonly id: string; readonly label: string;
  readonly x: number; readonly y: number; readonly z: number; readonly tempC: number;
}

export interface ArenaData {
  readonly group: THREE.Group;
  readonly obstacles: readonly ArenaBox[];
  readonly gates: readonly GateDef[];
  readonly thermalTargets: readonly ThermalTargetDef[];
  readonly groundY: number;
}

export interface CollisionResult {
  hit: boolean; groundContact: boolean; impactG: number;
  penetration: number; readonly normal: Float32Array; friction: number;
}

const GATES_LAYOUT: readonly GateDef[] = [
  { id: 1, x: 0, y: 2.6, z: -14, radius: 2.2, yaw: 0 },
  { id: 2, x: 10, y: 3.4, z: -28, radius: 2.2, yaw: -0.35 },
  { id: 3, x: 22, y: 4.0, z: -42, radius: 2.3, yaw: -0.8 },
  { id: 4, x: 14, y: 3.0, z: -58, radius: 2.2, yaw: -2.2 },
  { id: 5, x: -6, y: 4.2, z: -60, radius: 2.3, yaw: -3.14 },
  { id: 6, x: -22, y: 3.2, z: -46, radius: 2.2, yaw: 2.3 },
  { id: 7, x: -20, y: 2.8, z: -26, radius: 2.2, yaw: 1.4 },
  { id: 8, x: -10, y: 2.6, z: -12, radius: 2.2, yaw: 0.7 },
];

const THERMAL_LAYOUT: readonly ThermalTargetDef[] = [
  { id: 'tx-north', label: 'Subestación Norte', x: 16, y: 1.5, z: -18, tempC: 78 },
  { id: 'cooling-stack', label: 'Torre Térmica', x: -18, y: 2.2, z: -34, tempC: 92 },
  { id: 'solar-inv', label: 'Inversor Solar', x: 4, y: 1.2, z: -44, tempC: 69 },
];

export function createCollisionResult(): CollisionResult {
  return { hit: false, groundContact: false, impactG: 0, penetration: 0, normal: new Float32Array([0, 1, 0]), friction: 0.85 };
}

function addBoxMesh(
  parent: THREE.Group, obstacles: ArenaBox[], w: number, h: number, d: number,
  x: number, y: number, z: number, mat: THREE.Material, label: string, heat = 0.22,
): void {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.userData.thermalHeat = heat;
  parent.add(mesh);
  obstacles.push({
    minX: x - w * 0.5, minY: y - h * 0.5, minZ: z - d * 0.5,
    maxX: x + w * 0.5, maxY: y + h * 0.5, maxZ: z + d * 0.5, label,
  });
}

export function createSyntheticArena(): ArenaData {
  const group = new THREE.Group();
  group.name = 'synthetic-test-arena';
  const obstacles: ArenaBox[] = [];

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(280, 280),
    new THREE.MeshStandardMaterial({ color: 0x16202e, roughness: 0.92, metalness: 0.05 }),
  );
  ground.rotation.x = -Math.PI * 0.5;
  ground.userData.thermalHeat = 0.14;
  group.add(ground);

  const grid = new THREE.GridHelper(220, 44, 0x38bdf8, 0x1e293b);
  grid.position.y = 0.01;
  group.add(grid);

  const runway = new THREE.Mesh(
    new THREE.BoxGeometry(10, 0.02, 72),
    new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.85 }),
  );
  runway.position.set(0, 0.01, -24);
  runway.userData.thermalHeat = 0.28;
  group.add(runway);

  const padRing = new THREE.Mesh(
    new THREE.RingGeometry(1.1, 1.35, 32),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0c4a6e, roughness: 0.4 }),
  );
  padRing.rotation.x = -Math.PI * 0.5;
  padRing.position.set(0, 0.025, 0);
  padRing.userData.thermalHeat = 0.34;
  group.add(padRing);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x263244, roughness: 0.6, metalness: 0.35 });
  addBoxMesh(group, obstacles, 14, 5.2, 0.6, 0, 2.6, 18, wallMat, 'hangar-back', 0.25);
  addBoxMesh(group, obstacles, 0.6, 5.2, 10, -7, 2.6, 13, wallMat, 'hangar-left', 0.25);
  addBoxMesh(group, obstacles, 0.6, 5.2, 10, 7, 2.6, 13, wallMat, 'hangar-right', 0.25);
  addBoxMesh(group, obstacles, 14.6, 0.5, 10.6, 0, 5.35, 13, wallMat, 'hangar-roof', 0.3);

  const gateMat = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0x9a3412, roughness: 0.35 });
  const barMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0369a1, roughness: 0.3 });
  for (let i = 0; i < GATES_LAYOUT.length; i += 1) {
    const g = GATES_LAYOUT[i];
    const h = g.y + g.radius * 0.65;
    const gg = new THREE.Group();
    gg.position.set(g.x, 0, g.z);
    gg.rotation.y = g.yaw;
    const postGeo = new THREE.BoxGeometry(0.28, h, 0.28);
    const lp = new THREE.Mesh(postGeo, gateMat); lp.position.set(-g.radius, h * 0.5, 0); lp.userData.thermalHeat = 0.45;
    const rp = new THREE.Mesh(postGeo, gateMat); rp.position.set(g.radius, h * 0.5, 0); rp.userData.thermalHeat = 0.45;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(g.radius * 2 + 0.4, 0.26, 0.28), barMat);
    bar.position.set(0, h, 0); bar.userData.thermalHeat = 0.52;
    gg.add(lp, rp, bar);
    group.add(gg);

    const cosY = Math.cos(g.yaw), sinY = Math.sin(g.yaw);
    for (const side of [-1, 1]) {
      const px = g.x + side * g.radius * cosY, pz = g.z - side * g.radius * sinY;
      obstacles.push({ minX: px - 0.2, minY: 0, minZ: pz - 0.2, maxX: px + 0.2, maxY: h, maxZ: pz + 0.2, label: `gate-${g.id}` });
    }
  }

  const hotMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, roughness: 0.3 });
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.3 });
  for (let i = 0; i < THERMAL_LAYOUT.length; i += 1) {
    const t = THERMAL_LAYOUT[i];
    addBoxMesh(group, obstacles, 2.2, t.y * 1.4, 2.2, t.x, t.y * 0.7, t.z, baseMat, t.id, 0.42);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), hotMat);
    core.position.set(t.x, t.y * 1.4 + 0.5, t.z);
    core.userData.thermalHeat = 0.97;
    group.add(core);
  }

  return { group, obstacles, gates: GATES_LAYOUT, thermalTargets: THERMAL_LAYOUT, groundY: 0 };
}

export function checkDroneCollision5Points(
  pos: ArrayLike<number>, quat: ArrayLike<number>, vel: ArrayLike<number>,
  armLength: number, obstacles: readonly ArenaBox[], groundY: number, out: CollisionResult,
): CollisionResult {
  out.hit = false; out.groundContact = false; out.impactG = 0; out.penetration = 0;
  out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0; out.friction = 0.85;

  const px = pos[0], py = pos[1], pz = pos[2];
  const qx = quat[0], qy = quat[1], qz = quat[2], qw = quat[3];
  const vx = vel[0], vy = vel[1], vz = vel[2];
  const d = Math.max(0.06, armLength) * 0.70710678, margin = 0.05;

  for (let p = 0; p < 5; p += 1) {
    const bx = p === 0 ? 0 : (p === 1 || p === 4 ? d : -d);
    const by = p === 0 ? -0.04 : 0.02;
    const bz = p === 0 ? 0 : (p === 1 || p === 2 ? -d : d);
    const tx = 2 * (qy * bz - qz * by), ty = 2 * (qz * bx - qx * bz), tz = 2 * (qx * by - qy * bx);
    const wx = px + bx + qw * tx + (qy * tz - qz * ty);
    const wy = py + by + qw * ty + (qz * tx - qx * tz);
    const wz = pz + bz + qw * tz + (qx * ty - qy * tx);

    if (wy < groundY) {
      const pen = groundY - wy;
      const gForce = Math.max(0, -vy) / (9.81 * 0.035);
      if (!out.hit || (out.groundContact && pen > out.penetration) || gForce > out.impactG) {
        out.hit = true; out.groundContact = true;
        out.penetration = Math.max(out.penetration, pen);
        out.impactG = Math.max(out.impactG, gForce);
        out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0;
      }
    }

    for (let i = 0; i < obstacles.length; i += 1) {
      const b = obstacles[i];
      if (wx < b.minX - margin || wx > b.maxX + margin || wy < b.minY - margin ||
          wy > b.maxY + margin || wz < b.minZ - margin || wz > b.maxZ + margin) continue;

      const dx0 = wx - (b.minX - margin), dx1 = (b.maxX + margin) - wx;
      const dy0 = wy - (b.minY - margin), dy1 = (b.maxY + margin) - wy;
      const dz0 = wz - (b.minZ - margin), dz1 = (b.maxZ + margin) - wz;
      let pen = dx0, nx = -1, ny = 0, nz = 0;
      if (dx1 < pen) { pen = dx1; nx = 1; ny = 0; nz = 0; }
      if (dy0 < pen) { pen = dy0; nx = 0; ny = -1; nz = 0; }
      if (dy1 < pen) { pen = dy1; nx = 0; ny = 1; nz = 0; }
      if (dz0 < pen) { pen = dz0; nx = 0; ny = 0; nz = -1; }
      if (dz1 < pen) { pen = dz1; nx = 0; ny = 0; nz = 1; }

      const gForce = Math.max(0, -(vx * nx + vy * ny + vz * nz)) / (9.81 * 0.03);
      if (!out.hit || gForce >= out.impactG || !out.groundContact) {
        out.hit = true; out.groundContact = false;
        out.penetration = Math.max(out.penetration, pen);
        out.impactG = Math.max(out.impactG, gForce);
        out.normal[0] = nx; out.normal[1] = ny; out.normal[2] = nz; out.friction = 0.5;
      }
    }
  }
  return out;
}
