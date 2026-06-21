import { useState } from 'react';
import { PACKAGE_ID, short, explorerObj } from './config';
import { Overview } from './Overview';
import { EvidenceViewer } from './EvidenceViewer';

export function App() {
  const [tab, setTab] = useState<'overview' | 'evidence'>('overview');
  const [evidenceRef, setEvidenceRef] = useState<string>('');

  const openEvidence = (ref: string) => {
    setEvidenceRef(ref);
    setTab('evidence');
  };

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
      </nav>

      <main>
        {tab === 'overview' ? <Overview onOpenEvidence={openEvidence} /> : <EvidenceViewer initialRef={evidenceRef} />}
      </main>

      <footer>
        <span>The endpoint kept the model name. The certificate changed. The payment stopped.</span>
      </footer>
    </div>
  );
}
