import type { SealClient } from '@mysten/seal';
import type { SessionKey } from '@mysten/seal';
import type { ProbePack } from '@routeseal/shared';
import { hashObject } from '@routeseal/shared';
import { sealEncryptBytes, sealDecryptBytes, type SealEncryptResult } from './seal.js';

const te = new TextEncoder();
const td = new TextDecoder();

export interface SealedProbePack extends SealEncryptResult {
  /** sha256 commitment of the PLAINTEXT pack — this is what gets recorded on-chain before the audit runs. */
  probePackHash: string;
}

/** Seal-encrypt a not-yet-run probe pack. `id` should uniquely name this (endpoint, epoch). */
export async function sealEncryptProbePack(
  client: SealClient,
  packageId: string,
  id: Uint8Array,
  pack: ProbePack,
): Promise<SealedProbePack> {
  const plaintext = te.encode(JSON.stringify(pack));
  const result = await sealEncryptBytes(client, packageId, id, plaintext);
  return { ...result, probePackHash: hashObject(pack) };
}

/** Decrypt a sealed probe pack and verify it matches the pre-committed hash. */
export async function sealDecryptProbePack(
  client: SealClient,
  ciphertext: Uint8Array,
  sessionKey: SessionKey,
  txBytes: Uint8Array,
  expectedHash: string,
): Promise<ProbePack> {
  const plaintext = await sealDecryptBytes(client, ciphertext, sessionKey, txBytes);
  const pack = JSON.parse(td.decode(plaintext)) as ProbePack;
  const actualHash = hashObject(pack);
  if (actualHash !== expectedHash) {
    throw new Error(`sealDecryptProbePack: hash mismatch — decrypted content does not match the pre-committed hash (expected ${expectedHash}, got ${actualHash})`);
  }
  return pack;
}
