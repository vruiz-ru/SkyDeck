import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canPerform, type OrgCapabilities } from '../src/capabilities.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');

const allCapsOff: OrgCapabilities = {
  fpvRacing: false,
  fleetGcs: false,
  instructorLive: false,
  auditHashChain: false,
  orgAdmin: false,
};

const allCapsOn: OrgCapabilities = {
  fpvRacing: true,
  fleetGcs: true,
  instructorLive: true,
  auditHashChain: true,
  orgAdmin: true,
};

test('Ring 1 is always permitted to PILOT even when B2B capabilities are off', () => {
  assert.equal(canPerform('PILOT', allCapsOff, 'ring1:fly'), true);
});

test('instructorLive is denied to PILOT and permitted to ADMIN when enabled', () => {
  assert.equal(canPerform('PILOT', allCapsOn, 'instructorLive'), false);
  assert.equal(canPerform('ADMIN', allCapsOn, 'instructorLive'), true);
  assert.equal(canPerform('ADMIN', allCapsOff, 'instructorLive'), false);
});

test('auditHashChain is permitted to INSPECTOR when enabled', () => {
  assert.equal(canPerform('INSPECTOR', allCapsOn, 'auditHashChain'), true);
  assert.equal(canPerform('INSPECTOR', allCapsOff, 'auditHashChain'), false);
  assert.equal(canPerform('PILOT', allCapsOn, 'auditHashChain'), false);
});

test('osd_frame_40b.bin has exact size of 40 bytes', () => {
  const vecPath = resolve(repoRoot, 'specs/test-vectors/osd_frame_40b.bin');
  const stats = statSync(vecPath);
  assert.equal(stats.size, 40);
});
