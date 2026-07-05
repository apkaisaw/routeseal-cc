import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashObject } from '@routeseal/shared';
import type { ProbePack } from '@routeseal/shared';

const SAMPLE_PACK: ProbePack = {
  version: 'v1',
  policyId: 'policy-1',
  evaluatorVersion: 'eval-v1',
  probes: [
    { id: 'json-001', kind: 'json_schema', prompt: 'p', params: { temperature: 0, max_tokens: 64 }, expect: {} },
  ],
};

test('probePackHash is stable across repeated hashing (matches what the auditor commits on-chain)', () => {
  const a = hashObject(SAMPLE_PACK);
  const b = hashObject(SAMPLE_PACK);
  assert.equal(a, b);
});

test('probePackHash changes if the pack content changes', () => {
  const a = hashObject(SAMPLE_PACK);
  const mutated: ProbePack = { ...SAMPLE_PACK, version: 'v2' };
  const b = hashObject(mutated);
  assert.notEqual(a, b);
});
