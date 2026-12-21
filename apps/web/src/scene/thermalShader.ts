import * as THREE from 'three';

export type ThermalPalette = 'off' | 'white-hot' | 'ironbow';

const THERMAL_VERT = `
varying vec3 vNormal;
varying vec3 vViewDir;
varying float vHeight;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vHeight = wp.y;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const THERMAL_FRAG = `
uniform float uHeat;
uniform float uPalette;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vViewDir;
varying float vHeight;
vec3 ironbow(float t) {
  vec3 c0 = vec3(0.03, 0.02, 0.16), c1 = vec3(0.36, 0.05, 0.45);
  vec3 c2 = vec3(0.82, 0.18, 0.18), c3 = vec3(0.98, 0.62, 0.08), c4 = vec3(1.0, 0.98, 0.88);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) * 4.0);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) * 4.0);
  return mix(c3, c4, (t - 0.75) * 4.0);
}
void main() {
  float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0);
  float h = clamp(uHeat * (0.72 + 0.28 * ndv) + sin(vHeight * 2.5 + uTime * 2.0) * 0.02, 0.02, 1.0);
  gl_FragColor = vec4(uPalette < 0.5 ? vec3(h * 0.94, h * 0.97, h) : ironbow(h), 1.0);
}`;

export function createThermalMaterial(heatLevel: number, palette: ThermalPalette): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: THERMAL_VERT,
    fragmentShader: THERMAL_FRAG,
    uniforms: {
      uHeat: { value: Math.max(0.05, Math.min(1, heatLevel)) },
      uPalette: { value: palette === 'ironbow' ? 1.0 : 0.0 },
      uTime: { value: 0.0 },
    },
  });
}

export function applyThermalMode(
  root: THREE.Object3D,
  palette: ThermalPalette,
  timeSec: number,
  outMaterials?: THREE.ShaderMaterial[],
): void {
  const paletteVal = palette === 'ironbow' ? 1.0 : 0.0;
  if (outMaterials) outMaterials.length = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (palette === 'off') {
      if (obj.userData.origMaterial) obj.material = obj.userData.origMaterial as THREE.Material;
      return;
    }
    if (!obj.userData.origMaterial) obj.userData.origMaterial = obj.material;
    let thermal = obj.userData.thermalMaterial as THREE.ShaderMaterial | undefined;
    if (!thermal) {
      const heat = typeof obj.userData.thermalHeat === 'number' ? obj.userData.thermalHeat : 0.2;
      thermal = createThermalMaterial(heat, palette);
      obj.userData.thermalMaterial = thermal;
    }
    thermal.uniforms.uPalette.value = paletteVal;
    thermal.uniforms.uTime.value = timeSec;
    obj.material = thermal;
    if (outMaterials) outMaterials.push(thermal);
  });
}

export function tickThermalUniforms(materials: readonly THREE.ShaderMaterial[], timeSec: number): void {
  for (let i = 0; i < materials.length; i += 1) {
    materials[i].uniforms.uTime.value = timeSec;
  }
}
