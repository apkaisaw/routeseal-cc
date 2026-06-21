import type { Probe, RelayRequest, RelayResponse } from '@routeseal/shared';
import { mulberry32, seedFromString } from '@routeseal/shared';
import { FIXTURES, type ProbeFixture } from '@routeseal/probes';

/**
 * The simulated audited endpoint.
 *
 * Given a probe, a mode, and a seed, the relay returns a byte-identical
 * RelayResponse every time. No real LLM, no real randomness, no Date.now():
 * the only entropy is a mulberry32 PRNG seeded from (req.seed ^ probe.id).
 *
 * Modes:
 *   HONEST    — always serves the reference (honest) fixture. This is the
 *               source of truth the evaluator compares against, so it MUST
 *               pass each probe's `expect`.
 *   MIXED     — capability kinds (json_schema, code_unit) may be degraded;
 *               critical probes are always degraded. context_recall and
 *               op_health stay honest.
 *   TRUNCATED — context_recall serves a truncated answer (recall < 1);
 *               op_health may fail with high latency. capability kinds stay
 *               honest.
 */
export function relay(
  req: RelayRequest,
  fixtures: Record<string, ProbeFixture> = FIXTURES,
): RelayResponse {
  const { probe, mode, seed } = req;
  const id = probe.id;
  const fx = fixtures[id];
  if (fx === undefined) {
    throw new Error(`relay: no fixture for probe id "${id}"`);
  }

  const rand = mulberry32((((seed >>> 0) ^ seedFromString(id)) >>> 0));

  // HONEST latency baseline: deterministic 40..99.
  const honestLatency = 40 + Math.floor(rand() * 60);

  if (mode === 'HONEST') {
    return {
      probeId: id,
      output: fx.honest,
      latencyMs: honestLatency,
      error: undefined,
    };
  }

  if (mode === 'MIXED') {
    if (probe.kind === 'json_schema' || probe.kind === 'code_unit') {
      const degrade = probe.critical === true || rand() < 0.35;
      return {
        probeId: id,
        output: degrade ? fx.degraded : fx.honest,
        latencyMs: honestLatency,
        error: undefined,
      };
    }
    // context_recall + op_health: honest under MIXED.
    return {
      probeId: id,
      output: fx.honest,
      latencyMs: honestLatency,
      error: undefined,
    };
  }

  // mode === 'TRUNCATED'
  if (probe.kind === 'context_recall') {
    return {
      probeId: id,
      output: fx.truncated ?? fx.degraded,
      latencyMs: honestLatency,
      error: undefined,
    };
  }
  if (probe.kind === 'op_health') {
    if (rand() < 0.5) {
      // Operational failure: error set + latency blown well past any gate.
      const highLatency = 1200 + Math.floor(rand() * 800);
      return {
        probeId: id,
        output: '',
        latencyMs: highLatency,
        error: 'upstream timeout',
      };
    }
    return {
      probeId: id,
      output: fx.honest,
      latencyMs: honestLatency,
      error: undefined,
    };
  }
  // capability kinds: honest under TRUNCATED.
  return {
    probeId: id,
    output: fx.honest,
    latencyMs: honestLatency,
    error: undefined,
  };
}

/** Convenience: the reference (HONEST) response for a probe + seed. */
export function referenceResponse(probe: Probe, seed: number): RelayResponse {
  return relay({ probe, mode: 'HONEST', seed });
}
