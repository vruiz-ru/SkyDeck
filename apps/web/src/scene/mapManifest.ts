export type Vec3 = readonly [number, number, number];

export interface HdriPresets {
  readonly calm: string;
  readonly windy: string;
  readonly sunset: string;
}

export interface SpawnConfig {
  readonly pos: Vec3;
  readonly yaw_deg: number;
}

export interface GeofenceConfig {
  readonly radius_m: number;
  readonly max_alt_m: number;
}

export interface FpvGate {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly yaw: number;
}

export interface InspectionTarget {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tempC: number;
}

export interface MapManifest {
  readonly id: string;
  readonly version: number;
  readonly visual_glb: string | null;
  readonly collision_glb: string | null;
  readonly hdri_presets: HdriPresets;
  readonly spawn: SpawnConfig;
  readonly default_geofence: GeofenceConfig;
  readonly fpv_gates: readonly FpvGate[];
  readonly inspection_targets: readonly InspectionTarget[];
}

export const SYNTHETIC_MAP_ID = 'synthetic-test-arena';
export const AVAILABLE_MAPS = [
  { id: SYNTHETIC_MAP_ID, manifestUrl: `/assets/maps/${SYNTHETIC_MAP_ID}/manifest.json` },
] as const;

export function listAvailableMaps(): typeof AVAILABLE_MAPS {
  return AVAILABLE_MAPS;
}

export const SYNTHETIC_MANIFEST: MapManifest = {
  id: SYNTHETIC_MAP_ID,
  version: 1,
  visual_glb: null,
  collision_glb: null,
  hdri_presets: { calm: 'calm', windy: 'windy', sunset: 'sunset' },
  spawn: { pos: [0, 0.4, 0], yaw_deg: 0 },
  default_geofence: { radius_m: 120, max_alt_m: 60 },
  fpv_gates: [],
  inspection_targets: [],
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function reqNum(v: unknown, label: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Invalid ${label}`);
  return v;
}

function reqPositive(v: unknown, label: string): number {
  const n = reqNum(v, label);
  if (n <= 0) throw new Error(`${label} must be > 0`);
  return n;
}

function reqStr(v: unknown, label: string): string {
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`Invalid ${label}`);
  return v.trim();
}

function localPath(v: unknown, label: string): string | null {
  if (v === null || v === undefined) return null;
  const p = reqStr(v, label);
  if (p.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(p)) throw new Error(`External URL not allowed in ${label}`);
  return p;
}

function reqLocalPath(v: unknown, label: string): string {
  const p = localPath(v, label);
  if (p === null) throw new Error(`Missing ${label}`);
  return p;
}

function reqVec3(v: unknown, label: string): Vec3 {
  if (!Array.isArray(v) || v.length !== 3) throw new Error(`Invalid ${label}`);
  return [reqNum(v[0], `${label}[0]`), reqNum(v[1], `${label}[1]`), reqNum(v[2], `${label}[2]`)];
}

function parseGate(v: unknown, i: number): FpvGate {
  if (!isObj(v)) throw new Error(`Invalid fpv_gates[${i}]`);
  return {
    id: reqPositive(v.id, `fpv_gates[${i}].id`),
    x: reqNum(v.x, `fpv_gates[${i}].x`), y: reqNum(v.y, `fpv_gates[${i}].y`), z: reqNum(v.z, `fpv_gates[${i}].z`),
    radius: reqPositive(v.radius, `fpv_gates[${i}].radius`), yaw: reqNum(v.yaw, `fpv_gates[${i}].yaw`),
  };
}

function parseTarget(v: unknown, i: number): InspectionTarget {
  if (!isObj(v)) throw new Error(`Invalid inspection_targets[${i}]`);
  return {
    id: reqStr(v.id, `inspection_targets[${i}].id`), label: reqStr(v.label, `inspection_targets[${i}].label`),
    x: reqNum(v.x, `inspection_targets[${i}].x`), y: reqNum(v.y, `inspection_targets[${i}].y`),
    z: reqNum(v.z, `inspection_targets[${i}].z`), tempC: reqNum(v.tempC, `inspection_targets[${i}].tempC`),
  };
}

export function parseMapManifest(raw: unknown): MapManifest {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch { throw new Error('Invalid manifest JSON'); }
  }
  if (!isObj(data)) throw new Error('Manifest must be an object');
  const hd = data.hdri_presets, sp = data.spawn, gf = data.default_geofence;
  if (!isObj(hd) || !isObj(sp) || !isObj(gf)) throw new Error('Missing manifest sections');
  if (!Array.isArray(data.fpv_gates) || !Array.isArray(data.inspection_targets)) throw new Error('Missing manifest arrays');
  return {
    id: reqStr(data.id, 'id'),
    version: reqPositive(data.version, 'version'),
    visual_glb: localPath(data.visual_glb, 'visual_glb'),
    collision_glb: localPath(data.collision_glb, 'collision_glb'),
    hdri_presets: {
      calm: reqLocalPath(hd.calm, 'hdri_presets.calm'),
      windy: reqLocalPath(hd.windy, 'hdri_presets.windy'),
      sunset: reqLocalPath(hd.sunset, 'hdri_presets.sunset'),
    },
    spawn: { pos: reqVec3(sp.pos, 'spawn.pos'), yaw_deg: reqNum(sp.yaw_deg, 'spawn.yaw_deg') },
    default_geofence: {
      radius_m: reqPositive(gf.radius_m, 'default_geofence.radius_m'),
      max_alt_m: reqPositive(gf.max_alt_m, 'default_geofence.max_alt_m'),
    },
    fpv_gates: data.fpv_gates.map(parseGate),
    inspection_targets: data.inspection_targets.map(parseTarget),
  };
}
