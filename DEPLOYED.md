# RouteSeal — Deployed (Sui testnet)

| What | Value |
|---|---|
| Network | Sui **testnet** |
| Package ID | `0xccad394217b79f5f8fc647127cc060a585dffb6758f88518b9134ee847acd351` |
| Module | `route_seal` |
| Publish digest | `E4PNrJq7bW4smCebHfAcLarMdg95zdEaASxVwpCqbfPb` |
| AuditorCap | `0x3925436162ece13a1ee3fa34448aa792e06297cd95584663185e8219f1a99947` |
| Deployer / buyer | `0xc8ac0013ed934bddffda62301c1af9f1e72b9a7afd1aeb55d2561471a8d68bfd` |
| Demo provider | `0x1af62dec3f29e89b8af696ce650d6a5cae1940b692a8b44c4fadad6402889edb` (herald) |
| Clock object | `0x6` (shared system Clock) |

> **Deployment history:** `0x143841…` (v0) lacked auditor-authorization on settlement (found by
> adversarial review). `0x3f3f89f0…` (v1, P0) fixed it with `cert.auditor == sla.auditor`
> (EWrongAuditor). The package above (**v2, P1**) adds `expire_certificate` (permissionless keeper
> flips a stale certificate to EXPIRED) and `seal_approve` (Seal decrypt policy gated on AuditorCap
> ownership) — see §P1 below. Each redeploy is a fresh publish (no on-chain upgrade path is wired up
> yet), so package id + object ids change across versions; this file always reflects the latest.

Walrus: testnet — publisher `https://publisher.walrus-testnet.walrus.space`, aggregator `https://aggregator.walrus-testnet.walrus.space`.

Per-run objects (endpoint / certificate / SLA) are created at demo time and written to
`services/auditor/.deployment.json` (gitignored).

## Example demo run (seed 43, testnet) — the 2-epoch reversal

Same endpoint (`gpt-4o-mini-relay`), same price, same policy. Only the relay's behaviour changed.

| Step | Result | Tx / blob |
|---|---|---|
| register_endpoint | endpoint + Certificate(INCONCLUSIVE) | `G7vqJwpSTZdERbK9LAnyyJCh9shWv98VUpYbGw8apEai` |
| create_sla | escrow funded 0.02 SUI, price 0.01/epoch | `ADZEFVfzZmeCEPf7iFtJDkvr1DoFh6pgCjZpHEhFSKxH` |
| **Epoch 1** audit (HONEST) | composite **100 → VERIFIED** | evidence `DcEuULd7rXNAFenyJAjgR9KiWYlQftrKDwg_o5b6BPI` |
| publish_audit | Certificate ← VERIFIED | `J2mDtG6PVKQf3kW6sfx3vGiF1DwicNAEUc5jMKtPLZMB` |
| settle_epoch | **✓ 0.01 SUI → provider** | `8iCBDHXD4bZxDkJa59pwm7nzXWdhNQ1coeGFxHxRFeSd` |
| **Epoch 2** audit (MIXED) | capability 17, critical✗ → **DEGRADED** | evidence `CyhqammrmDAq6e3lwt4tq0-a6Zo65jkrFJx8QwH8ZdU` |
| publish_audit | Certificate ← DEGRADED | `HQG8acukdBfrwZyVTcd6U42eYxqeXFA57mTHPCu93dod` |
| settle_epoch | **✗ PAYMENT HELD** (on-chain abort ENotVerified) | `B9nDQ7dkdTvJPh4pu9G1wZJzKrpLUsB2TuGJic1QQWb1` |

Per-run objects for this run: endpoint `0xdf9cd92f1ca5c4ca5f3bae11ff4392cc8b84bc1b9b25ef16a0eafe71d65e3797` ·
cert `0x8dca1af2d09e76759170a8f8284c8fdf5617f1e86a787a89f800430409815508` ·
sla `0xf5a58172dfdd084232dfd6149001f7d7a558ea865ae7a915b779fed16c40f23d`.

Read evidence back: `GET {aggregator}/v1/blobs/DcEuULd7rXNAFenyJAjgR9KiWYlQftrKDwg_o5b6BPI` → manifest → per-file blobs.

Reproduce: `node --import tsx services/auditor/src/cli.ts demo 43`. The audit **verdict** and the
evidence bytes are deterministic from the seed; on-chain object ids differ per run, and the
certificate's `valid_until_ms` is wall-clock (real expiry).

Live in the frontend: `?view=verify&cert=0x8dca1af2d09e76759170a8f8284c8fdf5617f1e86a787a89f800430409815508`
(shows DEGRADED — this run's terminal state, left un-touched so the badge/demo has a clean epoch-2 ending).

## P1 — Seal-encrypted probe pack (live round trip)

Encrypt tomorrow's probe pack with [Seal](https://seal-docs.wal.app) before the audit runs, commit its
plaintext hash on-chain, store the ciphertext on Walrus, then decrypt — gated by an on-chain
`seal_approve` policy that only lets an `AuditorCap` holder through. This proves the test content was
fixed in advance and unreadable by anyone else, while the public hash lets any observer later verify
nothing was swapped once the plaintext is revealed.

Run: `node --import tsx services/auditor/src/cli.ts seal-demo 42`

| Step | Result |
|---|---|
| probePackHash (plaintext commitment) | `99a3ee550b1439dadae5820c9145ee597b29bbbb984cc998a2038bd5992162ee` |
| Seal ciphertext → Walrus | blob `dgVBZ6m1eYxe07AZt6yx31rkameGLZSd4uqMrjWPQDU` (4987 bytes) |
| commit_audit (hash on-chain, before anyone can read the pack) | tx `EZCA6ND9QGsyn6DnJ34TVrrWYoVRuEqbJ5QHEnpovLqi` |
| decrypt (AuditorCap-gated session key + `seal_approve` PTB) | 11 probes recovered |
| re-hash vs. pre-commit hash | ✓ match |

Key servers used: Mysten testnet servers `0x73d05d62…` / `0xf5d14a81…`, threshold 2-of-2
(`packages/seal-guard/src/config.ts`). `@mysten/seal@0.10.0` — pinned to match this repo's
`@mysten/sui@1.45.2` (later `@mysten/seal` majors require `@mysten/sui@2.x`, which we don't use).

## P1 — Certificate expiry keeper

`expire_certificate` is permissionless and idempotent — any keeper (e.g. a cron job) can call it, and
calling it on an already-EXPIRED or not-yet-expired certificate is a safe no-op / abort respectively.

Run: `node --import tsx services/auditor/src/cli.ts expire [certId]` (defaults to the saved deployment's cert).

Verified live: published a Certificate with a 2-second validity window, waited for it to lapse, then:
- 1st call → flips VERIFIED → **EXPIRED**, tx `C6gn279VG3Ku9QS34tGHExWhG4wNyKdwjZqvHe5ESDCv`
- 2nd call → already EXPIRED, no-op, no transaction submitted
- (Move-level: calling before expiry aborts `ENotYetExpired` — covered by `test_expire_certificate_too_early_aborts`.)

Suggested cron: `*/15 * * * * cd routeseal-cc && node --import tsx services/auditor/src/cli.ts expire <certId> >> expire.log 2>&1`

## P1 — Public Verify page + shareable badge

The frontend's **Public Verify** tab (or a standalone `?view=verify&cert=0x...` link, no wallet needed)
looks up any Certificate object id live from Sui and renders a shareable status badge (a self-contained
`data:image/svg+xml` — safe to paste into a README, no server required to keep serving it) plus a
"copy link" so anyone can re-check the live state themselves rather than trust the snapshot.
