import * as THREE from 'three';
import { MeshBVH, type HitPointInfo } from 'three-mesh-bvh';
import { createSyntheticArena, type CollisionResult } from './arenaBuilder';
import { parseMapManifest, SYNTHETIC_MANIFEST, SYNTHETIC_MAP_ID, type MapManifest } from './mapManifest';

export interface GlbLoaderLike { loadAsync(url: string): Promise<THREE.Object3D | { scene: THREE.Object3D }>; }
export interface LoadMapOptions {
  readonly loader?: GlbLoaderLike; readonly collisionLoader?: GlbLoaderLike; readonly dracoDecoderPath?: string;
}
export interface MapCollider {
  readonly hasBvh: boolean;
  check5Points(pos: ArrayLike<number>, quat: ArrayLike<number>, vel: ArrayLike<number>,
    armLength: number, out: CollisionResult): CollisionResult;
  dispose(): void;
}
export interface LoadedMap {
  readonly root: THREE.Object3D; readonly collider: MapCollider; readonly manifest: MapManifest;
  readonly fallbackUsed: boolean; dispose(): void;
}

const MAX_GLB_BYTES = 15 * 1024 * 1024;
const DEFAULT_DRACO_PATH = '/assets/draco/';
const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap'] as const;

function buildBvhGeometry(root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const coords: number[] = [];
  const v = new THREE.Vector3();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj.userData.dynamic === true || obj.userData.isDynamic === true) return;
    const attr = obj.geometry.getAttribute('position');
    if (!attr) return;
    const idx = obj.geometry.getIndex(), count = idx ? idx.count : attr.count;
    for (let i = 0; i < count; i += 1) {
      v.fromBufferAttribute(attr, idx ? idx.getX(i) : i).applyMatrix4(obj.matrixWorld);
      coords.push(v.x, v.y, v.z);
    }
  });
  if (coords.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  geo.computeBoundingBox();
  return geo;
}

export class BvhArenaCollider implements MapCollider {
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

  constructor(root: THREE.Object3D) {
    try {
      this.geometry = buildBvhGeometry(root);
      if (this.geometry) this.bvh = new MeshBVH(this.geometry, { maxDepth: 24, targetLeafSize: 4 });
    } catch {
      this.geometry?.dispose();
      this.geometry = null;
      this.bvh = null;
    }
  }

  get hasBvh(): boolean { return this.bvh !== null; }

  check5Points(
    pos: ArrayLike<number>, quat: ArrayLike<number>, vel: ArrayLike<number>,
    armLength: number, out: CollisionResult,
  ): CollisionResult {
    out.hit = false; out.groundContact = false; out.impactG = 0; out.penetration = 0;
    out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0; out.friction = 0.85;
    if (!this.bvh || !this.geometry) return out;
    const attr = this.geometry.getAttribute('position');
    const px = pos[0], py = pos[1], pz = pos[2], qx = quat[0], qy = quat[1], qz = quat[2], qw = quat[3];
    const vx = vel[0], vy = vel[1], vz = vel[2], d = Math.max(0.06, armLength) * 0.70710678, margin = 0.05;
    for (let p = 0; p < 5; p += 1) {
      const bx = p === 0 ? 0 : (p === 1 || p === 4 ? d : -d), by = p === 0 ? -0.04 : 0.02;
      const bz = p === 0 ? 0 : (p === 1 || p === 2 ? -d : d);
      const tx = 2 * (qy * bz - qz * by), ty = 2 * (qz * bx - qx * bz), tz = 2 * (qx * by - qy * bx);
      const wx = px + bx + qw * tx + (qy * tz - qz * ty), wy = py + by + qw * ty + (qz * tx - qx * tz);
      const wz = pz + bz + qw * tz + (qx * ty - qy * tx);
      this.tmpPoint.set(wx, wy, wz);
      const hit = this.bvh.closestPointToPoint(this.tmpPoint, this.tmpHit, 0, margin);
      if (!hit || hit.distance >= margin) continue;
      let nx = 0, ny = 1, nz = 0;
      if (hit.faceIndex >= 0 && attr) {
        const b = hit.faceIndex * 3;
        this.tmpA.fromBufferAttribute(attr, b); this.tmpB.fromBufferAttribute(attr, b + 1); this.tmpC.fromBufferAttribute(attr, b + 2);
        this.tmpE1.subVectors(this.tmpB, this.tmpA); this.tmpE2.subVectors(this.tmpC, this.tmpA);
        this.tmpNorm.crossVectors(this.tmpE1, this.tmpE2);
        const len = this.tmpNorm.length();
        if (len > 1e-6) { nx = this.tmpNorm.x / len; ny = this.tmpNorm.y / len; nz = this.tmpNorm.z / len; }
      }
      const dx = wx - hit.point.x, dy = wy - hit.point.y, dz = wz - hit.point.z;
      if (dx * nx + dy * ny + dz * nz >= 0 && hit.distance > 1e-5) {
        const inv = 1 / hit.distance; nx = dx * inv; ny = dy * inv; nz = dz * inv;
      }
      const gForce = Math.max(0, -(vx * nx + vy * ny + vz * nz)) / (9.81 * 0.03);
      if (!out.hit || gForce >= out.impactG) {
        out.hit = true; out.groundContact = ny > 0.7; out.impactG = gForce; out.friction = 0.5;
        out.penetration = Math.max(out.penetration, margin - hit.distance);
        out.normal[0] = nx; out.normal[1] = ny; out.normal[2] = nz;
      }
    }
    return out;
  }

  dispose(): void { this.geometry?.dispose(); this.geometry = null; this.bvh = null; }
}

export function disposeLoadedMap(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  const collectMat = (m: unknown): void => {
    if (!m) return;
    if (Array.isArray(m)) { for (let i = 0; i < m.length; i += 1) collectMat(m[i]); return; }
    if (!(m instanceof THREE.Material)) return;
    materials.add(m);
    const rec = m as unknown as Record<string, unknown>;
    for (let i = 0; i < TEX_KEYS.length; i += 1) {
      const tex = rec[TEX_KEYS[i]];
      if (tex instanceof THREE.Texture) textures.add(tex);
    }
  };
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
      if (o.geometry) geometries.add(o.geometry);
      collectMat(o.material);
    }
    collectMat(o.userData.origMaterial);
    collectMat(o.userData.thermalMaterial);
    const pbr = o.userData.pbrSet as { dispose?: () => void } | undefined;
    if (pbr && typeof pbr.dispose === 'function') { pbr.dispose(); delete o.userData.pbrSet; }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
  root.clear();
}

async function defaultLoadGlb(url: string, decoderPath: string): Promise<THREE.Object3D> {
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/loaders/DRACOLoader.js'),
  ]);
  const draco = new DRACOLoader();
  draco.setDecoderPath(decoderPath);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`GLB request failed: ${res.status}`);
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_GLB_BYTES) throw new Error('GLB exceeds 15 MB');
    const data = await res.arrayBuffer();
    if (data.byteLength > MAX_GLB_BYTES) throw new Error('GLB exceeds 15 MB');
    const gltf = await loader.parseAsync(data, url.slice(0, url.lastIndexOf('/') + 1));
    return gltf.scene;
  } finally {
    draco.dispose();
  }
}

async function loadObject(url: string, opts: LoadMapOptions, collision: boolean): Promise<THREE.Object3D> {
  const injected = collision ? opts.collisionLoader ?? opts.loader : opts.loader;
  if (injected) {
    const out = await injected.loadAsync(url);
    return out instanceof THREE.Object3D ? out : out.scene;
  }
  if (typeof fetch !== 'function') throw new Error('fetch unavailable');
  return defaultLoadGlb(url, opts.dracoDecoderPath ?? DEFAULT_DRACO_PATH);
}

function enableShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) { obj.castShadow = true; obj.receiveShadow = true; }
  });
}

export async function loadMapFromManifest(raw: unknown, opts: LoadMapOptions = {}): Promise<LoadedMap> {
  let manifest: MapManifest = SYNTHETIC_MANIFEST;
  try { manifest = parseMapManifest(raw); } catch { manifest = SYNTHETIC_MANIFEST; }
  const fallback = (): LoadedMap => {
    const arena = createSyntheticArena(), collider = arena.bvhCollider;
    const fallbackManifest = manifest.id === SYNTHETIC_MAP_ID ? manifest : SYNTHETIC_MANIFEST;
    let disposed = false;
    return {
      root: arena.group, collider, manifest: fallbackManifest, fallbackUsed: true,
      dispose() {
        if (disposed) return;
        disposed = true;
        collider.dispose();
        disposeLoadedMap(arena.group);
      },
    };
  };
  if (!manifest.visual_glb) return fallback();
  let visual: THREE.Object3D | null = null, collisionRoot: THREE.Object3D | null = null;
  try {
    const loadedVisual = await loadObject(manifest.visual_glb, opts, false);
    visual = loadedVisual;
    if (manifest.collision_glb) collisionRoot = await loadObject(manifest.collision_glb, opts, true);
    enableShadows(loadedVisual);
    const collider = new BvhArenaCollider(collisionRoot ?? loadedVisual);
    if (!collider.hasBvh) throw new Error('No static geometry for BVH');
    if (collisionRoot && collisionRoot !== loadedVisual) { disposeLoadedMap(collisionRoot); collisionRoot = null; }
    let disposed = false;
    return {
      root: loadedVisual, collider, manifest, fallbackUsed: false,
      dispose() {
        if (disposed) return;
        disposed = true;
        collider.dispose();
        disposeLoadedMap(loadedVisual);
      },
    };
  } catch {
    if (visual) disposeLoadedMap(visual);
    if (collisionRoot && collisionRoot !== visual) disposeLoadedMap(collisionRoot);
    return fallback();
  }
}
