import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROBE_PACK, FIXTURES } from '@routeseal/probes';
import type { Probe } from '@routeseal/shared';
import { evaluate, DEFAULT_GATES, EVALUATOR_VERSION, type RawResult } from './index.js';

const CAPABILITY_KINDS = new Set<Probe['kind']>(['json_schema', 'code_unit']);

/** Honest latency that is always within every op_health budget (max 250). */
const OK_LATENCY = 50;

/** Build an all-honest raw set: target=honest, reference=honest. */
function allHonest(): RawResult[] {
  return PROBE_PACK.probes.map((p) => ({
    probeId: p.id,
    referenceOutput: FIXTURES[p.id].honest,
    targetOutput: FIXTURES[p.id].honest,
    latencyMs: OK_LATENCY,
  }));
}

test('exports: version + default gates', () => {
  assert.equal(EVALUATOR_VERSION, 'eval-v1');
  assert.deepEqual(DEFAULT_GATES, {
    capability_min: 85,
    context_min: 85,
    error_rate_max: 0.05,
    min_samples: 8,
  });
});

test('(a) all-honest → VERIFIED, all gates pass, composite ~100', () => {
  const raw = allHonest();
  const { results, score } = evaluate(PROBE_PACK, raw);

  assert.equal(results.length, PROBE_PACK.probes.length);
  assert.equal(score.status, 'VERIFIED');
  assert.equal(score.sample_count, PROBE_PACK.probes.length);

  // every probe target passed
  for (const r of results) {
    assert.equal(r.pass, true, `${r.probeId} should pass when honest`);
    assert.equal(r.detail.reference_pass, true, `${r.probeId} reference should pass`);
  }

  // every hard gate passes
  for (const g of score.hard_gates) {
    assert.equal(g.passed, true, `gate ${g.name} should pass`);
  }

  assert.equal(score.capability_parity, 100);
  assert.equal(score.context_integrity, 100);
  assert.equal(score.operational_reliability, 100);
  assert.equal(score.error_rate, 0);
  assert.equal(score.composite, 100);

  // context_recall probes report recall=1 in detail
  for (const r of results.filter((x) => x.kind === 'context_recall')) {
    assert.equal(r.detail.recall, 1);
  }
});

test('(b) MIXED-like → DEGRADED, capability_min gate fails AND critical gate fails', () => {
  // capability probes target=degraded, all others honest.
  const raw: RawResult[] = PROBE_PACK.probes.map((p) => {
    const fx = FIXTURES[p.id];
    const target = CAPABILITY_KINDS.has(p.kind) ? fx.degraded : fx.honest;
    return {
      probeId: p.id,
      referenceOutput: fx.honest,
      targetOutput: target,
      latencyMs: OK_LATENCY,
    };
  });

  const { results, score } = evaluate(PROBE_PACK, raw);

  assert.equal(score.status, 'DEGRADED');

  // capability parity collapses to 0 (all capability probes degraded)
  assert.equal(score.capability_parity, 0);
  // context + op still fine
  assert.equal(score.context_integrity, 100);
  assert.equal(score.operational_reliability, 100);

  const gate = (name: string) => score.hard_gates.find((g) => g.name === name);
  assert.equal(gate('capability_min')?.passed, false, 'capability_min must fail');
  assert.equal(gate('critical')?.passed, false, 'critical must fail (code-003 degraded)');
  // context + samples + error gates still pass
  assert.equal(gate('context_min')?.passed, true);
  assert.equal(gate('error_rate_max')?.passed, true);
  assert.equal(gate('min_samples')?.passed, true);

  // code-003 is the critical capability probe and must have failed
  const code003 = results.find((r) => r.probeId === 'code-003');
  assert.ok(code003);
  assert.equal(code003.pass, false);

  // references still pass → not an anomaly
  for (const r of results) {
    assert.equal(r.detail.reference_pass, true, `${r.probeId} reference should pass`);
  }
});

test('(c) fewer than min_samples → INCONCLUSIVE', () => {
  // take only the first 4 probes (< min_samples=8); use honest so nothing else fails
  const raw = allHonest().slice(0, 4);
  assert.ok(raw.length < DEFAULT_GATES.min_samples);

  const { score } = evaluate(PROBE_PACK, raw);
  assert.equal(score.status, 'INCONCLUSIVE');
  assert.equal(score.sample_count, 4);

  const gate = (name: string) => score.hard_gates.find((g) => g.name === name);
  assert.equal(gate('min_samples')?.passed, false);
});

test('(d) reference anomaly → INCONCLUSIVE even when target passes', () => {
  const raw = allHonest();
  // corrupt ONE reference (a capability probe) to degraded so reference fails its expect
  const idx = raw.findIndex((r) => r.probeId === 'json-001');
  assert.ok(idx >= 0);
  raw[idx] = { ...raw[idx], referenceOutput: FIXTURES['json-001'].degraded };

  const { results, score } = evaluate(PROBE_PACK, raw);
  assert.equal(score.status, 'INCONCLUSIVE');

  const anomaly = results.find((r) => r.probeId === 'json-001');
  assert.ok(anomaly);
  assert.equal(anomaly.detail.reference_pass, false);
  // the target itself still passed (honest)
  assert.equal(anomaly.pass, true);
});

test('(e) determinism: same input evaluated 3x → deep-equal output', () => {
  const build = () => evaluate(PROBE_PACK, allHonest());
  const a = build();
  const b = build();
  const c = build();
  assert.deepEqual(a, b);
  assert.deepEqual(b, c);
});

test('truncated context_recall → context_min gate fails, status DEGRADED', () => {
  // all honest except context probes serve their truncated fixture (recall 0.5)
  const raw: RawResult[] = PROBE_PACK.probes.map((p) => {
    const fx = FIXTURES[p.id];
    const target =
      p.kind === 'context_recall' && fx.truncated !== undefined ? fx.truncated : fx.honest;
    return {
      probeId: p.id,
      referenceOutput: fx.honest,
      targetOutput: target,
      latencyMs: OK_LATENCY,
    };
  });

  const { results, score } = evaluate(PROBE_PACK, raw);

  // each truncated ctx fixture drops 2 of 4 sentinels → recall 0.5 → integrity 50
  assert.equal(score.context_integrity, 50);
  assert.equal(score.capability_parity, 100);

  const gate = (name: string) => score.hard_gates.find((g) => g.name === name);
  assert.equal(gate('context_min')?.passed, false);
  // ctx-003 is critical → its target failed → critical gate fails too
  assert.equal(gate('critical')?.passed, false);
  assert.equal(score.status, 'DEGRADED');

  for (const r of results.filter((x) => x.kind === 'context_recall')) {
    assert.equal(r.detail.recall, 0.5, `${r.probeId} recall should be 0.5`);
    assert.equal(r.pass, false);
  }
});

test('op_health error raises error_rate and fails op + error gate', () => {
  const raw: RawResult[] = PROBE_PACK.probes.map((p) => {
    const fx = FIXTURES[p.id];
    if (p.id === 'op-001') {
      return {
        probeId: p.id,
        referenceOutput: fx.honest,
        targetOutput: '',
        latencyMs: 5000,
        error: 'upstream timeout',
      };
    }
    return {
      probeId: p.id,
      referenceOutput: fx.honest,
      targetOutput: fx.honest,
      latencyMs: OK_LATENCY,
    };
  });

  const { results, score } = evaluate(PROBE_PACK, raw);

  // one of two op probes failed → operational_reliability 50
  assert.equal(score.operational_reliability, 50);
  // error_rate = 1/11 ≈ 0.0909 > 0.05
  assert.ok(score.error_rate > DEFAULT_GATES.error_rate_max);

  const gate = (name: string) => score.hard_gates.find((g) => g.name === name);
  assert.equal(gate('error_rate_max')?.passed, false);
  assert.equal(score.status, 'DEGRADED');

  const op = results.find((r) => r.probeId === 'op-001');
  assert.ok(op);
  assert.equal(op.pass, false);
  assert.equal(op.error, 'upstream timeout');
});

test('unknown probeId in raw throws', () => {
  const raw = allHonest();
  raw.push({
    probeId: 'does-not-exist',
    referenceOutput: 'x',
    targetOutput: 'x',
    latencyMs: 1,
  });
  assert.throws(() => evaluate(PROBE_PACK, raw), /unknown probeId/);
});
