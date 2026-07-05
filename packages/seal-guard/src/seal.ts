import { SealClient, SessionKey } from '@mysten/seal';
import type { SuiClient } from '@mysten/sui/client';
import { Transaction } from '@mysten/sui/transactions';
import { fromHex, toHex } from '@mysten/sui/utils';
import type { Signer } from '@mysten/sui/cryptography';
import { TESTNET_KEY_SERVERS, TESTNET_THRESHOLD } from './config.js';

export function makeSealClient(suiClient: SuiClient, keyServers: readonly string[] = TESTNET_KEY_SERVERS): SealClient {
  return new SealClient({
    suiClient,
    serverConfigs: keyServers.map((objectId) => ({ objectId, weight: 1 })),
    verifyKeyServers: true,
  });
}

export interface SealEncryptResult {
  ciphertext: Uint8Array;
  /** 256-bit symmetric backup key; NOT persisted anywhere in this repo. */
  backupKey: Uint8Array;
  /** Hex-encoded identity (inner id, without the packageId prefix) used to encrypt. */
  idHex: string;
}

/** Encrypt bytes under `packageId`'s identity namespace; only `seal_approve` callers in that package can later decrypt. */
export async function sealEncryptBytes(
  client: SealClient,
  packageId: string,
  id: Uint8Array,
  data: Uint8Array,
  threshold: number = TESTNET_THRESHOLD,
): Promise<SealEncryptResult> {
  const idHex = toHex(id);
  const { encryptedObject, key } = await client.encrypt({ threshold, packageId, id: idHex, data });
  return { ciphertext: encryptedObject, backupKey: key, idHex };
}

/** Build the serialized PTB (transaction-kind bytes) that calls `seal_approve(id, cap)` for the decrypt policy check. */
export async function buildSealApproveTxBytes(opts: {
  suiClient: SuiClient;
  packageId: string;
  moduleName: string;
  id: Uint8Array;
  auditorCapId: string;
}): Promise<Uint8Array> {
  const tx = new Transaction();
  tx.moveCall({
    target: `${opts.packageId}::${opts.moduleName}::seal_approve`,
    arguments: [tx.pure.vector('u8', Array.from(opts.id)), tx.object(opts.auditorCapId)],
  });
  return tx.build({ client: opts.suiClient, onlyTransactionKind: true });
}

/** Create a session key backed by a plain Ed25519 keypair (no browser wallet needed). */
export async function makeAuditorSessionKey(opts: {
  suiClient: SuiClient;
  packageId: string;
  auditorAddress: string;
  signer: Signer;
  ttlMin?: number;
}): Promise<SessionKey> {
  return SessionKey.create({
    address: opts.auditorAddress,
    packageId: opts.packageId,
    ttlMin: opts.ttlMin ?? 10,
    signer: opts.signer,
    suiClient: opts.suiClient,
  });
}

/** Decrypt ciphertext produced by `sealEncryptBytes`, given a session key and the `seal_approve` PTB bytes. */
export async function sealDecryptBytes(
  client: SealClient,
  ciphertext: Uint8Array,
  sessionKey: SessionKey,
  txBytes: Uint8Array,
): Promise<Uint8Array> {
  return client.decrypt({ data: ciphertext, sessionKey, txBytes });
}

export { fromHex, toHex };
