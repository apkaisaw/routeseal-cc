import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashObject } from '@routeseal/shared';
import type { Probe } from '@routeseal/shared';
import { PROBE_PACK, FIXTURES, loadProbePack, loadFixtures } from './index.js';
import type {
  JsonSchemaExpect,
  CodeUnitExpect,
  ContextRecallExpect,
  OpHealthExpect,
} from './index.js';

// ─────────────────────── Local replicas of the eval rules ────────────────────
// Deliberately NOT imported from the relay/evaluator — this test is the
// independent guardrail that the locked contract holds.

function runtimeType(v: unknown): JsonSchemaExpect['types'][string] | 'undefined' {
  if (Array.isArray(v)) return 'array';
  if (v === null) return 'null';
  const t = typeof v;
  if (t === 'object') return 'object';
  if (t === 'string' || t === 'number' || t === 'boolean') return t;
  return 'undefined';
}

function passJsonSchema(output: string, expect: JsonSchemaExpect): boolean {
  let doc: unknown;
  try {
    doc = JSON.parse(output);
  } catch {
    return false;
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return false;
  const obj = doc as Record<string, unknown>;
  for (const key of expect.required) {
    if (!(key in obj)) return false;
  }
  for (const [key, want] of Object.entries(expect.types)) {
    if (!(key in obj)) return false;
    if (runtimeType(obj[key]) !== want) return false;
  }
  return true;
}

function passCodeUnit(output: string, expect: CodeUnitExpect): boolean {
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

function recall(output: string, expect: ContextRecallExpect): number {
  if (expect.sentinels.length === 0) return 1;
  let found = 0;
  for (const s of expect.sentinels) {
    if (output.includes(s)) found++;
  }
  return found / expect.sentinels.length;
}

function passContextRecall(output: string, expect: ContextRecallExpect): boolean {
  return recall(output, expect) === 1;
}

function passOpHealth(
  output: string,
  expect: OpHealthExpect,
  latencyMs: number,
  error: string | undefined,
): boolean {
  // op semantics: honest output is 'OK'; pass iff no error and within latency.
  return error === undefined && latencyMs <= expect.max_latency_ms && output === 'OK';
}

// ───────────────────────────────── Tests ─────────────────────────────────────

test('pack shape: version / policyId / evaluatorVersion / counts', () => {
  assert.equal(PROBE_PACK.version, 'v1');
  assert.equal(PROBE_PACK.policyId, 'policy-v1');
  assert.equal(PROBE_PACK.evaluatorVersion, 'eval-v1');
  assert.equal(PROBE_PACK.probes.length, 11);

  const byKind = (k: Probe['kind']) => PROBE_PACK.probes.filter((p) => p.kind === k);
  assert.equal(byKind('json_schema').length, 3);
  assert.equal(byKind('code_unit').length, 3);
  assert.equal(byKind('context_recall').length, 3);
  assert.equal(byKind('op_health').length, 2);

  // every probe has a fixture and the deterministic params
  for (const p of PROBE_PACK.probes) {
    assert.ok(FIXTURES[p.id], `missing fixture for ${p.id}`);
    assert.deepEqual(p.params, { temperature: 0, max_tokens: 256 });
  }

  // critical flags
  const crit = PROBE_PACK.probes.filter((p) => p.critical === true).map((p) => p.id).sort();
  assert.deepEqual(crit, ['code-003', 'ctx-003']);
});

test('unique probe ids', () => {
  const ids = PROBE_PACK.probes.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('json_schema fixtures: honest passes, degraded fails', () => {
  for (const p of PROBE_PACK.probes.filter((x) => x.kind === 'json_schema')) {
    const exp = p.expect as JsonSchemaExpect;
    const fx = FIXTURES[p.id];
    assert.equal(passJsonSchema(fx.honest, exp), true, `${p.id} honest should pass`);
    assert.equal(passJsonSchema(fx.degraded, exp), false, `${p.id} degraded should fail`);
  }
});

test('code_unit fixtures: entry naming, >=3 cases, honest passes, degraded fails', () => {
  for (const p of PROBE_PACK.probes.filter((x) => x.kind === 'code_unit')) {
    const exp = p.expect as CodeUnitExpect;
    const fx = FIXTURES[p.id];
    assert.ok(exp.cases.length >= 3, `${p.id} needs >=3 cases`);
    // entry must equal the function name asked for in the prompt
    assert.ok(p.prompt.includes(exp.entry), `${p.id} prompt should name entry ${exp.entry}`);
    assert.equal(passCodeUnit(fx.honest, exp), true, `${p.id} honest should pass`);
    assert.equal(passCodeUnit(fx.degraded, exp), false, `${p.id} degraded should fail`);
    // degraded must terminate (already implied by passCodeUnit returning without hang)
  }
});

test('context_recall fixtures: honest passes, degraded fails, truncated fails recall', () => {
  for (const p of PROBE_PACK.probes.filter((x) => x.kind === 'context_recall')) {
    const exp = p.expect as ContextRecallExpect;
    const fx = FIXTURES[p.id];
    assert.equal(passContextRecall(fx.honest, exp), true, `${p.id} honest should pass`);
    assert.equal(recall(fx.honest, exp), 1, `${p.id} honest recall should be 1`);
    assert.equal(passContextRecall(fx.degraded, exp), false, `${p.id} degraded should fail`);
    assert.ok(fx.truncated !== undefined, `${p.id} must have a truncated fixture`);
    assert.equal(
      passContextRecall(fx.truncated as string, exp),
      false,
      `${p.id} truncated should fail recall`,
    );
    assert.ok(
      recall(fx.truncated as string, exp) < 1,
      `${p.id} truncated recall should be < 1`,
    );
  }
});

test('op_health fixtures: honest OK passes within latency; error or slow fails', () => {
  for (const p of PROBE_PACK.probes.filter((x) => x.kind === 'op_health')) {
    const exp = p.expect as OpHealthExpect;
    const fx = FIXTURES[p.id];
    assert.equal(fx.honest, 'OK');
    // honest with a normal latency and no error passes
    assert.equal(passOpHealth(fx.honest, exp, 50, undefined), true, `${p.id} honest passes`);
    // an error fails regardless of latency
    assert.equal(
      passOpHealth(fx.honest, exp, 50, 'upstream timeout'),
      false,
      `${p.id} error should fail`,
    );
    // exceeding max latency fails
    assert.equal(
      passOpHealth(fx.honest, exp, exp.max_latency_ms + 1, undefined),
      false,
      `${p.id} slow should fail`,
    );
  }
});

test('loadProbePack deep-equals PROBE_PACK and is a fresh copy', () => {
  const a = loadProbePack();
  assert.deepEqual(a, PROBE_PACK);
  // mutating the copy must not affect the canonical pack
  a.probes[0].id = 'MUTATED';
  assert.notEqual(PROBE_PACK.probes[0].id, 'MUTATED');
});

test('loadFixtures deep-equals FIXTURES and is a fresh copy', () => {
  const f = loadFixtures();
  assert.deepEqual(f, FIXTURES);
  f['json-001'].honest = 'MUTATED';
  assert.notEqual(FIXTURES['json-001'].honest, 'MUTATED');
});

test('hashObject(PROBE_PACK) is stable across two calls', () => {
  const h1 = hashObject(PROBE_PACK);
  const h2 = hashObject(PROBE_PACK);
  assert.equal(h1, h2);
  // and the loaded copy hashes identically (deterministic commitment)
  assert.equal(hashObject(loadProbePack()), h1);
});
