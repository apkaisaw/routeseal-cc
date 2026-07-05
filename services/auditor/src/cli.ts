import { statusCode, statusName, type RelayMode } from '@routeseal/shared';
import {
  BUYER,
  PROVIDER,
  PRICE_PER_EPOCH,
  SLA_FUNDING,
  loadState,
  saveState,
  explorerTx,
  explorerObj,
  walrusUrl,
  type DeploymentState,
} from './config';
import { loadKeypair } from './sui';
import { POLICY_HASH, PROBE_PACK_HASH, EVALUATOR_HASH } from './policy';
import { runAudit } from './pipeline';
import { uploadEvidence } from './evidence-upload';
import { registerEndpoint, createSla, publishAudit, settleEpoch, readCertificate, readSla, expireCertificate } from './chain';
import { runSealDemo } from './seal-demo';

const ABORTS: Record<number, string> = {
  0: 'ENotVerified', 1: 'EPolicyMismatch', 2: 'EEndpointMismatch', 3: 'EExpired',
  4: 'EAlreadySettled', 5: 'EInsufficientFunds', 6: 'EWrongAuditor', 7: 'ENotBuyer',
};

const SUI = (mist: bigint | number) => (Number(mist) / 1e9).toFixed(3) + ' SUI';
const line = () => console.log('─'.repeat(72));

async function cmdSetup(): Promise<DeploymentState> {
  const kp = loadKeypair(BUYER);
  console.log('▶ register_endpoint …');
  const alias = 'gpt-4o-mini-relay';
  const reg = await registerEndpoint(kp, alias, JSON.stringify({ model: alias, sla: 'capability>=85, context>=85' }));
  console.log(`  endpoint  ${reg.endpointId}`);
  console.log(`  cert      ${reg.certId}`);
  console.log(`  tx        ${explorerTx(reg.digest)}`);

  console.log(`▶ create_sla  (price ${SUI(PRICE_PER_EPOCH)}/epoch, funded ${SUI(SLA_FUNDING)}) …`);
  const sla = await createSla(kp, reg.endpointId, POLICY_HASH, PROVIDER, BUYER, PRICE_PER_EPOCH, SLA_FUNDING);
  console.log(`  sla       ${sla.slaId}`);
  console.log(`  tx        ${explorerTx(sla.digest)}`);

  const state: DeploymentState = { endpointId: reg.endpointId, certId: reg.certId, slaId: sla.slaId, alias, createdAtMs: Date.now() };
  saveState(state);
  return state;
}

async function runEpoch(state: DeploymentState, mode: RelayMode, epoch: number, seed: number): Promise<void> {
  const kp = loadKeypair(BUYER);
  line();
  console.log(`EPOCH ${epoch}  —  relay mode = ${mode}  (seed ${seed})`);
  line();

  console.log('▶ audit  (reference = HONEST relay, target = ' + mode + ' relay) …');
  const run = runAudit(mode, seed);
  const s = run.score;
  console.log(`  capability ${s.capability_parity.toFixed(0)}  context ${s.context_integrity.toFixed(0)}  op ${s.operational_reliability.toFixed(0)}  err ${(s.error_rate * 100).toFixed(0)}%`);
  console.log(`  gates: ${s.hard_gates.map((g) => `${g.name}=${g.passed ? '✓' : '✗'}`).join('  ')}`);
  console.log(`  → composite ${s.composite}  STATUS ${s.status}`);

  console.log('▶ evidence → Walrus …');
  // Deterministic logical timestamp so identical (seed, epoch) → identical manifest bytes
  // → identical content-addressed blobId (re-runs dedup on Walrus). Real expiry is wall-clock below.
  const createdAtMs = 1_700_000_000_000 + seed * 1000 + epoch;
  const up = await uploadEvidence(
    { auditId: `${state.endpointId.slice(0, 10)}-e${epoch}`, endpointId: state.endpointId, epoch, policyHash: POLICY_HASH, probePackHash: PROBE_PACK_HASH, evaluatorHash: EVALUATOR_HASH, createdAtMs },
    s,
    run.files,
  );
  console.log(`  storage   ${up.storageKind}   files ${run.files.length}`);
  console.log(`  evidence  ${up.evidenceRef}`);
  console.log(`  view      ${walrusUrl(up.evidenceRef)}`);
  if (up.storageKind !== 'walrus') {
    throw new Error(
      `refusing to publish: evidence storage is "${up.storageKind}", not fully on Walrus — ` +
        `the on-chain evidence_ref would point at bytes no relying party can fetch.`,
    );
  }

  console.log('▶ publish_audit  (Certificate ← ' + s.status + ') …');
  const validUntilMs = Date.now() + 60 * 60 * 1000;
  const pub = await publishAudit(kp, state.certId, state.endpointId, epoch, statusCode(s.status), up.evidenceRef, POLICY_HASH, EVALUATOR_HASH, validUntilMs);
  console.log(`  auditEpoch ${pub.auditEpochId}`);
  console.log(`  tx         ${explorerTx(pub.digest)}`);

  console.log('▶ settle_epoch  (ProofSLA) …');
  const settle = await settleEpoch(kp, state.slaId, state.certId);
  if (settle.status === 'success') {
    console.log(`  ✓ SETTLED — ${SUI(PRICE_PER_EPOCH)} released to provider`);
    console.log(`  tx         ${explorerTx(settle.digest)}`);
  } else {
    const name = settle.abortCode !== null ? ABORTS[settle.abortCode] ?? `code ${settle.abortCode}` : 'unknown';
    console.log(`  ✗ PAYMENT HELD — settle aborted (${name}). Funds stay in escrow.`);
    if (settle.digest) console.log(`  tx         ${explorerTx(settle.digest)}  (on-chain rejection)`);
  }
}

/** Zero-network deterministic fallback: run the audit offchain for both modes and print scorecards.
 *  Proves the core scoring loop with no Sui / Walrus dependency (demo safety net). */
function cmdOffline(seed: number): void {
  console.log(`\n=== RouteSeal offline audit (seed ${seed}, no network) ===\n`);
  for (const mode of ['HONEST', 'MIXED', 'TRUNCATED'] as RelayMode[]) {
    const r = runAudit(mode, seed);
    const s = r.score;
    line();
    console.log(`relay mode = ${mode}`);
    console.log(`  capability ${s.capability_parity.toFixed(0)}  context ${s.context_integrity.toFixed(0)}  op ${s.operational_reliability.toFixed(0)}  err ${(s.error_rate * 100).toFixed(0)}%`);
    console.log(`  gates: ${s.hard_gates.map((g) => `${g.name}=${g.passed ? '✓' : '✗'}`).join('  ')}`);
    console.log(`  → composite ${s.composite}  STATUS ${s.status}`);
  }
  line();
}

async function cmdStatus(): Promise<void> {
  const state = loadState();
  if (!state) return console.log('no deployment state — run `setup` or `demo` first.');
  const cert = await readCertificate(state.certId);
  const sla = await readSla(state.slaId);
  console.log(`endpoint ${state.endpointId}  (${explorerObj(state.endpointId)})`);
  console.log(`cert     status=${statusName(cert.status)} epoch=${cert.epoch} evidence=${cert.evidenceRef}`);
  console.log(`sla      lastSettledEpoch=${sla.lastSettledEpoch} funds=${SUI(BigInt(sla.funds))} provider=${sla.provider}`);
}

/** Permissionless keeper: flip a stale certificate to EXPIRED once its validity window has passed.
 *  Intended to be run on a schedule (cron) against long-lived endpoints; safe to call repeatedly. */
async function cmdExpire(certId?: string): Promise<void> {
  const state = loadState();
  const target = certId ?? state?.certId;
  if (!target) throw new Error('no certId given and no saved deployment state — run `setup` first or pass one explicitly');

  const before = await readCertificate(target);
  console.log(`cert ${target}  status=${statusName(before.status)}  validUntilMs=${before.validUntilMs}`);
  if (before.status === statusCode('EXPIRED')) {
    console.log('already EXPIRED — nothing to do.');
    return;
  }
  if (Date.now() <= before.validUntilMs) {
    console.log(`not yet expired (now=${Date.now()} <= validUntilMs=${before.validUntilMs}) — skipping.`);
    return;
  }

  const kp = loadKeypair(BUYER);
  const r = await expireCertificate(kp, target);
  if (r.status === 'success') {
    console.log(`✓ expired — tx ${explorerTx(r.digest)}`);
  } else {
    console.log(`✗ expire_certificate aborted (code ${r.abortCode})`);
  }
}

async function cmdDemo(seed: number): Promise<void> {
  console.log('\n=== RouteSeal demo: same endpoint, two epochs, the certificate decides payment ===\n');
  const state = await cmdSetup();
  await runEpoch(state, 'HONEST', 1, seed);
  await runEpoch(state, 'MIXED', 2, seed);
  line();
  console.log('The endpoint kept the model name. The certificate changed. The payment stopped.');
  line();
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'setup') {
    await cmdSetup();
  } else if (cmd === 'audit') {
    const state = loadState();
    if (!state) throw new Error('run `setup` first');
    const mode = (rest[0] ?? 'HONEST') as RelayMode;
    const epoch = Number(rest[1] ?? '1');
    const seed = Number(rest[2] ?? '42');
    await runEpoch(state, mode, epoch, seed);
  } else if (cmd === 'status') {
    await cmdStatus();
  } else if (cmd === 'offline') {
    cmdOffline(Number(rest[0] ?? '42'));
  } else if (cmd === 'demo') {
    await cmdDemo(Number(rest[0] ?? '42'));
  } else if (cmd === 'expire') {
    await cmdExpire(rest[0]);
  } else if (cmd === 'seal-demo') {
    await runSealDemo(Number(rest[0] ?? '42'));
  } else {
    console.log('usage: cli.ts <setup | audit MODE EPOCH [seed] | demo [seed] | offline [seed] | status | expire [certId] | seal-demo [seed]>');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
