import { useEffect, useState } from 'react';
import { DEFAULTS, explorerObj, explorerTx, short } from './config';
import {
  fetchHistory,
  fetchCert,
  fetchSla,
  fetchEndpoint,
  type ChainHistory,
  type CertView,
  type SlaView,
  type EndpointView,
} from './sui';
import { StatusBadge, suiAmount } from './ui';

export function Overview({ onOpenEvidence }: { onOpenEvidence: (ref: string) => void }) {
  const [history, setHistory] = useState<ChainHistory | null>(null);
  const [cert, setCert] = useState<CertView | null>(null);
  const [sla, setSla] = useState<SlaView | null>(null);
  const [endpoint, setEndpoint] = useState<EndpointView | null>(null);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [h, c, s, e] = await Promise.all([
          fetchHistory(),
          fetchCert(DEFAULTS.certId).catch(() => null),
          fetchSla(DEFAULTS.slaId).catch(() => null),
          fetchEndpoint(DEFAULTS.endpointId).catch(() => null),
        ]);
        if (!live) return;
        setHistory(h);
        setCert(c);
        setSla(s);
        setEndpoint(e);
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  if (error) return <div className="error">Failed to load chain data: {error}</div>;
  if (!history) return <div className="loading">Reading Sui testnet…</div>;

  const settledEpochs = new Set(history.settlements.map((s) => s.epoch));

  return (
    <div className="overview">
      <section className="card endpoint">
        <div className="row between">
          <div>
            <div className="label">Audited endpoint</div>
            <div className="big">{endpoint?.alias ?? 'gpt-4o-mini-relay'}</div>
            <div className="muted small">{endpoint?.claimedProfile}</div>
          </div>
          <div className="right">
            <div className="label">Current certificate</div>
            <div className="big">{cert ? <StatusBadge status={cert.status} /> : <span className="badge muted">—</span>}</div>
            <div className="muted small">epoch {cert?.epoch ?? '—'}</div>
          </div>
        </div>
        <div className="row links">
          <a href={explorerObj(DEFAULTS.endpointId)} target="_blank" rel="noreferrer">endpoint {short(DEFAULTS.endpointId)}</a>
          <a href={explorerObj(DEFAULTS.certId)} target="_blank" rel="noreferrer">certificate {short(DEFAULTS.certId)}</a>
        </div>
      </section>

      <section className="card sla">
        <div className="label">ProofSLA escrow</div>
        {sla ? (
          <div className="row between">
            <div><div className="muted small">price / epoch</div><div className="med">{suiAmount(sla.pricePerEpoch)}</div></div>
            <div><div className="muted small">remaining funds</div><div className="med">{suiAmount(sla.funds)}</div></div>
            <div><div className="muted small">last settled epoch</div><div className="med">{sla.lastSettledEpoch}</div></div>
            <div><div className="muted small">provider</div><div className="med mono">{short(sla.provider)}</div></div>
          </div>
        ) : (
          <div className="muted">SLA object not found.</div>
        )}
      </section>

      <section>
        <h2>Audit history <span className="muted small">(on-chain AuditPublished events)</span></h2>
        <div className="timeline">
          {history.audits.length === 0 && <div className="muted">No audits found for this package yet.</div>}
          {history.audits.map((a) => {
            const paid = a.status === 0 && settledEpochs.has(a.epoch);
            const held = a.status !== 0;
            return (
              <div key={a.txDigest} className={`audit ${a.status === 0 ? 'ok' : 'bad'}`}>
                <div className="row between">
                  <div className="row gap">
                    <span className="epoch">epoch {a.epoch}</span>
                    <StatusBadge status={a.status} />
                  </div>
                  <span className={paid ? 'pay ok' : held ? 'pay bad' : 'pay muted'}>
                    {paid ? '✓ payment released' : held ? '✗ payment held' : 'pending settle'}
                  </span>
                </div>
                <div className="row between small">
                  <button className="link" onClick={() => onOpenEvidence(a.evidenceRef)}>view evidence ↗ {short(a.evidenceRef)}</button>
                  <a href={explorerTx(a.txDigest)} target="_blank" rel="noreferrer">publish tx</a>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
