# RouteSeal — demo script (≤ 5 min)

Goal: show that an endpoint can keep its name and price while its quality silently drops, and that
RouteSeal turns that into an on-chain, evidence-backed payment decision.

## Setup (before recording)
```bash
npm install
# optional warm-up so the live numbers are on chain already:
node --import tsx services/auditor/src/cli.ts demo 42
npm run dev -w @routeseal/web      # http://localhost:5273
```
Have two things open: a terminal, and the web app.

---

## 0:00 — The problem (talk over the Overview page)
"You pay for a model by name. But the provider can quietly swap in a cheaper model, truncate your
context, or degrade under load — same name, same price, worse service, and no proof it changed."

Point at the **Endpoint Overview**: one endpoint `gpt-4o-mini-relay`, a funded **ProofSLA** escrow,
and an audit history. The certificate is the thing that decides payment.

## 0:45 — Run a live audit loop (terminal)
```bash
node --import tsx services/auditor/src/cli.ts demo 42
```
Narrate as it runs:
- **Epoch 1, HONEST relay** → every probe passes → composite **100** → Certificate **VERIFIED** →
  `settle_epoch` **releases** 0.01 SUI to the provider. Show the settle tx.
- **Epoch 2, MIXED relay** (same alias, same price) → capability collapses to **33**, the critical
  probe regresses → Certificate **DEGRADED** → `settle_epoch` **aborts (ENotVerified)**. The money
  does not move. Show the on-chain rejection tx.

End line: **"The endpoint kept the model name. The certificate changed. The payment stopped."**

## 2:30 — Why you can trust the verdict (Evidence Viewer)
Switch to the web app's **Evidence Viewer** (or click "view evidence" on an audit):
- The scorecard came from **Walrus**, not from us — capability/context/operational bars, the gates,
  the composite, the status.
- The **commitment hashes** (policy / probe-pack / evaluator) were fixed *before* the audit ran — the
  test couldn't be changed after seeing results.
- Open any evidence file (e.g. `target-responses.jsonl`): the browser **re-hashes the bytes** it
  fetched and shows **✓ sha256 verified** — content-addressed, so the on-chain `evidence_ref` *is* the
  hash of the evidence. Tamper with it and the reference breaks.

## 3:45 — Why it matters / Walrus
"Sui holds the verdict and gates the money. Walrus holds the evidence — content-addressed, versioned,
un-deletable — so the provider can't quietly rewrite history. Anyone can re-fetch the bytes and
re-derive the same DEGRADED. The audit is honest because the commitment is on-chain and the evidence
is immutable."

## 4:30 — Close
"Today it's a deterministic relay so the demo is reproducible with no keys. The contracts, scoring,
evidence, and settlement are real and on testnet. Next: real-relay adapters and Seal-encrypted probe
packs. RouteSeal makes 'is my AI still the one I paid for?' a question with a verifiable answer."

---

### Fallback if the network misbehaves
```bash
node --import tsx services/auditor/src/cli.ts offline 42   # pure scoring, zero network
```
Shows HONEST→VERIFIED, MIXED→DEGRADED, TRUNCATED→DEGRADED deterministically. The last live run's
ids + blobs are in `DEPLOYED.md` and remain viewable in the Evidence Viewer.
