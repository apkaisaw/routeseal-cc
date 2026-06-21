import { walrusUrl } from './config';

export interface HardGate {
  name: string;
  passed: boolean;
}
export interface AuditScore {
  capability_parity: number;
  context_integrity: number;
  operational_reliability: number;
  error_rate: number;
  composite: number;
  hard_gates: HardGate[];
  sample_count: number;
  status: string;
}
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
  storage: { kind: string; quiltId?: string };
  files: EvidenceFileRef[];
  report: AuditScore;
}

export async function fetchManifest(blobId: string): Promise<EvidenceManifest> {
  const res = await fetch(walrusUrl(blobId));
  if (!res.ok) throw new Error(`Walrus ${res.status} for ${blobId}`);
  return (await res.json()) as EvidenceManifest;
}

export async function fetchBlobText(blobId: string): Promise<string> {
  const res = await fetch(walrusUrl(blobId));
  if (!res.ok) throw new Error(`Walrus ${res.status} for ${blobId}`);
  return res.text();
}
