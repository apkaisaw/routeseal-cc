import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export const NETWORK = 'testnet' as const;
export const PACKAGE_ID = '0x3f3f89f09eba31431b10791768f36ef8e6c951924499ef4511be818519fe6875';
export const MODULE = 'route_seal';
export const AUDITOR_CAP = '0xd7b3cb7fc20f10bcee4fafacb1b9c7825f8c4e5d182170667a3b8314417a724b';
export const DEPLOYER = '0xc8ac0013ed934bddffda62301c1af9f1e72b9a7afd1aeb55d2561471a8d68bfd';
/** SLA buyer = deployer (signs everything); provider = a distinct address so payout is a real transfer. */
export const BUYER = DEPLOYER;
export const PROVIDER = '0x1af62dec3f29e89b8af696ce650d6a5cae1940b692a8b44c4fadad6402889edb';

export const WALRUS_PUBLISHER = 'https://publisher.walrus-testnet.walrus.space';
export const WALRUS_AGGREGATOR = 'https://aggregator.walrus-testnet.walrus.space';
export const WALRUS_EPOCHS = 5;

/** Demo economics (MIST). 1 SUI = 1e9 MIST. */
export const PRICE_PER_EPOCH = 10_000_000n; // 0.01 SUI
export const SLA_FUNDING = 20_000_000n; // 0.02 SUI

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '../../..');
export const EVALUATOR_SRC = resolve(REPO_ROOT, 'packages/evaluator/src/evaluate.ts');
const STATE_FILE = resolve(HERE, '..', '.deployment.json');

export interface DeploymentState {
  endpointId: string;
  certId: string;
  slaId: string;
  alias: string;
  createdAtMs: number;
}

export function loadState(): DeploymentState | null {
  if (!existsSync(STATE_FILE)) return null;
  return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as DeploymentState;
}

export function saveState(s: DeploymentState): void {
  writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

export function explorerTx(digest: string): string {
  return `https://suiscan.xyz/testnet/tx/${digest}`;
}
export function explorerObj(id: string): string {
  return `https://suiscan.xyz/testnet/object/${id}`;
}
export function walrusUrl(blobId: string): string {
  return `${WALRUS_AGGREGATOR}/v1/blobs/${blobId}`;
}
