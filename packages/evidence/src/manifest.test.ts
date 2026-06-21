import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from '@routeseal/shared';
import type { AuditScore, EvidenceManifest } from '@routeseal/shared';
import { buildManifest, attachBlobIds } from './manifest.js';
import type { BuildManifestInput } from './manifest.js';

const report: AuditScore = {
  capability_parity: 90,
  context_integrity: 80,
  operational_reliability: 70,
  error_rate: 0.05,
  composite: 84,
  hard_gates: [{ name: 'capability_min', passed: true }],
  sample_count: 12,
  status: 'VERIFIED',
};

function sampleInput(): BuildManifestInput {
  return {
    auditId: 'audit-1',
    endpointId: 'endpoint-1',
    epoch: 7,
    policyHash: 'policy-hash',
    probePackHash: 'pack-hash',
    evaluatorHash: 'eval-hash',
    createdAtMs: 1_700_000_000_000,
    report,
    files: [
      { name: 'report.json', data: new TextEncoder().encode('{"composite":84}') },
      { name: 'results.json', data: new Uint8Array([1, 2, 3, 4, 5]) },
    ],
  };
}

test('buildManifest computes correct sha256 + bytes and is deterministic', () => {
  const input = sampleInput();
  const m1 = buildManifest(input, { kind: 'blobs' });
  const m2 = buildManifest(sampleInput(), { kind: 'blobs' });

  assert.equal(m1.files.length, 2);

  const f0 = m1.files[0]!;
  assert.equal(f0.name, 'report.json');
  assert.equal(f0.blobId, '');
  assert.equal(f0.bytes, input.files[0]!.data.byteLength);
  assert.equal(f0.sha256, sha256Hex(input.files[0]!.data));

  const f1 = m1.files[1]!;
  assert.equal(f1.bytes, 5);
  assert.equal(f1.sha256, sha256Hex(new Uint8Array([1, 2, 3, 4, 5])));

  // top-level fields carried through
  assert.equal(m1.auditId, 'audit-1');
  assert.equal(m1.endpointId, 'endpoint-1');
  assert.equal(m1.epoch, 7);
  assert.equal(m1.policyHash, 'policy-hash');
  assert.equal(m1.probePackHash, 'pack-hash');
  assert.equal(m1.evaluatorHash, 'eval-hash');
  assert.equal(m1.createdAtMs, 1_700_000_000_000);
  assert.deepEqual(m1.storage, { kind: 'blobs' });
  assert.deepEqual(m1.report, report);

  // deterministic
  assert.deepEqual(m1, m2);
});

test('buildManifest carries quiltId in storage when provided', () => {
  const m = buildManifest(sampleInput(), { kind: 'quilt', quiltId: 'quilt-xyz' });
  assert.deepEqual(m.storage, { kind: 'quilt', quiltId: 'quilt-xyz' });
});

test('attachBlobIds maps ids correctly and does not mutate input', () => {
  const manifest = buildManifest(sampleInput(), { kind: 'blobs' });
  const snapshot: EvidenceManifest = JSON.parse(JSON.stringify(manifest));

  const next = attachBlobIds(manifest, {
    'report.json': 'blob-aaa',
    'results.json': 'blob-bbb',
  });

  assert.equal(next.files[0]!.blobId, 'blob-aaa');
  assert.equal(next.files[1]!.blobId, 'blob-bbb');

  // input untouched
  assert.deepEqual(manifest, snapshot);
  assert.equal(manifest.files[0]!.blobId, '');
  assert.equal(manifest.files[1]!.blobId, '');

  // returned object is a distinct copy
  assert.notEqual(next, manifest);
  assert.notEqual(next.files, manifest.files);
  assert.notEqual(next.files[0], manifest.files[0]);

  // sha256/bytes preserved on the copy
  assert.equal(next.files[0]!.sha256, manifest.files[0]!.sha256);
  assert.equal(next.files[0]!.bytes, manifest.files[0]!.bytes);
});

test('attachBlobIds leaves files absent from ids unchanged', () => {
  const manifest = buildManifest(sampleInput(), { kind: 'blobs' });
  const next = attachBlobIds(manifest, { 'report.json': 'blob-aaa' });
  assert.equal(next.files[0]!.blobId, 'blob-aaa');
  assert.equal(next.files[1]!.blobId, '');
});
