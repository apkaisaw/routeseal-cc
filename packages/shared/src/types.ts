import type { AuditStatus } from './status';

// ───────────────────────── Probes (packages/probes) ─────────────────────────

export type ProbeKind = 'json_schema' | 'code_unit' | 'context_recall' | 'op_health';

export interface Probe {
  /** stable id, e.g. "json-001" */
  id: string;
  kind: ProbeKind;
  prompt: string;
  /** fixed sampling params so reference and target are comparable */
  params: { temperature: number; max_tokens: number };
  /** kind-specific expectation: JSON schema | test cases | sentinels | undefined */
  expect: unknown;
  /** a failure here forces DEGRADED regardless of composite score */
  critical?: boolean;
}

export interface ProbePack {
  version: string;
  policyId: string;
  evaluatorVersion: string;
  probes: Probe[];
}

// ─────────────────────── Demo Relay (scripts/demo-relay) ─────────────────────

export type RelayMode = 'HONEST' | 'MIXED' | 'TRUNCATED';

export interface RelayRequest {
  probe: Probe;
  mode: RelayMode;
  /** deterministic seed → reproducible outputs (no real LLM) */
  seed: number;
}

export interface RelayResponse {
  probeId: string;
  output: string;
  latencyMs: number;
  error?: string;
}

// ───────────────────────── Audit results + scoring ───────────────────────────

export interface ProbeResult {
  probeId: string;
  kind: ProbeKind;
  referenceOutput: string;
  targetOutput: string;
  latencyMs: number;
  error?: string;
  pass: boolean;
  detail: Record<string, number | boolean | string>;
}

export interface HardGate {
  name: string;
  passed: boolean;
}

export interface AuditScore {
  capability_parity: number; // 0..100
  context_integrity: number; // 0..100
  operational_reliability: number; // 0..100
  error_rate: number; // 0..1
  composite: number; // 0.55*cap + 0.25*ctx + 0.20*op
  hard_gates: HardGate[];
  sample_count: number;
  status: AuditStatus;
}

// ───────────────────────────── Policy / commitment ───────────────────────────

export interface AuditPolicy {
  id: string;
  version: string;
  weights: { capability: number; context: number; operational: number };
  gates: {
    capability_min: number;
    context_min: number;
    error_rate_max: number;
    min_samples: number;
  };
  evaluatorVersion: string;
  /** sha256(canonicalJSON(probePack)) — bound at commit time */
  probePackHash: string;
}

// ─────────────────────── Evidence bundle (packages/evidence) ──────────────────

export interface EvidenceFileRef {
  name: string;
  blobId: string;
  sha256: string;
  bytes: number;
}

export interface EvidenceManifest {
  auditId: string;
  endpointId: string;
  epoch: number;
  policyHash: string;
  probePackHash: string;
  evaluatorHash: string;
  createdAtMs: number;
  storage: { kind: 'quilt' | 'blobs'; quiltId?: string };
  files: EvidenceFileRef[];
  report: AuditScore;
}

// ───────────────────────── Walrus client (packages/evidence) ──────────────────

export interface WalrusStore {
  putBlob(data: Uint8Array, epochs: number): Promise<{ blobId: string }>;
  getBlob(blobId: string): Promise<Uint8Array>;
  putQuilt?(
    files: { name: string; data: Uint8Array }[],
    epochs: number,
  ): Promise<{ quiltId: string; patches: { name: string; id: string }[] }>;
}

// ───────────────────────────── On-chain references ───────────────────────────

/** What the auditor passes to `publish_audit` on Sui. */
export interface PublishInput {
  endpointId: string;
  epoch: number;
  statusCode: number; // see ./status STATUS
  evidenceRef: string; // quiltId or manifest blobId
  policyHash: string;
  evaluatorHash: string;
  validUntilMs: number;
}
