export const enum SkydeckCmd {
  ARM = 1,
  DISARM = 2,
  SET_MODE = 3,
  GOTO = 4,
  RTL = 5,
  LAND = 6,
  EMERGENCY_STOP = 7,
}

export const SKYDECK_SIG_HMAC_SHA256 = 1;
export const DEFAULT_VEHICLE_ID = new Uint8Array([
  83, 75, 89, 68, 69, 67, 75, 45, 86, 69, 72, 45, 48, 48, 48, 49,
]); // "SKYDECK-VEH-0001"

export interface SignedCommandInput {
  vehicleId: Uint8Array;
  counter: bigint;
  issuedAt: bigint;
  cmd: SkydeckCmd;
  params?: Uint8Array;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

export function sha256(data: Uint8Array): Uint8Array {
  const len = data.length;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const msg = new Uint8Array(paddedLen);
  msg.set(data);
  msg[len] = 0x80;
  const dv = new DataView(msg.buffer);
  const bitLen = BigInt(len) * 8n;
  dv.setUint32(paddedLen - 8, Number((bitLen >> 32n) & 0xffffffffn), false);
  dv.setUint32(paddedLen - 4, Number(bitLen & 0xffffffffn), false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => odv.setUint32(idx * 4, val, false));
  return out;
}

export function hmacSha256(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const k = key.length > 64 ? sha256(key) : key;
  const ipad = new Uint8Array(64 + msg.length);
  const opad = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i += 1) {
    const b = i < k.length ? k[i] : 0;
    ipad[i] = b ^ 0x36;
    opad[i] = b ^ 0x5c;
  }
  ipad.set(msg, 64);
  opad.set(sha256(ipad), 64);
  return sha256(opad);
}

function pushHead(out: number[], major: number, val: bigint): void {
  const m = major << 5;
  if (val < 24n) { out.push(m | Number(val)); return; }
  const extra = val <= 0xffn ? 1 : val <= 0xffffn ? 2 : val <= 0xffffffffn ? 4 : 8;
  const ai = extra === 1 ? 24 : extra === 2 ? 25 : extra === 4 ? 26 : 27;
  out.push(m | ai);
  for (let i = extra - 1; i >= 0; i -= 1) {
    out.push(Number((val >> BigInt(i * 8)) & 0xffn));
  }
}

function pushBstr(out: number[], key: bigint, bytes: Uint8Array): void {
  pushHead(out, 0, key);
  pushHead(out, 2, BigInt(bytes.length));
  for (let i = 0; i < bytes.length; i += 1) out.push(bytes[i]);
}

function pushUint(out: number[], key: bigint, val: bigint): void {
  pushHead(out, 0, key);
  pushHead(out, 0, val);
}

export function encodeCommandPayload(input: SignedCommandInput): Uint8Array {
  if (input.vehicleId.length !== 16) throw new Error('vehicleId must be 16 bytes');
  const params = input.params ?? new Uint8Array(0);
  if (params.length > 64) throw new Error('params exceeds 64 bytes');
  const out: number[] = [];
  pushHead(out, 5, 6n);
  pushBstr(out, 1n, input.vehicleId);
  pushUint(out, 2n, input.counter);
  pushUint(out, 3n, input.issuedAt);
  pushUint(out, 4n, BigInt(input.cmd));
  pushBstr(out, 5n, params);
  pushUint(out, 6n, BigInt(SKYDECK_SIG_HMAC_SHA256));
  return Uint8Array.from(out);
}

export function signCommandHmacSha256(input: SignedCommandInput, key: Uint8Array): Uint8Array {
  if (key.length !== 32) throw new Error('HMAC key must be 32 bytes');
  const payload = encodeCommandPayload(input);
  const sig = hmacSha256(key, payload);
  const out: number[] = [];
  pushHead(out, 5, 7n);
  for (let i = 1; i < payload.length; i += 1) out.push(payload[i]);
  pushBstr(out, 7n, sig);
  return Uint8Array.from(out);
}

export function generateEphemeralKey(): Uint8Array {
  const key = new Uint8Array(32);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(key);
  } else {
    for (let i = 0; i < 32; i += 1) key[i] = (i * 17 + 7) & 0xff;
  }
  return key;
}

export class LocalCommandSigner {
  readonly key: Uint8Array;
  readonly vehicleId: Uint8Array;
  private counter = 0n;

  constructor(key?: Uint8Array, vehicleId: Uint8Array = DEFAULT_VEHICLE_ID) {
    this.key = key ? new Uint8Array(key) : generateEphemeralKey();
    this.vehicleId = new Uint8Array(vehicleId);
  }

  sign(cmd: SkydeckCmd, nowMs: number, params?: Uint8Array): Uint8Array {
    this.counter += 1n;
    return signCommandHmacSha256(
      {
        vehicleId: this.vehicleId,
        counter: this.counter,
        issuedAt: BigInt(Math.trunc(nowMs)),
        cmd,
        params,
      },
      this.key,
    );
  }
}
