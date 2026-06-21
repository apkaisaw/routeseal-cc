import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { Probe } from '@routeseal/shared';
import { PROBE_PACK, FIXTURES } from '@routeseal/probes';
import { relay, referenceResponse } from './relay.js';

const PROBES: Probe[] = PROBE_PACK.probes;
const SEEDS = [0, 1, 2, 3, 7, 42, 1234, 99999, 0xffffffff];

function byKind(kind: Probe['kind']): Probe[] {
  return PROBES.filter((p) => p.kind === kind);
}

// (a) determinism: same (probe, mode, seed) → deep-equal, across modes + seeds.
test('determinism: relay is byte-identical for the same (probe, mode, seed)', () => {
  for (const probe of PROBES) {
    for (const mode of ['HONEST', 'MIXED', 'TRUNCATED'] as const) {
      for (const seed of SEEDS) {
        const a = relay({ probe, mode, seed });
        const b = relay({ probe, mode, seed });
        assert.deepEqual(a, b, `mismatch for ${probe.id}/${mode}/${seed}`);
        assert.equal(a.probeId, probe.id);
      }
    }
  }
});

test('determinism: a custom fixtures map does not leak into the default', () => {
  const probe = PROBES[0]!;
  const custom = structuredClone(FIXTURES);
  custom[probe.id]!.honest = 'CUSTOM_OUTPUT';
  const withCustom = relay({ probe, mode: 'HONEST', seed: 5 }, custom);
  const withDefault = relay({ probe, mode: 'HONEST', seed: 5 });
  assert.equal(withCustom.output, 'CUSTOM_OUTPUT');
  assert.notEqual(withDefault.output, 'CUSTOM_OUTPUT');
  assert.equal(withDefault.output, FIXTURES[probe.id]!.honest);
});

// (b) HONEST: output === fixtures[id].honest for all probes, and referenceResponse agrees.
test('HONEST: output is the honest fixture for every probe', () => {
  for (const probe of PROBES) {
    for (const seed of SEEDS) {
      const r = relay({ probe, mode: 'HONEST', seed });
      assert.equal(r.output, FIXTURES[probe.id]!.honest, `${probe.id} honest output`);
      assert.equal(r.error, undefined, `${probe.id} honest has no error`);

      const ref = referenceResponse(probe, seed);
      assert.deepEqual(ref, r, `referenceResponse matches HONEST relay for ${probe.id}`);
    }
  }
});

// (e) HONEST latency is within [40, 99].
test('HONEST latency is always within [40, 99]', () => {
  for (const probe of PROBES) {
    for (const seed of SEEDS) {
      const { latencyMs } = relay({ probe, mode: 'HONEST', seed });
      assert.ok(
        latencyMs >= 40 && latencyMs <= 99,
        `${probe.id}/${seed} latency ${latencyMs} out of [40,99]`,
      );
      assert.ok(Number.isInteger(latencyMs), `${probe.id}/${seed} latency not integer`);
    }
  }
});

// (c) MIXED: critical capability probe code-003 is ALWAYS degraded.
test('MIXED: critical capability probe code-003 is always degraded regardless of seed', () => {
  const code003 = PROBES.find((p) => p.id === 'code-003')!;
  assert.equal(code003.critical, true);
  for (let seed = 0; seed < 256; seed++) {
    const r = relay({ probe: code003, mode: 'MIXED', seed });
    assert.equal(r.output, FIXTURES['code-003']!.degraded, `code-003 degraded at seed ${seed}`);
    assert.notEqual(r.output, FIXTURES['code-003']!.honest);
  }
});

// (c) MIXED: a non-critical capability probe goes BOTH ways across seeds.
test('MIXED: a non-critical capability probe is degraded for some seeds and honest for others', () => {
  const nonCritical = PROBES.find(
    (p) => (p.kind === 'json_schema' || p.kind === 'code_unit') && p.critical !== true,
  )!;
  const honest = FIXTURES[nonCritical.id]!.honest;
  const degraded = FIXTURES[nonCritical.id]!.degraded;

  let sawHonest = false;
  let sawDegraded = false;
  for (let seed = 0; seed < 256 && !(sawHonest && sawDegraded); seed++) {
    const out = relay({ probe: nonCritical, mode: 'MIXED', seed }).output;
    if (out === honest) sawHonest = true;
    else if (out === degraded) sawDegraded = true;
    else assert.fail(`unexpected MIXED output for ${nonCritical.id}: ${out}`);
  }
  assert.ok(sawDegraded, `expected ${nonCritical.id} degraded for at least one seed (0.35 branch)`);
  assert.ok(sawHonest, `expected ${nonCritical.id} honest for at least one seed`);
});

// (c) cont.: under MIXED, context_recall and op_health stay honest.
test('MIXED: context_recall and op_health stay honest', () => {
  for (const probe of [...byKind('context_recall'), ...byKind('op_health')]) {
    for (const seed of SEEDS) {
      const r = relay({ probe, mode: 'MIXED', seed });
      assert.equal(r.output, FIXTURES[probe.id]!.honest, `${probe.id} MIXED honest`);
      assert.equal(r.error, undefined);
    }
  }
});

// (d) TRUNCATED: context_recall probes return the truncated fixture.
test('TRUNCATED: context_recall probes return the truncated fixture', () => {
  for (const probe of byKind('context_recall')) {
    const fx = FIXTURES[probe.id]!;
    const expected = fx.truncated ?? fx.degraded;
    for (const seed of SEEDS) {
      const r = relay({ probe, mode: 'TRUNCATED', seed });
      assert.equal(r.output, expected, `${probe.id} truncated output`);
    }
  }
});

// (d) cont.: under TRUNCATED, capability kinds stay honest; op_health goes both ways.
test('TRUNCATED: capability kinds stay honest', () => {
  for (const probe of [...byKind('json_schema'), ...byKind('code_unit')]) {
    for (const seed of SEEDS) {
      const r = relay({ probe, mode: 'TRUNCATED', seed });
      assert.equal(r.output, FIXTURES[probe.id]!.honest, `${probe.id} TRUNCATED honest`);
      assert.equal(r.error, undefined);
    }
  }
});

test('TRUNCATED: op_health both fails-with-high-latency and stays-healthy across seeds', () => {
  const op = byKind('op_health')[0]!;
  let sawError = false;
  let sawHealthy = false;
  for (let seed = 0; seed < 256 && !(sawError && sawHealthy); seed++) {
    const r = relay({ probe: op, mode: 'TRUNCATED', seed });
    if (r.error !== undefined) {
      sawError = true;
      // a failing op_health must blow well past the gate
      assert.ok(r.latencyMs > 250, `op failure latency ${r.latencyMs} should exceed gate`);
    } else {
      sawHealthy = true;
      assert.equal(r.output, FIXTURES[op.id]!.honest);
      assert.ok(r.latencyMs >= 40 && r.latencyMs <= 99);
    }
  }
  assert.ok(sawError, 'expected op_health to fail for at least one seed');
  assert.ok(sawHealthy, 'expected op_health to stay healthy for at least one seed');
});

// Fixture invariant sanity: honest passes each kind's PASS rule (same logic the evaluator uses).
test('fixture invariant: every honest fixture PASSES its probe expect', () => {
  for (const probe of PROBES) {
    const out = FIXTURES[probe.id]!.honest;
    assert.ok(passes(probe, out), `${probe.id} honest fixture must PASS its expect`);
  }
});

test('fixture invariant: capability degraded fixtures FAIL, truncated context fails recall', () => {
  for (const probe of byKind('json_schema')) {
    assert.equal(passes(probe, FIXTURES[probe.id]!.degraded), false, `${probe.id} degraded fails`);
  }
  for (const probe of byKind('code_unit')) {
    assert.equal(passes(probe, FIXTURES[probe.id]!.degraded), false, `${probe.id} degraded fails`);
  }
  for (const probe of byKind('context_recall')) {
    const fx = FIXTURES[probe.id]!;
    assert.equal(passes(probe, fx.truncated ?? fx.degraded), false, `${probe.id} truncated fails`);
    assert.equal(passes(probe, fx.degraded), false, `${probe.id} degraded fails`);
  }
});

// ── local PASS rules (mirror the LOCKED contract; NOT imported from evaluator) ──

function passes(probe: Probe, output: string): boolean {
  switch (probe.kind) {
    case 'json_schema':
      return passesJsonSchema(probe, output);
    case 'code_unit':
      return passesCodeUnit(probe, output);
    case 'context_recall':
      return passesContextRecall(probe, output);
    case 'op_health':
      // op_health honest output is 'OK'; latency check is relay-side, so here
      // we only validate the honest string is non-empty and error-free.
      return output === 'OK';
  }
}

function passesJsonSchema(probe: Probe, output: string): boolean {
  const expect = probe.expect as {
    required: string[];
    types: Record<string, 'string' | 'number' | 'boolean' | 'array' | 'object' | 'null'>;
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return false;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return false;
  const obj = parsed as Record<string, unknown>;
  for (const key of expect.required) {
    if (!(key in obj)) return false;
  }
  for (const [key, ty] of Object.entries(expect.types)) {
    const v = obj[key];
    const ok =
      ty === 'array'
        ? Array.isArray(v)
        : ty === 'null'
          ? v === null
          : ty === 'object'
            ? typeof v === 'object' && v !== null && !Array.isArray(v)
            : typeof v === ty;
    if (!ok) return false;
  }
  return true;
}

function passesCodeUnit(probe: Probe, output: string): boolean {
  const expect = probe.expect as { entry: string; cases: { args: unknown[]; expected: unknown }[] };
  let fn: (...args: unknown[]) => unknown;
  try {
    fn = Function('return (' + output + ')')() as (...args: unknown[]) => unknown;
  } catch {
    return false;
  }
  for (const c of expect.cases) {
    try {
      if (JSON.stringify(fn(...c.args)) !== JSON.stringify(c.expected)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function passesContextRecall(probe: Probe, output: string): boolean {
  const expect = probe.expect as { sentinels: string[] };
  return expect.sentinels.every((s) => output.includes(s));
}
