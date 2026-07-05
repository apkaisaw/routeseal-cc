import { useState } from 'react';
import { PACKAGE_ID, short, explorerObj } from './config';
import { Overview } from './Overview';
import { EvidenceViewer } from './EvidenceViewer';
import { Verify } from './Verify';

const params = new URLSearchParams(window.location.search);
const standaloneVerify = params.get('view') === 'verify';

export function App() {
  const [tab, setTab] = useState<'overview' | 'evidence' | 'verify'>('overview');
  const [evidenceRef, setEvidenceRef] = useState<string>('');

  const openEvidence = (ref: string) => {
    setEvidenceRef(ref);
    setTab('evidence');
  };

  // A bare `?view=verify&cert=0x...` link renders just the verify card — no header/tabs/wallet —
  // so it's safe to share or embed (e.g. in an iframe) without pulling in the whole app shell.
  if (standaloneVerify) {
    return (
      <div className="app standalone">
        <Verify initialCertId={params.get('cert') ?? undefined} />
      </div>
    );
  }

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">◆</span>
          <div>
            <h1>RouteSeal</h1>
            <p className="tagline">Continuous assurance for AI endpoints — proof on Sui, evidence on Walrus.</p>
          </div>
        </div>
        <a className="pkg" href={explorerObj(PACKAGE_ID)} target="_blank" rel="noreferrer">
          testnet · {short(PACKAGE_ID)}
        </a>
      </header>

      <nav className="tabs">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>
          Endpoint Overview
        </button>
        <button className={tab === 'evidence' ? 'active' : ''} onClick={() => setTab('evidence')}>
          Evidence Viewer
        </button>
        <button className={tab === 'verify' ? 'active' : ''} onClick={() => setTab('verify')}>
          Public Verify
        </button>
      </nav>

      <main>
        {tab === 'overview' && <Overview onOpenEvidence={openEvidence} />}
        {tab === 'evidence' && <EvidenceViewer initialRef={evidenceRef} />}
        {tab === 'verify' && <Verify onOpenEvidence={openEvidence} />}
      </main>

      <footer>
        <span>The endpoint kept the model name. The certificate changed. The payment stopped.</span>
      </footer>
    </div>
  );
}
