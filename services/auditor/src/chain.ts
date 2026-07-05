import { Transaction } from '@mysten/sui/transactions';
import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { PACKAGE_ID, MODULE, AUDITOR_CAP } from './config';
import { client, exec, execStrict, createdId, hexToU8, utf8ToU8, type ExecResult } from './sui';

const target = (fn: string) => `${PACKAGE_ID}::${MODULE}::${fn}` as const;

export interface RegisterResult {
  endpointId: string;
  certId: string;
  digest: string;
}

export async function registerEndpoint(kp: Ed25519Keypair, alias: string, claimedProfile: string): Promise<RegisterResult> {
  const r = await execStrict(() => {
    const tx = new Transaction();
    tx.moveCall({ target: target('register_endpoint'), arguments: [tx.pure.vector('u8', utf8ToU8(alias)), tx.pure.vector('u8', utf8ToU8(claimedProfile))] });
    return tx;
  }, kp);
  return { endpointId: createdId(r.res, '::EndpointRecord'), certId: createdId(r.res, '::Certificate'), digest: r.digest };
}

export async function createSla(
  kp: Ed25519Keypair,
  endpointId: string,
  policyHashHex: string,
  provider: string,
  auditor: string,
  pricePerEpoch: bigint,
  funding: bigint,
): Promise<{ slaId: string; digest: string }> {
  const r = await execStrict(() => {
    const tx = new Transaction();
    const [coin] = tx.splitCoins(tx.gas, [tx.pure.u64(funding)]);
    tx.moveCall({
      target: target('create_sla'),
      arguments: [
        coin,
        tx.pure.address(provider),
        tx.pure.id(endpointId),
        tx.pure.vector('u8', hexToU8(policyHashHex)),
        tx.pure.address(auditor),
        tx.pure.u64(pricePerEpoch),
      ],
    });
    return tx;
  }, kp);
  return { slaId: createdId(r.res, '::SLAContract'), digest: r.digest };
}

export async function publishAudit(
  kp: Ed25519Keypair,
  certId: string,
  endpointId: string,
  epoch: number,
  statusCode: number,
  evidenceRef: string,
  policyHashHex: string,
  evaluatorHashHex: string,
  validUntilMs: number,
): Promise<{ digest: string; auditEpochId: string }> {
  const r = await execStrict(() => {
    const tx = new Transaction();
    tx.moveCall({
      target: target('publish_audit'),
      arguments: [
        tx.object(AUDITOR_CAP),
        tx.object(certId),
        tx.pure.id(endpointId),
        tx.pure.u64(epoch),
        tx.pure.u8(statusCode),
        tx.pure.vector('u8', utf8ToU8(evidenceRef)),
        tx.pure.vector('u8', hexToU8(policyHashHex)),
        tx.pure.vector('u8', hexToU8(evaluatorHashHex)),
        tx.pure.u64(validUntilMs),
        tx.object.clock(),
      ],
    });
    return tx;
  }, kp);
  return { digest: r.digest, auditEpochId: createdId(r.res, '::AuditEpoch') };
}

/** settle — may abort (e.g. ENotVerified on a DEGRADED cert). Returns the raw ExecResult. */
export async function settleEpoch(kp: Ed25519Keypair, slaId: string, certId: string): Promise<ExecResult> {
  return exec(() => {
    const tx = new Transaction();
    tx.moveCall({ target: target('settle_epoch'), arguments: [tx.object(slaId), tx.object(certId), tx.object.clock()] });
    return tx;
  }, kp);
}

export async function commitAudit(
  kp: Ed25519Keypair,
  endpointId: string,
  policyHashHex: string,
  probePackHashHex: string,
  evaluatorHashHex: string,
  epoch: number,
): Promise<{ digest: string }> {
  const r = await execStrict(() => {
    const tx = new Transaction();
    tx.moveCall({
      target: target('commit_audit'),
      arguments: [
        tx.object(AUDITOR_CAP),
        tx.pure.id(endpointId),
        tx.pure.vector('u8', hexToU8(policyHashHex)),
        tx.pure.vector('u8', hexToU8(probePackHashHex)),
        tx.pure.vector('u8', hexToU8(evaluatorHashHex)),
        tx.pure.u64(epoch),
        tx.object.clock(),
      ],
    });
    return tx;
  }, kp);
  return { digest: r.digest };
}

/** Permissionless: flip a stale certificate to EXPIRED once its validity window has passed. */
export async function expireCertificate(kp: Ed25519Keypair, certId: string): Promise<ExecResult> {
  return exec(() => {
    const tx = new Transaction();
    tx.moveCall({ target: target('expire_certificate'), arguments: [tx.object(certId), tx.object.clock()] });
    return tx;
  }, kp);
}

export interface CertView {
  status: number;
  epoch: number;
  validUntilMs: number;
  evidenceRef: string;
  endpointId: string;
}

export async function readCertificate(certId: string): Promise<CertView> {
  const obj = await client.getObject({ id: certId, options: { showContent: true } });
  const f = (obj.data?.content as { fields: Record<string, unknown> } | undefined)?.fields ?? {};
  return {
    status: Number(f.status),
    epoch: Number(f.epoch),
    validUntilMs: Number(f.valid_until_ms),
    evidenceRef: String(f.evidence_ref ?? ''),
    endpointId: String(f.endpoint_id ?? ''),
  };
}

export async function readSla(slaId: string): Promise<{ lastSettledEpoch: number; funds: string; provider: string }> {
  const obj = await client.getObject({ id: slaId, options: { showContent: true } });
  const f = (obj.data?.content as { fields: Record<string, unknown> } | undefined)?.fields ?? {};
  return { lastSettledEpoch: Number(f.last_settled_epoch), funds: String(f.funds ?? '0'), provider: String(f.provider ?? '') };
}
