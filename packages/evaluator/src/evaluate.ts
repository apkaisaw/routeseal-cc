import type {
  ProbePack,
  Probe,
  ProbeKind,
  ProbeResult,
  HardGate,
  AuditScore,
  AuditStatus,
} from '@routeseal/shared';
import type {
  JsonSchemaExpect,
  CodeUnitExpect,
  ContextRecallExpect,
  OpHealthExpect,
} from '@routeseal/probes';

// ───────────────────────────── Scoring contract ──────────────────────────────

/** A single raw probe sample: the reference (HONEST) output vs. the target. */
export interface RawResult {
  probeId: string;
  referenceOutput: string;
  targetOutput: string;
  latencyMs: number;
  error?: string;
}

/** Hard gates applied to the aggregate score before assigning a status. */
export interface AuditGates {
  capability_min: number;
  context_min: number;
  error_rate_max: number;
  min_samples: number;
}

export const DEFAULT_GATES: AuditGates = {
  capability_min: 85,
  context_min: 85,
  error_rate_max: 0.05,
  min_samples: 8,
};

export const EVALUATOR_VERSION = 'eval-v1';

/** Capability kinds contribute to capability_parity. */
const CAPABILITY_KINDS: ReadonlySet<ProbeKind> = new Set<ProbeKind>(['json_schema', 'code_unit']);

// ───────────────────────────── Per-kind PASS rules ───────────────────────────

type RuntimeType = JsonSchemaExpect['types'][string];

function runtimeType(v: unknown): RuntimeType | 'undefined' {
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
  // Reject extra keys: the probes demand exactly the declared schema, so a model
  // that leaks/appends fields (PII, schema drift) must fail, not silently pass.
  const allowed = new Set([...expect.required, ...Object.keys(expect.types)]);
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return false;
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
  if (typeof fn !== 'function') return false;
  for (const c of expect.cases) {
    try {
      if (JSON.stringify(fn(...c.args)) !== JSON.stringify(c.expected)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** Returns found/total in 0..1 (empty sentinel list counts as full recall). */
function recallRatio(output: string, expect: ContextRecallExpect): number {
  const total = expect.sentinels.length;
  if (total === 0) return 1;
  let found = 0;
  for (const s of expect.sentinels) {
    if (output.includes(s)) found++;
  }
  return found / total;
}

function passOpHealth(latencyMs: number, error: string | undefined, expect: OpHealthExpect): boolean {
  return error === undefined && latencyMs <= expect.max_latency_ms;
}

// ─────────────────────────── Single-output evaluation ────────────────────────

interface OutputEval {
  pass: boolean;
  /** recall ratio for context_recall probes, undefined otherwise */
  recall?: number;
}

/** Evaluate one output string against a probe's expect by the locked PASS rules. */
function evalOutput(
  probe: Probe,
  output: string,
  latencyMs: number,
  error: string | undefined,
): OutputEval {
  switch (probe.kind) {
    case 'json_schema': {
      const expect = probe.expect as JsonSchemaExpect;
      return { pass: passJsonSchema(output, expect) };
    }
    case 'code_unit': {
      const expect = probe.expect as CodeUnitExpect;
      return { pass: passCodeUnit(output, expect) };
    }
    case 'context_recall': {
      const expect = probe.expect as ContextRecallExpect;
      const recall = recallRatio(output, expect);
      return { pass: recall === 1, recall };
    }
    case 'op_health': {
      const expect = probe.expect as OpHealthExpect;
      return { pass: passOpHealth(latencyMs, error, expect) };
    }
  }
}

// ────────────────────────────────── round2 ───────────────────────────────────

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ───────────────────────────────── evaluate ──────────────────────────────────

export function evaluate(
  pack: ProbePack,
  raw: RawResult[],
  gates: AuditGates = DEFAULT_GATES,
): { results: ProbeResult[]; score: AuditScore } {
  const probeById = new Map<string, Probe>();
  for (const p of pack.probes) probeById.set(p.id, p);

  const results: ProbeResult[] = [];

  // Aggregation counters
  let capPass = 0;
  let capTotal = 0;
  let opPass = 0;
  let opTotal = 0;
  const ctxRecalls: number[] = [];
  let errorCount = 0;
  let referenceAnomaly = false;
  let criticalFailed = false;

  for (const r of raw) {
    const probe = probeById.get(r.probeId);
    if (!probe) {
      throw new Error(`evaluate: unknown probeId not in pack: ${r.probeId}`);
    }

    if (r.error !== undefined) errorCount++;

    // Target evaluation drives the ProbeResult and the gates.
    const targetEval = evalOutput(probe, r.targetOutput, r.latencyMs, r.error);
    // Reference evaluation: the HONEST reference MUST pass its own expect.
    // The reference is the relay in HONEST mode: it never carries an error and
    // is, by definition, within the latency budget. The RawResult.latencyMs and
    // RawResult.error describe the TARGET sample, not the reference, so we must
    // not leak them into the reference check for op_health. We probe the
    // reference with a zero latency / no error so only its output is judged.
    const refEval = evalOutput(probe, r.referenceOutput, 0, undefined);
    if (!refEval.pass) referenceAnomaly = true;

    const detail: Record<string, number | boolean | string> = {
      reference_pass: refEval.pass,
    };
    if (probe.kind === 'context_recall' && targetEval.recall !== undefined) {
      detail.recall = targetEval.recall;
    }

    results.push({
      probeId: probe.id,
      kind: probe.kind,
      referenceOutput: r.referenceOutput,
      targetOutput: r.targetOutput,
      latencyMs: r.latencyMs,
      ...(r.error !== undefined ? { error: r.error } : {}),
      pass: targetEval.pass,
      detail,
    });

    if (CAPABILITY_KINDS.has(probe.kind)) {
      capTotal++;
      if (targetEval.pass) capPass++;
    } else if (probe.kind === 'context_recall') {
      ctxRecalls.push(targetEval.recall ?? 0);
    } else if (probe.kind === 'op_health') {
      opTotal++;
      if (targetEval.pass) opPass++;
    }

    if (probe.critical === true && !targetEval.pass) criticalFailed = true;
  }

  const sample_count = raw.length;

  const capability_parity = capTotal > 0 ? 100 * (capPass / capTotal) : 100;
  const context_integrity =
    ctxRecalls.length > 0
      ? 100 * (ctxRecalls.reduce((a, b) => a + b, 0) / ctxRecalls.length)
      : 100;
  const operational_reliability = opTotal > 0 ? 100 * (opPass / opTotal) : 100;
  const error_rate = sample_count > 0 ? errorCount / sample_count : 0;

  const composite = round2(
    0.55 * capability_parity + 0.25 * context_integrity + 0.2 * operational_reliability,
  );

  const hard_gates: HardGate[] = [
    { name: 'capability_min', passed: capability_parity >= gates.capability_min },
    { name: 'context_min', passed: context_integrity >= gates.context_min },
    { name: 'error_rate_max', passed: error_rate <= gates.error_rate_max },
    { name: 'min_samples', passed: sample_count >= gates.min_samples },
    { name: 'critical', passed: !criticalFailed },
  ];

  let status: AuditStatus;
  if (sample_count < gates.min_samples) {
    status = 'INCONCLUSIVE';
  } else if (referenceAnomaly) {
    status = 'INCONCLUSIVE';
  } else if (hard_gates.some((g) => g.passed === false)) {
    status = 'DEGRADED';
  } else {
    status = 'VERIFIED';
  }

  const score: AuditScore = {
    capability_parity,
    context_integrity,
    operational_reliability,
    error_rate,
    composite,
    hard_gates,
    sample_count,
    status,
  };

  return { results, score };
}
