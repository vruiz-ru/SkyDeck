import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VEHICLE_ID,
  LocalCommandSigner,
  SkydeckCmd,
  signCommandHmacSha256,
} from '../src/sim/cborSigner';

const VECTOR_PATH = path.resolve(
  __dirname,
  '../../../specs/test-vectors/cbor_arm_valid.bin',
);

describe('cborSigner — RFC 8949 deterministic CBOR + HMAC-SHA256', () => {
  it('matches specs/test-vectors/cbor_arm_valid.bin byte-for-byte', () => {
    const expected = new Uint8Array(readFileSync(VECTOR_PATH));
    const key = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) key[i] = i;

    const encoded = signCommandHmacSha256(
      {
        vehicleId: DEFAULT_VEHICLE_ID,
        counter: 1n,
        issuedAt: 1700000000000n,
        cmd: SkydeckCmd.ARM,
        params: new Uint8Array(0),
      },
      key,
    );

    expect(encoded.byteLength).toBe(72);
    expect(Buffer.from(encoded).equals(Buffer.from(expected))).toBe(true);
  });

  it('changes HMAC signature when a single input bit changes', () => {
    const key = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) key[i] = i;

    const base = signCommandHmacSha256(
      {
        vehicleId: DEFAULT_VEHICLE_ID,
        counter: 1n,
        issuedAt: 1700000000000n,
        cmd: SkydeckCmd.ARM,
      },
      key,
    );
    const flipped = signCommandHmacSha256(
      {
        vehicleId: DEFAULT_VEHICLE_ID,
        counter: 2n,
        issuedAt: 1700000000000n,
        cmd: SkydeckCmd.ARM,
      },
      key,
    );

    const baseSig = base.subarray(base.byteLength - 32);
    const flippedSig = flipped.subarray(flipped.byteLength - 32);
    expect(Buffer.from(baseSig).equals(Buffer.from(flippedSig))).toBe(false);
  });

  it('increments monotonic counter in LocalCommandSigner', () => {
    const signer = new LocalCommandSigner();
    const frame1 = signer.sign(SkydeckCmd.ARM, 1700000000000);
    const frame2 = signer.sign(SkydeckCmd.RTL, 1700000001000);
    expect(frame1.byteLength).toBe(72);
    expect(frame2.byteLength).toBe(72);
    expect(Buffer.from(frame1).equals(Buffer.from(frame2))).toBe(false);
  });
});
