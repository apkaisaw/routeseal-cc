import { PROBE_PACK } from '@routeseal/probes';
import { relay } from '@routeseal/demo-relay';
import { evaluate, type RawResult } from '@routeseal/evaluator';
import { canonicalJSON, type AuditScore, type ProbeResult, type RelayMode } from '@routeseal/shared';
import { POLICY, POLICY_HASH, PROBE_PACK_HASH, EVALUATOR_HASH } from './policy';

export interface EvidenceFile {
  name: string;
  data: Uint8Array;
}

export interface AuditRun {
  mode: RelayMode;
  seed: number;
  score: AuditScore;
  results: ProbeResult[];
  files: EvidenceFile[];
}

const enc = (s: string) => new TextEncoder().encode(s);
const jsonl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

/** Run the paired audit (reference = HONEST relay, target = `mode` relay) and assemble evidence files. */
export function runAudit(mode: RelayMode, seed: number): AuditRun {
  const refResponses = PROBE_PACK.probes.map((probe) => relay({ probe, mode: 'HONEST', seed }));
  const tgtResponses = PROBE_PACK.probes.map((probe) => relay({ probe, mode, seed }));

  const raw: RawResult[] = PROBE_PACK.probes.map((probe, i) => ({
    probeId: probe.id,
    referenceOutput: refResponses[i].output,
    targetOutput: tgtResponses[i].output,
    latencyMs: tgtResponses[i].latencyMs,
    error: tgtResponses[i].error,
  }));

  const { results, score } = evaluate(PROBE_PACK, raw);

  const commitment = {
    policy: POLICY,
    policyHash: POLICY_HASH,
    probePackHash: PROBE_PACK_HASH,
    evaluatorHash: EVALUATOR_HASH,
  };

  const files: EvidenceFile[] = [
    { name: 'probe-pack.json', data: enc(canonicalJSON(PROBE_PACK)) },
    { name: 'probe-commitment.json', data: enc(canonicalJSON(commitment)) },
    { name: 'evaluator-manifest.json', data: enc(canonicalJSON({ evaluatorVersion: POLICY.evaluatorVersion, evaluatorHash: EVALUATOR_HASH })) },
    { name: 'reference-responses.jsonl', data: enc(jsonl(refResponses)) },
    { name: 'target-responses.jsonl', data: enc(jsonl(tgtResponses)) },
    { name: 'request-metadata.jsonl', data: enc(jsonl(PROBE_PACK.probes.map((p) => ({ probeId: p.id, kind: p.kind, params: p.params, mode, seed })))) },
    { name: 'audit-report.json', data: enc(canonicalJSON({ mode, seed, score, results })) },
  ];

  return { mode, seed, score, results, files };
}
