# RouteSeal (cc build) — BUILD_PLAN

> **Single source of truth for the build.** Vision/product = `../RouteSeal_Blueprint_Markdown_CN.md`.
> This file is written to survive context compression: after a compaction, read the blueprint + this
> file + the `routeseal-cc/` tree and resume from the Task Graph. Nothing important lives only in chat.
>
> This is the **parallel "cc" implementation** (a second agent builds in `../routeseal/`). Build
> independently; the user will compare and pick the better one.

## 0. Locked decisions (2026-06-22)
- Frontend: **Vite + React** (+ @mysten/dapp-kit, @mysten/sui v2.x — same stack proven in the archived projects).
- **No API keys. Fully self-controlled simulation + Demo Relay.** No real LLM calls in the core demo.
- Language: **TypeScript / Node** for all off-chain services. **Sui Move (2024)** for contracts.
- Build **P0 only** first (see §3). Seal, real relays, 3rd page → P1+.
- Deploy target: **Sui testnet**; evidence on **Walrus testnet** (free WAL). Mainnet = post-MVP.
- Deployer wallet (already funded): `0xc8ac0013ed934bddffda62301c1af9f1e72b9a7afd1aeb55d2561471a8d68bfd`.

## 1. What it is (the closed loop)
Continuously audit whether an AI endpoint still delivers its agreed service profile; commit probes+evaluator
up front; store raw evidence on Walrus (content-addressed, versioned, un-deletable); publish a time-bound
Certificate on Sui; ProofSLA releases/holds payment by the current certificate.

```
COMMIT (probe+evaluator hash → Sui) → RUN (reference vs target, paired) → EVALUATE (deterministic)
→ EVIDENCE (manifest+responses → Walrus) → PUBLISH (AuditEpoch + Certificate on Sui) → SETTLE (ProofSLA)
```
Demo reversal: same endpoint/model-name/price. Epoch1 HONEST → VERIFIED → 1 SUI released. Epoch2 MIXED → DEGRADED → payment held.

## 2. Architecture (4 layers)
1. **Endpoints (simulated):** Demo Relay = the audited endpoint; Reference = relay in HONEST mode (ground truth).
2. **Audit Agent (services/auditor):** runs probe pack against reference+target, paired & same-params, redacts, evaluates.
3. **Walrus Evidence (packages/evidence):** manifest + raw responses + evaluator artifact → Quilt (fallback: blob+manifest).
4. **Sui Execution (move/route_seal):** AuditEpoch, dynamic Certificate, ProofSLA settlement.

## 3. Scope
**P0 (must):** Demo Relay (HONEST/MIXED/TRUNCATED, deterministic) · 8–12 versioned probes · deterministic evaluator
· evidence manifest + Walrus store/read · Move: AuditEpoch + Certificate + ProofSLA settle (release/hold) + tests
· auditor orchestration end-to-end · 2-epoch demo with reversal · Vite frontend Endpoint Overview + evidence drill
· replay fixtures so demo is reproducible.
**P1:** Seal-encrypted probe pack · real relays/keys · honest-relay shareable Badge · 3rd page · expiry cron.
**Out:** full SWE-bench, model leaderboard, "prove exact weights", LLM-judge, token/DAO, public accusations.

## 4. INTERFACE CONTRACTS (lock these before parallel build)
All TS contracts live in `packages/shared/src/types.ts`. Move mirrors the status codes.

### 4.1 Status (shared + Move)
`VERIFIED=0 · DEGRADED=1 · INCONCLUSIVE=2 · EXPIRED=3` (u8 on-chain; string in TS).

### 4.2 Probes
```ts
type ProbeKind = 'json_schema' | 'code_unit' | 'context_recall' | 'op_health';
interface Probe { id: string; kind: ProbeKind; prompt: string;
  params: { temperature: number; max_tokens: number };
  expect: unknown;            // kind-specific (JSON schema | test cases | sentinels | none)
  critical?: boolean; }
interface ProbePack { version: string; policyId: string; evaluatorVersion: string; probes: Probe[]; }
```

### 4.3 Demo Relay (the simulated endpoint)
```ts
type RelayMode = 'HONEST' | 'MIXED' | 'TRUNCATED';
interface RelayRequest { probe: Probe; mode: RelayMode; seed: number; }
interface RelayResponse { probeId: string; output: string; latencyMs: number; error?: string; }
```
- Deterministic: `(probe, mode, seed)` → fixed output (seeded PRNG; no real LLM).
- HONEST = correct answers (== reference). MIXED = with seeded prob ~0.3 return a "cheap-model" wrong/invalid answer (bad code, schema violation). TRUNCATED = drop tail context → recall sentinels fail.
- Reference call = relay with mode HONEST.

### 4.4 Audit results + evaluator
```ts
interface ProbeResult { probeId: string; kind: ProbeKind; referenceOutput: string; targetOutput: string;
  latencyMs: number; error?: string; pass: boolean; detail: Record<string, number|boolean|string>; }

interface AuditScore {
  capability_parity: number;       // 0..100
  context_integrity: number;       // 0..100
  operational_reliability: number; // 0..100
  error_rate: number;              // 0..1
  composite: number;               // 0.55*cap + 0.25*ctx + 0.20*op
  hard_gates: { name: string; passed: boolean }[];
  sample_count: number;
  status: 'VERIFIED'|'DEGRADED'|'INCONCLUSIVE';
}
```
Gates: `capability>=85, context>=85, error_rate<=0.05, sample_count>=min, critical_failures==0`.
Status: samples<min OR reference anomaly → INCONCLUSIVE; else any gate fail → DEGRADED; else VERIFIED. Deterministic; no LLM judge.

### 4.5 Policy
```ts
interface AuditPolicy { id: string; version: string;
  weights: { capability: number; context: number; operational: number };
  gates: { capability_min: number; context_min: number; error_rate_max: number; min_samples: number };
  evaluatorVersion: string; probePackHash: string; }
```
`policyHash = sha256(canonicalJSON(policy))`; `probePackHash = sha256(canonicalJSON(probePack))`; `evaluatorHash = sha256(evaluator source)`. These three are the commitment, recorded on Sui before RUN.

### 4.6 Evidence bundle (→ Walrus)
Files: `manifest.json, probe-pack.json, probe-commitment.json, reference-responses.jsonl, target-responses.jsonl, request-metadata.jsonl, evaluator-manifest.json, audit-report.json, signature.json`.
```ts
interface EvidenceManifest { auditId: string; endpointId: string; epoch: number;
  policyHash: string; probePackHash: string; evaluatorHash: string; createdAtMs: number;
  storage: { kind: 'quilt'|'blobs'; quiltId?: string };
  files: { name: string; blobId: string; sha256: string; bytes: number }[];
  report: AuditScore; }
```
On-chain `evidence_ref` = the quiltId (preferred) or the manifest blobId (fallback).

### 4.7 Walrus client (packages/evidence)
```ts
interface WalrusStore {
  putBlob(data: Uint8Array, epochs: number): Promise<{ blobId: string }>;
  getBlob(blobId: string): Promise<Uint8Array>;
  putQuilt?(files: { name: string; data: Uint8Array }[], epochs: number): Promise<{ quiltId: string; patches: { name: string; id: string }[] }>;
}
```
Testnet HTTP (verify exact host at integration via `/v1/api`):
- Publisher `PUT https://publisher.walrus-testnet.walrus.space/v1/blobs?epochs=5` (body = bytes) → JSON with blobId.
- Aggregator `GET https://aggregator.walrus-testnet.walrus.space/v1/blobs/{blobId}`.
- Quilt: Quilt HTTP API (CLI confirmed; HTTP available). If flaky, **fallback**: store each file as a blob, list ids in manifest, store manifest as its own blob → use manifest blobId as evidence_ref. Either way evidence is content-addressed + immutable.

### 4.8 Sui Move (`move/route_seal`, module `route_seal`)
Objects:
```
EndpointRecord (shared) { id, owner, alias: String, claimed_profile: String }
Certificate    (shared) { id, endpoint_id: ID, policy_hash: vector<u8>, status: u8,
                          valid_until_ms: u64, evidence_ref: String, epoch: u64 }
AuditEpoch     (owned/shared, immutable record) { id, endpoint_id: ID, epoch: u64, policy_hash, status: u8,
                          evidence_ref: String, evaluator_hash: vector<u8>, created_ms: u64 }
AuditorCap     (owned) { id, auditor: address }
SLAContract    (shared) { id, buyer, provider, endpoint_id: ID, policy_hash: vector<u8>, auditor: address,
                          price_per_epoch: u64, funds: Balance<SUI>, last_settled_epoch: u64, status: u8 }
```
Functions:
```
register_endpoint(alias, claimed_profile, &Clock, ctx) -> shares EndpointRecord, shares Certificate(status=INCONCLUSIVE), returns EndpointOwnerCap? (or owner=sender)
mint_auditor_cap(ctx) -> AuditorCap                       // MVP: deployer self-mints
commit_audit(&AuditorCap, endpoint_id, policy_hash, probe_pack_hash, evaluator_hash, epoch, &Clock, ctx)  // optional pre-commit event
publish_audit(&AuditorCap, &mut Certificate, endpoint_id, epoch, status: u8, evidence_ref: String,
              policy_hash, evaluator_hash, valid_until_ms, &Clock, ctx)   // creates AuditEpoch, updates Certificate
create_sla(funds: Coin<SUI>, provider, endpoint_id, policy_hash, auditor, price_per_epoch, &Clock, ctx) -> shares SLAContract
fund_sla(&mut SLAContract, Coin<SUI>)
settle_epoch(&mut SLAContract, &Certificate, &Clock, ctx)  // see asserts
cancel_sla(&mut SLAContract, ctx)  // refund remaining to buyer (buyer only)
```
`settle_epoch` asserts: `cert.endpoint_id==sla.endpoint_id` (EEndpointMismatch), `cert.policy_hash==sla.policy_hash` (EPolicyMismatch), `cert.status==0 VERIFIED` (ENotVerified), `now<=cert.valid_until_ms` (EExpired), `cert.epoch>sla.last_settled_epoch` (EAlreadySettled), funds>=price (EInsufficientFunds) → transfer price to provider, set last_settled_epoch=cert.epoch, emit SettledEvent. DEGRADED/INCONCLUSIVE/EXPIRED → abort (payment stays). Abort codes: ENotVerified=0, EPolicyMismatch=1, EEndpointMismatch=2, EExpired=3, EAlreadySettled=4, EInsufficientFunds=5, EWrongAuditor=6, ENotBuyer=7.
Events: EndpointRegistered, AuditCommitted, AuditPublished{status,epoch,evidence_ref}, Settled{epoch,amount}, SlaCreated, SlaCancelled.

### 4.9 Sui glue (services/auditor + apps/web via @mysten/sui)
PTB flows: commit → (run offchain) → publish_audit → settle_epoch. Frontend reads Certificate + AuditEpoch + events; links evidence_ref to Walrus aggregator URL.

## 5. End-to-end data flow
```
load Policy + ProbePack → hash(policy,pack,evaluator) → commit_audit on Sui
→ for each probe: relay(HONEST)=reference, relay(mode)=target → ProbeResult[]
→ evaluator → AuditScore(status) → build EvidenceManifest + files
→ Walrus put (quilt|blobs) → evidence_ref
→ publish_audit(Certificate updated) → settle_epoch(SLA) → render frontend
```

## 6. Repo structure
```
routeseal-cc/
  BUILD_PLAN.md            ← this file
  package.json             ← npm workspaces root
  tsconfig.base.json
  packages/shared/         ← types.ts (the contracts), hashing util, status consts
  packages/probes/         ← probe-pack-v1.json + loader
  packages/evaluator/      ← deterministic scoring → AuditScore
  packages/evidence/       ← manifest builder + Walrus client (HTTP)
  scripts/demo-relay/      ← simulated endpoint (HONEST/MIXED/TRUNCATED)
  services/auditor/        ← orchestrator + Sui PTB calls + CLI: `audit --endpoint X --mode HONEST`
  move/route_seal/         ← Move package (created)
  apps/web/                ← Vite + React (Endpoint Overview + Evidence Viewer)
  fixtures/replay/         ← signed fallback evidence for demo safety
  docs/
```

## 7. Demo (2-epoch reversal, must run 3× in a row)
1. Show endpoint + 2-epoch SLA funded. 2. Epoch1 audit (HONEST) → probes pass → Certificate VERIFIED → settle releases 1 SUI. 3. Flip relay to MIXED (same alias/price). 4. Epoch2 audit → code/context probes fail → DEGRADED → settle held (aborts). 5. Evidence Viewer: drill certificate → AuditEpoch → Walrus files → policy/probe commitment. End line: "The endpoint kept the model name. The certificate changed. The payment stopped."

## 8. TASK GRAPH (for the build workflow)
- **U1 shared types** (`packages/shared`) — contracts as code. **Do first; everything imports it.**  [me / single agent]
- After U1, parallel:
  - **U2 probes** (`packages/probes`) — 8–12 deterministic probes (4 kinds) + loader.
  - **U3 demo-relay** (`scripts/demo-relay`) — seeded deterministic, 3 modes.
  - **U4 evaluator** (`packages/evaluator`) — scoring + gates + status + unit tests.
  - **U7 move** (`move/route_seal`) — objects/functions/events/aborts + Move tests. **independent**, build in parallel.
  - **U5 evidence** (`packages/evidence`) — manifest builder + Walrus HTTP client (+ getBlob roundtrip test).
- **U6 auditor** (`services/auditor`) — orchestrate U2–U5 + Sui PTBs. (after U2–U5)
- **U8 deploy+glue** — `sui move publish` U7; wire publish_audit/create_sla/settle_epoch via @mysten/sui. (after U7)
- **U9 frontend** (`apps/web`) — Vite; Overview + Evidence Viewer; reads chain + Walrus. (after U7/U8 contracts)
- **U10 e2e + fixtures + demo script** — run loop 3×, capture replay fixtures, write DEMO_SCRIPT. (last)

## 9. WORKFLOW PLAN (user opted into multi-agent Workflow)
- **WF-A (research, small):** confirm exact Walrus testnet hosts + Quilt HTTP shape; @mysten/walrus vs raw HTTP; Sui Move dynamic-shared-object update pattern; seeded-PRNG determinism in TS. → fold into this plan. (Mostly done; run only if gaps.)
- **WF-B (parallel build):** after I write U1 + lock Move signatures, fan out agents for U2, U3, U4, U7, U5 concurrently against §4 contracts (separate dirs → no worktree needed). Each returns built+self-tested module.
- **me (direct):** U6 integration, U8 deploy, run e2e — needs wallet/network/live debugging, not a workflow.
- **WF-C (verify):** adversarial review — Move settle logic & abort coverage, evaluator determinism (same input→same status), evidence immutability/roundtrip, no-secrets scan, demo reproducibility.
- Hybrid by design: workflow for parallel/independent + verify; direct for integrate/deploy/debug.

## 10. Env / security
- No API keys anywhere (pure simulation). If P1 real relays added: server-side env only, never in repo/Walrus/bundle/logs/video.
- `.gitignore`: node_modules, dist, build, .env, fixtures/*.key. Secret-scrub before any Walrus upload.
- Sui testnet wallet already funded; Walrus testnet free.

## 11. Definition of Done (P0) — ALL MET (2026-06-22)
- [x] `audit` CLI runs full loop and prints real Sui digests + Walrus ids. (services/auditor `demo`)
- [x] Move tests pass (10/10); package deployed testnet — ids in DEPLOYED.md (pkg 0x3f3f89…).
- [x] settle releases on VERIFIED, aborts/holds on DEGRADED; repeat-settle, expired, wrong-auditor tests pass.
- [x] Certificate → AuditEpoch → Walrus evidence drilldown works (manifest + files read back from aggregator).
- [x] Evaluator deterministic (WF-C: identical output across 3× on seeds 0–50; no Date/random in core).
- [x] Demo loop run live multiple times; deterministic verdict; offline replay fixture saved (fixtures/replay).
- [x] No secrets in repo/build/logs (WF-C secret scan: solid). Frontend shows VERIFIED→DEGRADED→payment held.

## 12-build. Status (2026-06-22): P0 COMPLETE
U1–U10 done. 51 tests (41 TS + 10 Move). Deployed + live demo on testnet + Walrus.
WF-B built the modules in parallel; WF-C adversarial review caught a CRITICAL auditor-auth bypass
(now fixed + regression-tested + re-deployed). Frontend (read-only) + README + DEMO_SCRIPT shipped.
P1 next: real-relay adapters, Seal-encrypted probe packs, expiry cron, honest-relay Badge, 3rd page.

## 12-build-p1. Status (2026-07-05): P1 (partial) COMPLETE
Repo pushed public: github.com/apkaisaw/routeseal. Shipped, live on a fresh testnet deploy
(package `0xccad3942…`, replacing the P0 package — each redeploy is a fresh publish, no upgrade
path wired up):
- **Move**: `expire_certificate` (permissionless, idempotent keeper flip to EXPIRED) +
  `seal_approve` (Seal decrypt policy gated on AuditorCap ownership). 4 new tests (14 total, up
  from 10) — happy path, too-early-abort, cap-holder-allowed, transferred-cap-rejected.
- **`packages/seal-guard`**: real `@mysten/seal@0.10.0` integration (pinned to match
  `@mysten/sui@1.45.2` — later seal majors need `@mysten/sui@2.x`, out of scope). Live round trip
  verified on testnet: encrypt next epoch's probe pack → commit plaintext hash on-chain → ciphertext
  to Walrus → decrypt via AuditorCap-gated session key + `seal_approve` PTB → re-hash matches. See
  `services/auditor/src/seal-demo.ts`, results in DEPLOYED.md.
- **Expiry keeper**: `cli.ts expire [certId]` — verified live (published a 2-second-validity cert,
  confirmed VERIFIED→EXPIRED flip, confirmed second call is a safe no-op, confirmed
  too-early call aborts at the Move level).
- **Frontend**: 3rd tab **Public Verify** (+ standalone `?view=verify&cert=0x...` route, no wallet) —
  live-reads any Certificate, renders a self-contained `data:image/svg+xml` shareable badge.
- Real-relay adapters (needing actual provider API keys) intentionally NOT built — that's a
  bigger decision (which provider, key custody, cost) left to the user; everything else in P1
  scope needed no external keys and is done.
- Full suite green: 57 tests (43 TS + 14 Move) + live testnet verification of all three features.

## 12. Handoff after context compression
Read: (1) `../RouteSeal_Blueprint_Markdown_CN.md` (vision/judging), (2) this file (build contract), (3) `routeseal-cc/` tree + git log. Then resume at the first unchecked item in §8 Task Graph. Re-prime line: **"continue RouteSeal-cc per routeseal-cc/BUILD_PLAN.md"**.
