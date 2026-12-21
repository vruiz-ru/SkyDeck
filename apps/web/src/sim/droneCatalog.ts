import microC0Raw from '../../../../assets/drones/micro-c0.json';
import cinewhoopC1Raw from '../../../../assets/drones/cinewhoop-c1.json';
import fpv5InchRaw from '../../../../assets/drones/fpv-5inch.json';
import industrialC2Raw from '../../../../assets/drones/industrial-c2.json';

export type DroneArchetypeId = 'micro-c0' | 'cinewhoop-c1' | 'fpv-5inch' | 'industrial-c2';

export interface DroneAudioProfile {
  readonly audio_base_hz: number;
  readonly ducted_resonance: number;
}

export interface SimDroneSpec {
  mass_kg: number;
  inertia_diag: [number, number, number];
  arm_length_m: number;
  max_thrust_n: number;
  motor_tau_s: number;
  drag_quad: number;
  wind_area_m2: number;
  rc_rate: [number, number, number];
  super_rate: [number, number, number];
  expo: [number, number, number];
  gimbal_limits_deg: [number, number];
  battery_r_int_ohm: number;
  battery_mah: number;
  battery_cells: number;
  allowed_modes_mask: number;
  geofence_radius_m: number;
  geofence_max_alt_m: number;
  failsafe_ms: number;
}

export interface DroneArchetype {
  readonly id: DroneArchetypeId;
  readonly name: string;
  readonly category: string;
  readonly hud_style: 'dji_fly' | 'fpv_osd';
  readonly mass_kg: number;
  readonly inertia_diag: [number, number, number];
  readonly arm_length_m: number;
  readonly max_thrust_n: number;
  readonly motor_tau_s: number;
  readonly drag_quad: number;
  readonly wind_area_m2: number;
  readonly battery: { readonly cells: number; readonly mah: number; readonly r_int_ohm: number };
  readonly gimbal_limits_deg: [number, number];
  readonly camera: { readonly fov_deg: number; readonly features: readonly string[] };
  readonly allowed_modes: readonly string[];
  readonly audio: DroneAudioProfile;
}

const MODE_BITS: Record<string, number> = {
  DJI_CINE: 1 << 0, DJI_NORMAL: 1 << 1, DJI_SPORT: 1 << 2,
  FPV_ANGLE: 1 << 3, FPV_ACRO: 1 << 4, ATTI: 1 << 5,
};

type RawDroneJson = typeof industrialC2Raw;

function parseArchetype(raw: RawDroneJson): DroneArchetype {
  if (raw.mass_kg <= 0 || raw.inertia_diag.length !== 3 || raw.gimbal_limits_deg.length !== 2) {
    throw new Error(`Invalid drone archetype JSON: ${raw.id}`);
  }
  return {
    id: raw.id as DroneArchetypeId,
    name: raw.name,
    category: raw.category,
    hud_style: raw.hud_style === 'fpv_osd' ? 'fpv_osd' : 'dji_fly',
    mass_kg: raw.mass_kg,
    inertia_diag: [raw.inertia_diag[0], raw.inertia_diag[1], raw.inertia_diag[2]],
    arm_length_m: raw.arm_length_m,
    max_thrust_n: raw.max_thrust_n,
    motor_tau_s: raw.motor_tau_s,
    drag_quad: raw.drag_quad,
    wind_area_m2: raw.wind_area_m2,
    battery: { ...raw.battery },
    gimbal_limits_deg: [raw.gimbal_limits_deg[0], raw.gimbal_limits_deg[1]],
    camera: { fov_deg: raw.camera.fov_deg, features: [...raw.camera.features] },
    allowed_modes: [...raw.allowed_modes],
    audio: { audio_base_hz: raw.audio.base_freq_hz, ducted_resonance: raw.audio.duct_resonance },
  };
}

export const DRONE_CATALOG: readonly DroneArchetype[] = [
  parseArchetype(microC0Raw),
  parseArchetype(cinewhoopC1Raw),
  parseArchetype(fpv5InchRaw),
  parseArchetype(industrialC2Raw),
];

export function getDroneArchetype(id: DroneArchetypeId): DroneArchetype {
  const found = DRONE_CATALOG.find((d) => d.id === id);
  if (!found) throw new Error(`Unknown drone archetype: ${id}`);
  return found;
}

export function droneArchetypeToSimSpec(a: DroneArchetype): SimDroneSpec {
  const allowed_modes_mask = a.allowed_modes.reduce((m, mode) => m | (MODE_BITS[mode] ?? 0), 0);
  return {
    mass_kg: a.mass_kg, inertia_diag: [...a.inertia_diag], arm_length_m: a.arm_length_m,
    max_thrust_n: a.max_thrust_n, motor_tau_s: a.motor_tau_s, drag_quad: a.drag_quad,
    wind_area_m2: a.wind_area_m2, rc_rate: [1, 1, 1], super_rate: [0.7, 0.7, 0.7],
    expo: [0.1, 0.1, 0.1], gimbal_limits_deg: [...a.gimbal_limits_deg],
    battery_r_int_ohm: a.battery.r_int_ohm, battery_mah: a.battery.mah,
    battery_cells: a.battery.cells, allowed_modes_mask,
    geofence_radius_m: 120.0, geofence_max_alt_m: 50.0, failsafe_ms: 1500,
  };
}
