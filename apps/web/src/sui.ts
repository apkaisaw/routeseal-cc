import { SuiClient, getFullnodeUrl } from '@mysten/sui/client';
import { PACKAGE_ID, MODULE, NETWORK } from './config';

export const client = new SuiClient({ url: getFullnodeUrl(NETWORK as 'testnet') });

export interface AuditPublishedEvent {
  status: number;
  epoch: number;
  evidenceRef: string;
  txDigest: string;
  timestampMs: number;
}

export interface SettledEvent {
  epoch: number;
  amount: string; // MIST
  txDigest: string;
  timestampMs: number;
}

export interface ChainHistory {
  audits: AuditPublishedEvent[];
  settlements: SettledEvent[];
}

type EventLike = {
  type: string;
  parsedJson?: unknown;
  id: { txDigest: string };
  timestampMs?: string | null;
};

/** Pull this module's event history (newest first). */
export async function fetchHistory(): Promise<ChainHistory> {
  const res = await client.queryEvents({
    query: { MoveModule: { package: PACKAGE_ID, module: MODULE } },
    order: 'descending',
    limit: 50,
  });

  const audits: AuditPublishedEvent[] = [];
  const settlements: SettledEvent[] = [];

  for (const ev of res.data as EventLike[]) {
    const j = (ev.parsedJson ?? {}) as Record<string, unknown>;
    const ts = ev.timestampMs ? Number(ev.timestampMs) : 0;
    if (ev.type.endsWith('::AuditPublished')) {
      audits.push({
        status: Number(j.status),
        epoch: Number(j.epoch),
        evidenceRef: String(j.evidence_ref ?? ''),
        txDigest: ev.id.txDigest,
        timestampMs: ts,
      });
    } else if (ev.type.endsWith('::Settled')) {
      settlements.push({ epoch: Number(j.epoch), amount: String(j.amount ?? '0'), txDigest: ev.id.txDigest, timestampMs: ts });
    }
  }
  return { audits, settlements };
}

export interface CertView {
  status: number;
  epoch: number;
  validUntilMs: number;
  evidenceRef: string;
  endpointId: string;
}

export async function fetchCert(certId: string): Promise<CertView> {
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

export interface SlaView {
  lastSettledEpoch: number;
  funds: string;
  pricePerEpoch: string;
  provider: string;
  buyer: string;
}

export async function fetchSla(slaId: string): Promise<SlaView> {
  const obj = await client.getObject({ id: slaId, options: { showContent: true } });
  const f = (obj.data?.content as { fields: Record<string, unknown> } | undefined)?.fields ?? {};
  return {
    lastSettledEpoch: Number(f.last_settled_epoch),
    funds: String(f.funds ?? '0'),
    pricePerEpoch: String(f.price_per_epoch ?? '0'),
    provider: String(f.provider ?? ''),
    buyer: String(f.buyer ?? ''),
  };
}

export interface EndpointView {
  alias: string;
  claimedProfile: string;
  owner: string;
}

export async function fetchEndpoint(endpointId: string): Promise<EndpointView> {
  const obj = await client.getObject({ id: endpointId, options: { showContent: true } });
  const f = (obj.data?.content as { fields: Record<string, unknown> } | undefined)?.fields ?? {};
  return { alias: String(f.alias ?? ''), claimedProfile: String(f.claimed_profile ?? ''), owner: String(f.owner ?? '') };
}
