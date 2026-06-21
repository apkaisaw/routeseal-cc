import {
  buildManifest,
  attachBlobIds,
  WalrusHttpClient,
  MemoryWalrusStore,
} from '@routeseal/evidence';
import { canonicalJSON, type AuditScore, type EvidenceManifest, type WalrusStore } from '@routeseal/shared';
import { WALRUS_PUBLISHER, WALRUS_AGGREGATOR, WALRUS_EPOCHS } from './config';
import type { EvidenceFile } from './pipeline';

export interface UploadResult {
  evidenceRef: string; // manifest blobId — goes on-chain
  manifest: EvidenceManifest;
  storageKind: 'walrus' | 'memory' | 'mixed';
  fileBlobIds: Record<string, string>;
}

export interface UploadIds {
  auditId: string;
  endpointId: string;
  epoch: number;
  policyHash: string;
  probePackHash: string;
  evaluatorHash: string;
  createdAtMs: number;
}

/** Upload every evidence file to Walrus (testnet HTTP), fall back to an offline content-addressed
 *  store per-file if the network is unavailable, then store the manifest itself and return its ref. */
export async function uploadEvidence(ids: UploadIds, score: AuditScore, files: EvidenceFile[]): Promise<UploadResult> {
  const walrus: WalrusStore = new WalrusHttpClient({ publisher: WALRUS_PUBLISHER, aggregator: WALRUS_AGGREGATOR, epochs: WALRUS_EPOCHS });
  const memory = new MemoryWalrusStore();

  const fileBlobIds: Record<string, string> = {};
  let usedWalrus = false;
  let usedMemory = false;

  for (const f of files) {
    const id = await putWithFallback(walrus, memory, f.data, (kind) => (kind === 'walrus' ? (usedWalrus = true) : (usedMemory = true)));
    fileBlobIds[f.name] = id;
  }

  let manifest = buildManifest(
    {
      auditId: ids.auditId,
      endpointId: ids.endpointId,
      epoch: ids.epoch,
      policyHash: ids.policyHash,
      probePackHash: ids.probePackHash,
      evaluatorHash: ids.evaluatorHash,
      createdAtMs: ids.createdAtMs,
      report: score,
      files: files.map((f) => ({ name: f.name, data: f.data })),
    },
    { kind: 'blobs' },
  );
  manifest = attachBlobIds(manifest, fileBlobIds);

  const manifestBytes = new TextEncoder().encode(canonicalJSON(manifest));
  const evidenceRef = await putWithFallback(walrus, memory, manifestBytes, (kind) => (kind === 'walrus' ? (usedWalrus = true) : (usedMemory = true)));

  const storageKind: UploadResult['storageKind'] = usedWalrus && usedMemory ? 'mixed' : usedWalrus ? 'walrus' : 'memory';
  return { evidenceRef, manifest, storageKind, fileBlobIds };
}

async function putWithFallback(
  walrus: WalrusStore,
  memory: MemoryWalrusStore,
  data: Uint8Array,
  mark: (kind: 'walrus' | 'memory') => void,
): Promise<string> {
  try {
    const { blobId } = await walrus.putBlob(data, WALRUS_EPOCHS);
    mark('walrus');
    return blobId;
  } catch {
    const { blobId } = await memory.putBlob(data, WALRUS_EPOCHS);
    mark('memory');
    return blobId;
  }
}
