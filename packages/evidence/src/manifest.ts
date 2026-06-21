import type { AuditScore, EvidenceFileRef, EvidenceManifest } from '@routeseal/shared';
import { sha256Hex } from '@routeseal/shared';

export interface BuildManifestInput {
  auditId: string;
  endpointId: string;
  epoch: number;
  policyHash: string;
  probePackHash: string;
  evaluatorHash: string;
  createdAtMs: number;
  report: AuditScore;
  files: { name: string; data: Uint8Array }[];
}

/**
 * Build an EvidenceManifest from raw audit inputs. For each file we compute the
 * sha256 (hex) over its bytes and the byte length, producing EvidenceFileRef[]
 * with blobId initially '' (filled in after upload by attachBlobIds).
 *
 * Pure and deterministic given inputs — no Date.now()/Math.random().
 */
export function buildManifest(
  input: BuildManifestInput,
  storage: EvidenceManifest['storage'],
): EvidenceManifest {
  const files: EvidenceFileRef[] = input.files.map((f) => ({
    name: f.name,
    blobId: '',
    sha256: sha256Hex(f.data),
    bytes: f.data.byteLength,
  }));

  return {
    auditId: input.auditId,
    endpointId: input.endpointId,
    epoch: input.epoch,
    policyHash: input.policyHash,
    probePackHash: input.probePackHash,
    evaluatorHash: input.evaluatorHash,
    createdAtMs: input.createdAtMs,
    storage: { kind: storage.kind, ...(storage.quiltId !== undefined ? { quiltId: storage.quiltId } : {}) },
    files,
    report: input.report,
  };
}

/**
 * Return a COPY of the manifest with each file's blobId set from ids[name].
 * Does not mutate the input. Files without an entry in `ids` keep their
 * existing blobId.
 */
export function attachBlobIds(
  manifest: EvidenceManifest,
  ids: Record<string, string>,
): EvidenceManifest {
  return {
    ...manifest,
    storage: { ...manifest.storage },
    files: manifest.files.map((f) => ({
      ...f,
      blobId: Object.prototype.hasOwnProperty.call(ids, f.name) ? ids[f.name]! : f.blobId,
    })),
    report: manifest.report,
  };
}
