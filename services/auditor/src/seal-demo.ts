/**
 * Live demonstration: encrypt tomorrow's probe pack with Seal before the audit runs, commit
 * its hash on-chain, upload the ciphertext to Walrus, then decrypt it back — gated on-chain by
 * `seal_approve`, which only lets the SLA's designated auditor (an AuditorCap holder) through.
 *
 * This proves the test content was fixed in advance and unreadable by anyone else, while the
 * public commitment (the plaintext hash) lets any observer later verify nothing was swapped.
 */
import { PROBE_PACK } from '@routeseal/probes';
import { hashObject } from '@routeseal/shared';
import { WalrusHttpClient } from '@routeseal/evidence';
import {
  makeSealClient,
  sealEncryptProbePack,
  sealDecryptProbePack,
  buildSealApproveTxBytes,
  makeAuditorSessionKey,
} from '@routeseal/seal-guard';
import { PACKAGE_ID, MODULE, AUDITOR_CAP, DEPLOYER, loadState, walrusUrl } from './config';
import { client, loadKeypair } from './sui';
import { commitAudit } from './chain';
import { POLICY_HASH, EVALUATOR_HASH } from './policy';

const line = () => console.log('─'.repeat(72));

export async function runSealDemo(seed: number): Promise<void> {
  const state = loadState();
  if (!state) throw new Error('run `setup` or `demo` first — seal-demo commits against an existing endpoint');

  console.log('\n=== RouteSeal: Seal-encrypted probe pack (pre-commit, decrypt gated on-chain) ===\n');

  const kp = loadKeypair(DEPLOYER); // DEPLOYER holds AUDITOR_CAP in this demo deployment
  const sealClient = makeSealClient(client);
  const id = new TextEncoder().encode(`${state.endpointId}-seal-demo-seed${seed}`);

  line();
  console.log('▶ encrypting the next probe pack with Seal (unreadable without the AuditorCap) …');
  const sealed = await sealEncryptProbePack(sealClient, PACKAGE_ID, id, PROBE_PACK);
  console.log(`  probePackHash (plaintext commitment) = ${sealed.probePackHash}`);
  console.log(`  identity (hex)                       = ${sealed.idHex}`);
  console.log(`  ciphertext                           = ${sealed.ciphertext.byteLength} bytes`);

  console.log('▶ uploading ciphertext to Walrus …');
  const walrus = new WalrusHttpClient();
  const { blobId } = await walrus.putBlob(sealed.ciphertext, 5);
  console.log(`  blobId = ${blobId}`);
  console.log(`  view   = ${walrusUrl(blobId)}`);

  console.log('▶ commit_audit  (hash commitment recorded on-chain BEFORE anyone can read the pack) …');
  const epoch = 900 + seed; // reserved epoch range for this standalone demo, distinct from the 2-epoch reversal demo
  const commit = await commitAudit(kp, state.endpointId, POLICY_HASH, sealed.probePackHash, EVALUATOR_HASH, epoch);
  console.log(`  tx = ${commit.digest}`);

  line();
  console.log('▶ decrypting — this ONLY works because we hold the AuditorCap …');
  const ciphertextBack = await walrus.getBlob(blobId);
  const sessionKey = await makeAuditorSessionKey({
    suiClient: client,
    packageId: PACKAGE_ID,
    auditorAddress: DEPLOYER,
    signer: kp,
  });
  const txBytes = await buildSealApproveTxBytes({
    suiClient: client,
    packageId: PACKAGE_ID,
    moduleName: MODULE,
    id,
    auditorCapId: AUDITOR_CAP,
  });
  const decrypted = await sealDecryptProbePack(sealClient, ciphertextBack, sessionKey, txBytes, sealed.probePackHash);
  const rehash = hashObject(decrypted);
  const ok = rehash === sealed.probePackHash;

  console.log(`  decrypted probes = ${decrypted.probes.length}`);
  console.log(`  re-hash matches pre-commit hash = ${ok ? '✓ yes' : '✗ NO'}`);
  line();
  console.log(
    ok
      ? 'Committed in advance, unreadable until now, verified byte-for-byte on decrypt.'
      : 'MISMATCH — investigate before trusting this run.',
  );
  line();
  if (!ok) process.exitCode = 1;
}
