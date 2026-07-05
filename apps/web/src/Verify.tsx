import { useEffect, useMemo, useState } from 'react';
import type { StatusName } from '@routeseal/shared';
import { DEFAULTS, STATUS_NAME, explorerObj, walrusUrl, short } from './config';
import { fetchCert, fetchEndpoint, type CertView, type EndpointView } from './sui';
import { StatusBadge } from './ui';
import { badgeSvg, badgeDataUri } from './badge-svg';

function currentUrlFor(certId: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('view', 'verify');
  url.searchParams.set('cert', certId);
  return url.toString();
}

export function Verify({ initialCertId, onOpenEvidence }: { initialCertId?: string; onOpenEvidence?: (ref: string) => void }) {
  const [certId, setCertId] = useState(initialCertId ?? DEFAULTS.certId);
  const [inputCertId, setInputCertId] = useState(certId);
  const [cert, setCert] = useState<CertView | null>(null);
  const [endpoint, setEndpoint] = useState<EndpointView | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'link' | 'markdown' | null>(null);

  useEffect(() => {
    let live = true;
    setError('');
    setCert(null);
    (async () => {
      try {
        const c = await fetchCert(certId);
        if (!live) return;
        setCert(c);
        const e = await fetchEndpoint(c.endpointId).catch(() => null);
        if (!live) return;
        setEndpoint(e);
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      live = false;
    };
  }, [certId]);

  const statusName: StatusName | null = cert ? STATUS_NAME[cert.status] ?? null : null;
  const shareUrl = useMemo(() => currentUrlFor(certId), [certId]);
  const svg = useMemo(() => badgeSvg(statusName ?? 'INCONCLUSIVE', statusName ? `epoch ${cert?.epoch}` : '—'), [statusName, cert]);
  const dataUri = useMemo(
    () => badgeDataUri(statusName ?? 'INCONCLUSIVE', statusName ? `epoch ${cert?.epoch}` : '—'),
    [statusName, cert],
  );
  const markdown = `[![RouteSeal](${dataUri})](${shareUrl})`;

  const copy = async (text: string, which: 'link' | 'markdown') => {
    await navigator.clipboard.writeText(text);
    setCopied(which);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="verify">
      <section className="card">
        <div className="label">Public verification — no wallet needed</div>
        <p className="muted small">
          Paste any Certificate object id to check what RouteSeal currently says about that endpoint.
          The badge below is a self-contained snapshot (a data: image) — safe to embed in a README or
          status page, but it's a point-in-time proof, not a live feed. Re-open this page to refresh it.
        </p>
        <div className="row gap" style={{ marginTop: 8 }}>
          <input
            className="mono"
            style={{ flex: 1, minWidth: 0 }}
            value={inputCertId}
            onChange={(e) => setInputCertId(e.target.value)}
            placeholder="0x… certificate object id"
          />
          <button onClick={() => setCertId(inputCertId.trim())}>Check</button>
        </div>
      </section>

      {error && <div className="error">Failed to load certificate: {error}</div>}

      {cert && !error && (
        <>
          <section className="card">
            <div className="row between">
              <div>
                <div className="label">Endpoint</div>
                <div className="big">{endpoint?.alias ?? short(cert.endpointId)}</div>
                <div className="muted small">{endpoint?.claimedProfile}</div>
              </div>
              <div className="right">
                <div className="label">Certificate says</div>
                <div className="big"><StatusBadge status={cert.status} /></div>
                <div className="muted small">epoch {cert.epoch}</div>
              </div>
            </div>
            <div className="row links">
              <a href={explorerObj(certId)} target="_blank" rel="noreferrer">certificate {short(certId)}</a>
              <a href={explorerObj(cert.endpointId)} target="_blank" rel="noreferrer">endpoint {short(cert.endpointId)}</a>
              {cert.evidenceRef &&
                (onOpenEvidence ? (
                  <button className="link" onClick={() => onOpenEvidence(cert.evidenceRef)}>view evidence ↗ {short(cert.evidenceRef)}</button>
                ) : (
                  <a href={walrusUrl(cert.evidenceRef)} target="_blank" rel="noreferrer">view evidence ↗ {short(cert.evidenceRef)}</a>
                ))}
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>
              valid until {new Date(cert.validUntilMs).toLocaleString()}
              {Date.now() > cert.validUntilMs && cert.status !== 3 ? ' — past expiry (a keeper hasn\'t flipped it to EXPIRED yet)' : ''}
            </div>
          </section>

          <section className="card">
            <div className="label">Shareable badge</div>
            <div style={{ margin: '8px 0' }} dangerouslySetInnerHTML={{ __html: svg }} />
            <div className="row gap">
              <button onClick={() => copy(shareUrl, 'link')}>{copied === 'link' ? 'Copied ✓' : 'Copy link'}</button>
              <button onClick={() => copy(markdown, 'markdown')}>{copied === 'markdown' ? 'Copied ✓' : 'Copy markdown embed'}</button>
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>
              Anyone opening the copied link re-fetches this certificate live from Sui — they don't have to trust
              this snapshot, they can re-check it.
            </div>
          </section>
        </>
      )}
    </div>
  );
}
