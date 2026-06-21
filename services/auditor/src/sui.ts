import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fromBase64 } from '@mysten/sui/utils';
import { SuiClient, getFullnodeUrl } from '@mysten/sui/client';
import type { SuiTransactionBlockResponse } from '@mysten/sui/client';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { NETWORK } from './config';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const isTransient = (msg: string) =>
  /unavailable for consumption|needs to be rebuilt|reserved for another transaction|equivocat|-32002|not available for/i.test(msg);

export const client = new SuiClient({ url: getFullnodeUrl(NETWORK) });

/** Explicit budget so settle_epoch on a DEGRADED cert submits + aborts ON-CHAIN (real failed tx)
 *  instead of failing during the SDK's gas dry-run. Cap only; actual gas charged is the real cost. */
const GAS_BUDGET = 100_000_000n;

/** Load the Ed25519 keypair for `addr` from the local Sui keystore (never leaves this machine). */
export function loadKeypair(addr: string): Ed25519Keypair {
  const ksPath = join(homedir(), '.sui', 'sui_config', 'sui.keystore');
  const keys = JSON.parse(readFileSync(ksPath, 'utf8')) as string[];
  for (const b64 of keys) {
    const raw = fromBase64(b64); // [flag, ...32 secret]
    if (raw[0] !== 0x00) continue; // 0x00 = ed25519
    const kp = Ed25519Keypair.fromSecretKey(raw.slice(1));
    if (kp.getPublicKey().toSuiAddress() === addr) return kp;
  }
  throw new Error(`no ed25519 key for ${addr} in ${ksPath}`);
}

export interface ExecResult {
  digest: string;
  status: 'success' | 'failure';
  abortCode: number | null;
  res: SuiTransactionBlockResponse;
}

/** Build (fresh each attempt) + sign + execute, waiting for finality. Does NOT throw on Move abort —
 *  returns status/abortCode. Retries transient gas-object-version races by rebuilding the tx. */
export async function exec(build: () => Transaction, kp: Ed25519Keypair): Promise<ExecResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const tx = build();
    tx.setGasBudget(GAS_BUDGET);
    try {
      const res = await client.signAndExecuteTransaction({
        transaction: tx,
        signer: kp,
        options: { showEffects: true, showObjectChanges: true, showEvents: true },
      });
      await client.waitForTransaction({ digest: res.digest });
      const status = res.effects?.status?.status === 'success' ? 'success' : 'failure';
      const abortCode = status === 'failure' ? parseAbort(res.effects?.status?.error ?? '') : null;
      return { digest: res.digest, status, abortCode, res };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const code = parseAbort(msg);
      if (code !== null) return { digest: '', status: 'failure', abortCode: code, res: {} as SuiTransactionBlockResponse };
      if (isTransient(msg) && attempt < 4) {
        lastErr = e;
        await sleep(1500 * (attempt + 1));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

/** Execute and throw if it did not succeed (for the setup/publish calls that must land). */
export async function execStrict(build: () => Transaction, kp: Ed25519Keypair): Promise<ExecResult> {
  const r = await exec(build, kp);
  if (r.status !== 'success') {
    throw new Error(`tx failed (abortCode=${r.abortCode}) digest=${r.digest} ${r.res.effects?.status?.error ?? ''}`);
  }
  return r;
}

/** Parse the Move abort code from an error/effects string (handles nested MoveLocation{...} commas). */
export function parseAbort(msg: string): number | null {
  const m = msg.match(/,\s*(\d+)\)\s+in command/) ?? msg.match(/sub status (\d+)/);
  return m ? Number(m[1]) : null;
}

/** Find the id of a created object whose type ends with `::Suffix`. */
export function createdId(res: SuiTransactionBlockResponse, suffix: string): string {
  const changes = res.objectChanges ?? [];
  for (const c of changes) {
    if (c.type === 'created' && c.objectType.endsWith(suffix)) return c.objectId;
  }
  throw new Error(`no created object ::${suffix} in tx ${res.digest}`);
}

/** Hex (no 0x) → number[] for tx.pure.vector('u8', ...). */
export function hexToU8(hex: string): number[] {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out: number[] = [];
  for (let i = 0; i < h.length; i += 2) out.push(parseInt(h.slice(i, i + 2), 16));
  return out;
}

export function utf8ToU8(s: string): number[] {
  return Array.from(new TextEncoder().encode(s));
}
