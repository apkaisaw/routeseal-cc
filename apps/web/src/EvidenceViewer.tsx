import { useEffect, useState } from 'react';
import { DEFAULTS, walrusUrl, short } from './config';
import { fetchManifest, fetchBlobVerified, type EvidenceManifest } from './walrus';
import { StatusBadge, Gate } from './ui';

export function EvidenceViewer({ initialRef }: { initialRef: string }) {
  const [ref, setRef] = useState(initialRef || DEFAULTS.evidenceVerified);
  const [input, setInput] = useState(initialRef || DEFAULTS.evidenceVerified);
  const [manifest, setManifest] = useState<EvidenceManifest | null>(null);
  const [error, setError] = useState('');
  const [openFile, setOpenFile] = useState<string>('');
  const [fileText, setFileText] = useState<string>('');
  const [fileVerified, setFileVerified] = useState<boolean | null>(null);

  useEffect(() => {
    if (initialRef) {
      setRef(initialRef);
      setInput(initialRef);
    }
  }, [initialRef]);

  useEffect(() => {
    let live = true;
    setManifest(null);
    setError('');
    setOpenFile('');
    setFileText('');
    (async () => {
      try {
        const m = await fetchManifest(ref);
        if (live) setManifest(m);
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      live = false;
    };
  }, [ref]);

  const viewFile = async (name: string, blobId: string, expectedSha: string) => {
    setOpenFile(name);
    setFileText('loading…');
    setFileVerified(null);
    try {
      const { text, sha256 } = await fetchBlobVerified(blobId);
      setFileText(text);
      setFileVerified(sha256 === expectedSha);
    } catch (err) {
      setFileText(err instanceof Error ? err.message : String(err));
    }
  };

  const s = manifest?.report;

  return (
    <div className="evidence">
      <div className="card refbar">
        <div className="row gap">
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Walrus blobId (evidence_ref)" />
          <button onClick={() => setRef(input.trim())}>Load</button>
          <button className="ghost" onClick={() => setInput(DEFAULTS.evidenceVerified)}>VERIFIED sample</button>
          <button className="ghost" onClick={() => setInput(DEFAULTS.evidenceDegraded)}>DEGRADED sample</button>
        </div>
        <a className="small" href={walrusUrl(ref)} target="_blank" rel="noreferrer">{walrusUrl(ref)}</a>
      </div>

      {error && <div className="error">Could not read evidence from Walrus: {error}</div>}
      {!manifest && !error && <div className="loading">Fetching evidence from Walrus…</div>}

      {manifest && s && (
        <>
          <section className="card score">
            <div className="row between">
              <div>
                <div className="label">Audit report — epoch {manifest.epoch}</div>
                <div className="big">composite {s.composite} <StatusBadge status={s.status} /></div>
              </div>
              <div className="gates">{s.hard_gates.map((g) => <Gate key={g.name} name={g.name} passed={g.passed} />)}</div>
            </div>
            <div className="bars">
              <Bar label="capability parity" value={s.capability_parity} />
              <Bar label="context integrity" value={s.context_integrity} />
              <Bar label="operational reliability" value={s.operational_reliability} />
            </div>
            <div className="muted small">error rate {(s.error_rate * 100).toFixed(0)}% · {s.sample_count} probes</div>
          </section>

          <section className="card commit">
            <div className="label">Commitment (bound before the audit ran)</div>
            <Hash name="policyHash" value={manifest.policyHash} />
            <Hash name="probePackHash" value={manifest.probePackHash} />
            <Hash name="evaluatorHash" value={manifest.evaluatorHash} />
          </section>

          <section>
            <h2>Evidence files <span className="muted small">({manifest.storage.kind}, content-addressed on Walrus)</span></h2>
            <div className="files">
              {manifest.files.map((f) => (
                <div key={f.name} className="file">
                  <button className="link" onClick={() => viewFile(f.name, f.blobId, f.sha256)}>{f.name}</button>
                  <span className="muted small">{f.bytes} b · sha256 {short(f.sha256)}</span>
                </div>
              ))}
            </div>
            {openFile && (
              <div className="filebody">
                <div className="row between">
                  <strong>{openFile}</strong>
                  <span className="row gap">
                    {fileVerified !== null && (
                      <span className={fileVerified ? 'gate ok' : 'gate bad'}>
                        {fileVerified ? '✓ sha256 verified' : '✗ sha256 mismatch'}
                      </span>
                    )}
                    <button className="ghost" onClick={() => setOpenFile('')}>close</button>
                  </span>
                </div>
                <pre>{fileText}</pre>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  const ok = value >= 85;
  return (
    <div className="bar">
      <div className="row between small"><span>{label}</span><span>{value.toFixed(0)}</span></div>
      <div className="track"><div className={ok ? 'fill ok' : 'fill bad'} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} /></div>
    </div>
  );
}

function Hash({ name, value }: { name: string; value: string }) {
  return (
    <div className="row between hashrow">
      <span className="muted">{name}</span>
      <code className="mono">{value}</code>
    </div>
  );
}
