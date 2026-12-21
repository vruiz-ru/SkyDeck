import * as THREE from 'three';

export interface PbrMapTriplet {
  readonly map: THREE.Texture;
  readonly normalMap: THREE.Texture;
  readonly roughnessMap: THREE.Texture;
}
export interface PbrTextureSet {
  readonly asphalt: PbrMapTriplet;
  readonly helipad: PbrMapTriplet;
  readonly concrete: PbrMapTriplet;
  readonly carbon: PbrMapTriplet;
  readonly solar: PbrMapTriplet;
  readonly metal: PbrMapTriplet;
  readonly grass: PbrMapTriplet;
  readonly propBlur: THREE.Texture;
  dispose(): void;
}
export interface DronePbrTextures {
  readonly carbon: PbrMapTriplet;
  readonly metal: PbrMapTriplet;
  readonly propBlur: THREE.Texture;
  dispose(): void;
}
type PaintFn = (a: CanvasRenderingContext2D, r: CanvasRenderingContext2D, h: CanvasRenderingContext2D, s: number, rnd: () => number) => void;

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = size; c.height = size; return c;
}

function configTex(tex: THREE.Texture, rx: number, ry: number, srgb: boolean, aniso: number): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(rx, ry);
  tex.anisotropy = aniso; tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; tex.needsUpdate = true;
  return tex;
}

function fallbackTex(rgba: readonly [number, number, number, number], rx: number, ry: number, srgb: boolean): THREE.DataTexture {
  const data = new Uint8Array(1024);
  for (let i = 0; i < 1024; i += 4) { data[i] = rgba[0]; data[i + 1] = rgba[1]; data[i + 2] = rgba[2]; data[i + 3] = rgba[3]; }
  return configTex(new THREE.DataTexture(data, 16, 16), rx, ry, srgb, 1) as THREE.DataTexture;
}

function heightToNormal(hCan: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const s = hCan.width, src = hCan.getContext('2d')!.getImageData(0, 0, s, s).data;
  const nCan = makeCanvas(s)!, nCtx = nCan.getContext('2d')!, dstImg = nCtx.createImageData(s, s), dst = dstImg.data, m = s - 1;
  for (let y = 0; y < s; y += 1) {
    const ym = (y - 1) & m, yp = (y + 1) & m;
    for (let x = 0; x < s; x += 1) {
      const xm = (x - 1) & m, xp = (x + 1) & m;
      const dx = (src[(y * s + xp) * 4] - src[(y * s + xm) * 4]) * (strength / 255);
      const dy = (src[(yp * s + x) * 4] - src[(ym * s + x) * 4]) * (strength / 255);
      const inv = 1 / Math.hypot(-dx, -dy, 1), idx = (y * s + x) * 4;
      dst[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255); dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(dstImg, 0, 0); return nCan;
}

function buildTriplet(
  seed: number, rx: number, ry: number, aniso: number, strength: number,
  rgb: readonly [number, number, number], rough: number, paint: PaintFn, size = 512,
): PbrMapTriplet {
  const aCan = makeCanvas(size), rCan = makeCanvas(size), hCan = makeCanvas(size);
  const aCtx = aCan?.getContext('2d'), rCtx = rCan?.getContext('2d'), hCtx = hCan?.getContext('2d');
  if (!aCan || !rCan || !hCan || !aCtx || !rCtx || !hCtx) {
    return {
      map: fallbackTex([rgb[0], rgb[1], rgb[2], 255], rx, ry, true),
      normalMap: fallbackTex([128, 128, 255, 255], rx, ry, false),
      roughnessMap: fallbackTex([rough, rough, rough, 255], rx, ry, false),
    };
  }
  paint(aCtx, rCtx, hCtx, size, createRng(seed));
  return {
    map: configTex(new THREE.CanvasTexture(aCan), rx, ry, true, aniso),
    normalMap: configTex(new THREE.CanvasTexture(heightToNormal(hCan, strength)), rx, ry, false, aniso),
    roughnessMap: configTex(new THREE.CanvasTexture(rCan), rx, ry, false, aniso),
  };
}

function grain(ctx: CanvasRenderingContext2D, s: number, rnd: () => number, n: number, lo: number, hi: number, r = 3): void {
  for (let i = 0; i < n; i += 1) {
    const v = Math.round(lo + rnd() * (hi - lo));
    ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(rnd() * s, rnd() * s, 1 + rnd() * r, 1 + rnd() * r);
  }
}

function paintAsphalt(a: CanvasRenderingContext2D, r: CanvasRenderingContext2D, h: CanvasRenderingContext2D, s: number, rnd: () => number): void {
  a.fillStyle = '#2d3238'; a.fillRect(0, 0, s, s); r.fillStyle = '#d4d4d4'; r.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s);
  grain(a, s, rnd, 6500, 32, 68, 2.2); grain(r, s, rnd, 3000, 175, 240, 3); grain(h, s, rnd, 4500, 96, 168, 2.2);
  a.strokeStyle = 'rgba(14,16,18,0.85)'; r.strokeStyle = '#efefef'; h.strokeStyle = '#242424';
  for (let c = 0; c < 6; c += 1) {
    let x = rnd() * s, y = rnd() * s;
    for (const ctx of [a, r, h]) { ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x, y); }
    for (let k = 0; k < 10; k += 1) { x += (rnd() - 0.5) * 46; y += (rnd() - 0.5) * 46; a.lineTo(x, y); r.lineTo(x, y); h.lineTo(x, y); }
    a.stroke(); r.stroke(); h.stroke();
  }
}

function paintCarbon(a: CanvasRenderingContext2D, r: CanvasRenderingContext2D, h: CanvasRenderingContext2D, s: number): void {
  const cell = Math.max(8, s / 32);
  for (let y = 0; y < s; y += cell) {
    for (let x = 0; x < s; x += cell) {
      const alt = ((x / cell + y / cell) & 1) === 0;
      a.fillStyle = alt ? '#1c2028' : '#2f3640'; a.fillRect(x, y, cell, cell);
      a.fillStyle = alt ? '#272c35' : '#181c22'; a.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      r.fillStyle = alt ? '#565656' : '#8c8c8c'; r.fillRect(x, y, cell, cell);
      h.fillStyle = alt ? '#a8a8a8' : '#585858'; h.fillRect(x, y, cell, cell);
    }
  }
}

function paintMetal(a: CanvasRenderingContext2D, r: CanvasRenderingContext2D, h: CanvasRenderingContext2D, s: number, rnd: () => number): void {
  for (let y = 0; y < s; y += 2) {
    const v = Math.round(114 + rnd() * 34), rv = Math.round(80 + rnd() * 44), hv = Math.round(112 + rnd() * 30);
    a.fillStyle = `rgb(${v},${v + 4},${v + 9})`; a.fillRect(0, y, s, 2);
    r.fillStyle = `rgb(${rv},${rv},${rv})`; r.fillRect(0, y, s, 2);
    h.fillStyle = `rgb(${hv},${hv},${hv})`; h.fillRect(0, y, s, 2);
  }
}

function createPropBlurTexture(aniso: number): THREE.Texture {
  const s = 256, c = makeCanvas(s), ctx = c?.getContext('2d');
  if (!c || !ctx) return fallbackTex([180, 195, 215, 110], 1, 1, true);
  const half = s * 0.5, g = ctx.createRadialGradient(half, half, 12, half, half, half - 4);
  g.addColorStop(0.0, 'rgba(30,36,44,0.88)'); g.addColorStop(0.18, 'rgba(55,65,80,0.42)');
  g.addColorStop(0.68, 'rgba(90,108,128,0.28)'); g.addColorStop(0.88, 'rgba(220,232,245,0.46)'); g.addColorStop(1.0, 'rgba(220,232,245,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(half, half, half - 4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.24)'; ctx.lineWidth = 3;
  for (let i = 0; i < 6; i += 1) { ctx.beginPath(); ctx.arc(half, half, half * (0.42 + (i % 3) * 0.18), (i * Math.PI) / 3, (i * Math.PI) / 3 + 0.9); ctx.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = aniso; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}

export function createPbrTextureSet(maxAnisotropy = 8): PbrTextureSet {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));
  const asphalt = buildTriplet(101, 2, 12, aniso, 2.4, [45, 50, 56], 215, paintAsphalt);
  const helipad = buildTriplet(102, 1, 1, aniso, 2.2, [50, 55, 62], 205, (a, r, h, s, rnd) => {
    paintAsphalt(a, r, h, s, rnd);
    a.strokeStyle = '#f59e0b'; a.lineWidth = 18; a.beginPath(); a.arc(s * 0.5, s * 0.5, s * 0.41, 0, Math.PI * 2); a.stroke();
    a.strokeStyle = '#e2e8f0'; a.lineWidth = 6; a.beginPath(); a.arc(s * 0.5, s * 0.5, s * 0.35, 0, Math.PI * 2); a.stroke();
    a.fillStyle = '#f8fafc'; a.fillRect(s * 0.35, s * 0.28, s * 0.07, s * 0.44); a.fillRect(s * 0.58, s * 0.28, s * 0.07, s * 0.44);
    a.fillRect(s * 0.35, s * 0.46, s * 0.3, s * 0.08); r.fillStyle = '#9e9e9e'; r.fillRect(s * 0.35, s * 0.28, s * 0.3, s * 0.44);
  });
  const concrete = buildTriplet(103, 3, 2, aniso, 2.2, [138, 144, 150], 210, (a, r, h, s, rnd) => {
    a.fillStyle = '#8b9198'; a.fillRect(0, 0, s, s); r.fillStyle = '#cfcfcf'; r.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s);
    grain(a, s, rnd, 4800, 118, 162, 4); grain(r, s, rnd, 2200, 175, 232, 5); grain(h, s, rnd, 3400, 106, 154, 4);
    a.strokeStyle = '#5c6269'; h.strokeStyle = '#404040'; a.lineWidth = 3; h.lineWidth = 4;
    for (let i = 128; i < s; i += 128) {
      a.beginPath(); a.moveTo(0, i); a.lineTo(s, i); a.moveTo(i, 0); a.lineTo(i, s); a.stroke();
      h.beginPath(); h.moveTo(0, i); h.lineTo(s, i); h.moveTo(i, 0); h.lineTo(i, s); h.stroke();
    }
  });
  const carbon = buildTriplet(104, 4, 4, aniso, 3.0, [30, 34, 40], 96, paintCarbon);
  const solar = buildTriplet(105, 1, 1, aniso, 2.0, [18, 42, 88], 55, (a, r, h, s) => {
    a.fillStyle = '#0f2752'; a.fillRect(0, 0, s, s); r.fillStyle = '#363636'; r.fillRect(0, 0, s, s); h.fillStyle = '#888888'; h.fillRect(0, 0, s, s);
    a.strokeStyle = '#94a3b8'; h.strokeStyle = '#c8c8c8'; a.lineWidth = 4; h.lineWidth = 4;
    for (let i = 0; i <= s; i += 64) {
      a.beginPath(); a.moveTo(i, 0); a.lineTo(i, s); a.moveTo(0, i); a.lineTo(s, i); a.stroke();
      h.beginPath(); h.moveTo(i, 0); h.lineTo(i, s); h.moveTo(0, i); h.lineTo(s, i); h.stroke();
    }
    a.strokeStyle = 'rgba(203,213,225,0.38)'; a.lineWidth = 1;
    for (let i = 16; i < s; i += 16) { a.beginPath(); a.moveTo(i, 0); a.lineTo(i, s); a.stroke(); }
  });
  const metal = buildTriplet(106, 2, 2, aniso, 1.8, [120, 128, 138], 96, paintMetal);
  const grass = buildTriplet(107, 28, 28, aniso, 2.8, [74, 92, 56], 232, (a, r, h, s, rnd) => {
    a.fillStyle = '#4c5c3a'; a.fillRect(0, 0, s, s); r.fillStyle = '#e2e2e2'; r.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s);
    for (let i = 0; i < 6500; i += 1) {
      const x = rnd() * s, y = rnd() * s, g = Math.round(74 + rnd() * 46), soil = rnd() > 0.78;
      a.fillStyle = soil ? `rgb(${g + 16},${g + 4},${Math.round(g * 0.6)})` : `rgb(${Math.round(g * 0.76)},${g + 14},${Math.round(g * 0.56)})`;
      a.fillRect(x, y, 2 + rnd() * 4, 2 + rnd() * 6);
      const hv = Math.round(92 + rnd() * 76); h.fillStyle = `rgb(${hv},${hv},${hv})`; h.fillRect(x, y, 3, 3);
    }
  });
  const propBlur = createPropBlurTexture(aniso);
  const triplets = [asphalt, helipad, concrete, carbon, solar, metal, grass];
  return {
    asphalt, helipad, concrete, carbon, solar, metal, grass, propBlur,
    dispose(): void {
      for (let i = 0; i < triplets.length; i += 1) { triplets[i].map.dispose(); triplets[i].normalMap.dispose(); triplets[i].roughnessMap.dispose(); }
      propBlur.dispose();
    },
  };
}

export function createDronePbrTextures(maxAnisotropy = 4): DronePbrTextures {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));
  const carbon = buildTriplet(204, 3, 3, aniso, 2.8, [30, 34, 40], 96, paintCarbon, 256);
  const metal = buildTriplet(206, 2, 2, aniso, 1.6, [128, 134, 144], 88, paintMetal, 256);
  const propBlur = createPropBlurTexture(aniso);
  return {
    carbon, metal, propBlur,
    dispose(): void {
      for (const t of [carbon, metal]) { t.map.dispose(); t.normalMap.dispose(); t.roughnessMap.dispose(); }
      propBlur.dispose();
    },
  };
}
