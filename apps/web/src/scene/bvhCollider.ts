import * as THREE from 'three';
import { MeshBVH, type HitPointInfo } from 'three-mesh-bvh';
import type { ArenaBox, CollisionResult } from './arenaBuilder';

const BOX_FACES: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 2, 3], [4, 5, 6, 7], [3, 2, 6, 7], [4, 0, 1, 5], [1, 5, 6, 2], [4, 7, 3, 0],
];

function buildMergedBoxesGeometry(obstacles: readonly ArenaBox[]): THREE.BufferGeometry | null {
  if (obstacles.length === 0) return null;
  const pos = new Float32Array(obstacles.length * 108);
  let ptr = 0;
  for (let i = 0; i < obstacles.length; i += 1) {
    const b = obstacles[i];
    const v: readonly (readonly [number, number, number])[] = [
      [b.minX, b.minY, b.maxZ], [b.maxX, b.minY, b.maxZ], [b.maxX, b.maxY, b.maxZ], [b.minX, b.maxY, b.maxZ],
      [b.minX, b.minY, b.minZ], [b.maxX, b.minY, b.minZ], [b.maxX, b.maxY, b.minZ], [b.minX, b.maxY, b.minZ],
    ];
    for (let f = 0; f < 6; f += 1) {
      const [i0, i1, i2, i3] = BOX_FACES[f];
      const flip = f === 1 || f === 3;
      const p0 = v[i0], p1 = v[flip ? i2 : i1], p2 = v[flip ? i1 : i2];
      const q1 = v[flip ? i3 : i2], q2 = v[flip ? i2 : i3];
      pos[ptr++] = p0[0]; pos[ptr++] = p0[1]; pos[ptr++] = p0[2];
      pos[ptr++] = p1[0]; pos[ptr++] = p1[1]; pos[ptr++] = p1[2];
      pos[ptr++] = p2[0]; pos[ptr++] = p2[1]; pos[ptr++] = p2[2];
      pos[ptr++] = p0[0]; pos[ptr++] = p0[1]; pos[ptr++] = p0[2];
      pos[ptr++] = q1[0]; pos[ptr++] = q1[1]; pos[ptr++] = q1[2];
      pos[ptr++] = q2[0]; pos[ptr++] = q2[1]; pos[ptr++] = q2[2];
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeBoundingBox();
  return geo;
}

export class BvhSceneCollider {
  private readonly obstacles: readonly ArenaBox[];
  private readonly groundY: number;
  private geometry: THREE.BufferGeometry | null = null;
  private bvh: MeshBVH | null = null;
  private readonly tmpPoint = new THREE.Vector3();
  private readonly tmpHit: HitPointInfo = { point: new THREE.Vector3(), distance: 0, faceIndex: -1 };
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  private readonly tmpE1 = new THREE.Vector3();
  private readonly tmpE2 = new THREE.Vector3();
  private readonly tmpNorm = new THREE.Vector3();

  constructor(obstacles: readonly ArenaBox[], groundY: number) {
    this.obstacles = obstacles;
    this.groundY = groundY;
    const geo = buildMergedBoxesGeometry(obstacles);
    if (geo) {
      this.geometry = geo;
      try { this.bvh = new MeshBVH(geo, { maxDepth: 24, targetLeafSize: 4 }); } catch { this.bvh = null; }
    }
  }

  get hasBvh(): boolean { return this.bvh !== null; }

  private computeFaceNormal(faceIndex: number): void {
    const attr = this.geometry?.getAttribute('position');
    if (!attr || faceIndex < 0) { this.tmpNorm.set(0, 1, 0); return; }
    const idx = this.geometry?.getIndex();
    const b = faceIndex * 3;
    const i0 = idx ? idx.getX(b) : b, i1 = idx ? idx.getX(b + 1) : b + 1, i2 = idx ? idx.getX(b + 2) : b + 2;
    this.tmpA.fromBufferAttribute(attr, i0);
    this.tmpB.fromBufferAttribute(attr, i1);
    this.tmpC.fromBufferAttribute(attr, i2);
    this.tmpE1.subVectors(this.tmpB, this.tmpA);
    this.tmpE2.subVectors(this.tmpC, this.tmpA);
    this.tmpNorm.crossVectors(this.tmpE1, this.tmpE2);
    const len = this.tmpNorm.length();
    if (len > 1e-6) this.tmpNorm.multiplyScalar(1 / len); else this.tmpNorm.set(0, 1, 0);
  }

  check5Points(
    pos: ArrayLike<number>, quat: ArrayLike<number>, vel: ArrayLike<number>,
    armLength: number, out: CollisionResult,
  ): CollisionResult {
    out.hit = false; out.groundContact = false; out.impactG = 0; out.penetration = 0;
    out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0; out.friction = 0.85;
    const px = pos[0], py = pos[1], pz = pos[2], qx = quat[0], qy = quat[1], qz = quat[2], qw = quat[3];
    const vx = vel[0], vy = vel[1], vz = vel[2], d = Math.max(0.06, armLength) * 0.70710678, margin = 0.05;

    for (let p = 0; p < 5; p += 1) {
      const bx = p === 0 ? 0 : (p === 1 || p === 4 ? d : -d);
      const by = p === 0 ? -0.04 : 0.02;
      const bz = p === 0 ? 0 : (p === 1 || p === 2 ? -d : d);
      const tx = 2 * (qy * bz - qz * by), ty = 2 * (qz * bx - qx * bz), tz = 2 * (qx * by - qy * bx);
      const wx = px + bx + qw * tx + (qy * tz - qz * ty);
      const wy = py + by + qw * ty + (qz * tx - qx * tz);
      const wz = pz + bz + qw * tz + (qx * ty - qy * tx);

      if (wy < this.groundY) {
        const pen = this.groundY - wy, gForce = Math.max(0, -vy) / (9.81 * 0.035);
        if (!out.hit || (out.groundContact && pen > out.penetration) || gForce > out.impactG) {
          out.hit = true; out.groundContact = true;
          out.penetration = Math.max(out.penetration, pen); out.impactG = Math.max(out.impactG, gForce);
          out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0;
        }
      }

      if (this.bvh) {
        this.tmpPoint.set(wx, wy, wz);
        const hit = this.bvh.closestPointToPoint(this.tmpPoint, this.tmpHit, 0, margin);
        if (hit && hit.distance < margin) {
          this.computeFaceNormal(hit.faceIndex);
          const dx = wx - hit.point.x, dy = wy - hit.point.y, dz = wz - hit.point.z;
          const signed = dx * this.tmpNorm.x + dy * this.tmpNorm.y + dz * this.tmpNorm.z;
          let nx = this.tmpNorm.x, ny = this.tmpNorm.y, nz = this.tmpNorm.z;
          let pen = signed < 0 ? margin + hit.distance : margin - hit.distance;
          if (signed >= 0 && hit.distance > 1e-5) {
            const inv = 1 / hit.distance; nx = dx * inv; ny = dy * inv; nz = dz * inv;
          }
          const gForce = Math.max(0, -(vx * nx + vy * ny + vz * nz)) / (9.81 * 0.03);
          if (!out.hit || gForce >= out.impactG || !out.groundContact) {
            out.hit = true; out.groundContact = false; out.friction = 0.5;
            out.penetration = Math.max(out.penetration, pen); out.impactG = Math.max(out.impactG, gForce);
            out.normal[0] = nx; out.normal[1] = ny; out.normal[2] = nz;
          }
          continue;
        }
      }

      for (let i = 0; i < this.obstacles.length; i += 1) {
        const b = this.obstacles[i];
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
          out.hit = true; out.groundContact = false; out.friction = 0.5;
          out.penetration = Math.max(out.penetration, pen); out.impactG = Math.max(out.impactG, gForce);
          out.normal[0] = nx; out.normal[1] = ny; out.normal[2] = nz;
        }
      }
    }
    return out;
  }

  dispose(): void {
    this.geometry?.dispose();
    this.geometry = null;
    this.bvh = null;
  }
}
