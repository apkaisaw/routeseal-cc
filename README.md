# RouteSeal

**Continuous, verifiable assurance that an AI endpoint still delivers the service it promised — proof on Sui, evidence on Walrus.**

> Sui Overflow 2026 · **Walrus** track · testnet-deployed, end-to-end working.

---

## The problem

You buy "GPT‑4‑class" capacity from an API or a relay. The *name* stays the same — but quietly the provider swaps in a cheaper model, truncates your context window, or degrades under load. You keep paying full price for a worse service, and you have **no neutral, durable record** that the quality changed.

## What RouteSeal does

RouteSeal closes a loop that makes service quality **auditable and enforceable**:

```
COMMIT  probe-pack + evaluator hashes → Sui      (you can't change the test after seeing results)
RUN     paired audit: reference (honest) vs target, identical params
EVALUATE deterministic scoring → VERIFIED / DEGRADED / INCONCLUSIVE   (no LLM judge)
EVIDENCE manifest + raw responses → Walrus        (content-addressed, versioned, un-deletable)
PUBLISH  time-bound Certificate + immutable AuditEpoch → Sui
SETTLE   ProofSLA releases payment on VERIFIED, holds it on DEGRADED
```

The point: **the certificate, not the provider's marketing, decides whether the money moves.**

### Why Walrus (track fit)

Evidence is the whole game — a verdict no one can inspect is worthless, and a verdict the provider can delete is worse. RouteSeal writes every audit's raw reference/target responses, the probe pack, the commitment hashes, and the score report to **Walrus** as content-addressed blobs, then anchors only the blob id on Sui. Anyone can fetch the bytes back and re-derive the verdict; no one can silently alter or remove them. Content-addressing means the on-chain `evidence_ref` *is* a hash of the evidence — swap the evidence and the reference breaks.

---

## The demo: same endpoint, two epochs, the payment flips

One endpoint (`gpt-4o-mini-relay`), one price, one policy. Only the relay's behaviour changes between epochs.

| Epoch | Relay mode | Audit result | Certificate | ProofSLA |
|---|---|---|---|---|
| 1 | HONEST | composite **100** | **VERIFIED** | **✓ payment released** |
| 2 | MIXED (cheap model on some probes) | capability **33**, critical gate ✗ | **DEGRADED** | **✗ payment held** |

All on Sui testnet with real Walrus evidence. Live transaction + blob ids are in [`DEPLOYED.md`](./DEPLOYED.md).

> *The endpoint kept the model name. The certificate changed. The payment stopped.*

---

## Architecture (4 layers)

1. **Endpoints (simulated, no API keys).** A deterministic **Demo Relay** plays the audited endpoint in `HONEST` / `MIXED` / `TRUNCATED` modes; the reference is the same relay in `HONEST` mode. Fully reproducible from a seed — no real LLM calls, nothing to leak.
2. **Audit agent** (`services/auditor`). Runs the probe pack against reference + target with identical sampling params, scores deterministically, builds the evidence bundle, drives the Sui PTBs.
3. **Walrus evidence** (`packages/evidence`). Manifest + raw responses + commitment, content-addressed; HTTP client with an offline `MemoryWalrusStore` fallback.
4. **Sui execution** (`move/route_seal`). `Certificate` (dynamic, per-endpoint), immutable `AuditEpoch` records, and `SLAContract` escrow whose `settle_epoch` pays only on a VERIFIED, unexpired, policy-matched certificate.

The audit scores four dimensions — **capability parity, context integrity, operational reliability, error rate** — behind hard gates (`capability ≥ 85`, `context ≥ 85`, `error ≤ 5%`, min samples, **no critical-probe failure**). Composite = `0.55·capability + 0.25·context + 0.20·operational`. Status is gate-based, not vibes-based: any gate fails → `DEGRADED`.

---

## Run it

Prereqs: Node ≥ 20, and for the live path the `sui` CLI on testnet with a funded address (see `DEPLOYED.md`). Install once: `npm install`.

```bash
# 1) Offline — zero network, proves the deterministic scoring loop
node --import tsx services/auditor/src/cli.ts offline 42

# 2) Full live loop on Sui testnet + Walrus (creates endpoint, funds SLA, runs both epochs)
node --import tsx services/auditor/src/cli.ts demo 42

# 3) Frontend (reads chain + Walrus; no wallet needed)
npm run dev -w @routeseal/web      # → http://localhost:5273
```

Other commands: `setup`, `audit <HONEST|MIXED|TRUNCATED> <epoch> [seed]`, `status`.

---

## Tested & verified

- **51 automated tests**: probes (9), demo-relay (12), evaluator (9), evidence (11), Move (10 — every settlement abort path, including auditor-authorization bypass).
- **Determinism**: same seed → byte-identical score; relay/evaluator have no `Date`/`Math.random` in library code.
- **Live proof**: the 2-epoch loop runs on testnet; evidence reads back from the Walrus aggregator.
- **Adversarial review** (multi-agent): Move abort coverage, evaluator determinism, evidence immutability, secret scan, reproducibility.

```bash
sui move test --path move/route_seal
for p in shared probes evaluator evidence; do node --import tsx --test "packages/$p/src/**/*.test.ts"; done
node --import tsx --test "scripts/demo-relay/src/**/*.test.ts"
```

## Repo layout

```
packages/shared      interface contracts as code (types, status, hashing, PRNG)
packages/probes      11 probes (4 kinds) + answer fixtures
scripts/demo-relay   seeded deterministic endpoint (HONEST/MIXED/TRUNCATED)
packages/evaluator   deterministic scoring → AuditScore
packages/evidence    manifest builder + Walrus client (+ offline store)
services/auditor      orchestrator + Sui PTBs + CLI
move/route_seal       Certificate / AuditEpoch / ProofSLA contracts
apps/web              Vite + React: Overview + Evidence Viewer
```

Design & build records: [`BUILD_PLAN.md`](./BUILD_PLAN.md) · deployment + live ids: [`DEPLOYED.md`](./DEPLOYED.md) · demo walkthrough: [`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md).

## Honest scope

No real LLM calls — the endpoint is a deterministic simulation so the demo is reproducible and self-contained (and there are no keys to leak). The contracts, scoring, evidence, and settlement are real and run on testnet. Real-relay adapters and Seal-encrypted probe packs are the natural next step (P1).
