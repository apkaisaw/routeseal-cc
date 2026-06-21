# RouteSeal — Deployed (Sui testnet)

| What | Value |
|---|---|
| Network | Sui **testnet** |
| Package ID | `0x3f3f89f09eba31431b10791768f36ef8e6c951924499ef4511be818519fe6875` |
| Module | `route_seal` |
| Publish digest | `5TQ6zjrEcjTmYBoEjLB2tNFdgS4VJwz6MXp23W5vvkEh` |
| AuditorCap | `0xd7b3cb7fc20f10bcee4fafacb1b9c7825f8c4e5d182170667a3b8314417a724b` |
| Deployer / buyer | `0xc8ac0013ed934bddffda62301c1af9f1e72b9a7afd1aeb55d2561471a8d68bfd` |
| Demo provider | `0x1af62dec3f29e89b8af696ce650d6a5cae1940b692a8b44c4fadad6402889edb` (herald) |
| Clock object | `0x6` (shared system Clock) |

> The first deployment (`0x143841…`) lacked an auditor-authorization check on settlement
> (found by adversarial review); this package adds `cert.auditor == sla.auditor` (EWrongAuditor)
> so only the SLA's designated auditor can release funds. The package above is the corrected one.

Walrus: testnet — publisher `https://publisher.walrus-testnet.walrus.space`, aggregator `https://aggregator.walrus-testnet.walrus.space`.

Per-run objects (endpoint / certificate / SLA) are created at demo time and written to
`services/auditor/.deployment.json` (gitignored).

## Example demo run (seed 42, testnet) — the 2-epoch reversal

Same endpoint (`gpt-4o-mini-relay`), same price, same policy. Only the relay's behaviour changed.

| Step | Result | Tx / blob |
|---|---|---|
| register_endpoint | endpoint + Certificate(INCONCLUSIVE) | `9hJJUipgNSx2m42PvSLFkvvwzhk9TvgQW16v9j1H9FEd` |
| create_sla | escrow funded 0.02 SUI, price 0.01/epoch | `CfTm2kGUteQdPpSMqDNcJMe4jcg1PQRQPc48dbxB1wGr` |
| **Epoch 1** audit (HONEST) | composite **100 → VERIFIED** | evidence `VfPR5ty_YNV5DeL7tnYQQBN4JyeuNIz2Kb3g4R3f_8A` |
| publish_audit | Certificate ← VERIFIED | `9NPSUcpZiV9sozewVtTUUn6FcCrLERftKUusQsXtPUBj` |
| settle_epoch | **✓ 0.01 SUI → provider** | `4LcQqwFRwU4P5mdppWwsQjAKYJi23Px8pKAPmoG5Hyha` |
| **Epoch 2** audit (MIXED) | capability 33, critical✗ → **DEGRADED** | evidence `wUnoSb9ofIkXoTVEwpYhmuQgAu1Ek9aRhm_AyoM6lZs` |
| publish_audit | Certificate ← DEGRADED | `GwFWhu8ipe1Ybbsnje9FAL6rQkqibNzct8Gp3AS887aH` |
| settle_epoch | **✗ PAYMENT HELD** (on-chain abort ENotVerified) | `FmJQ75oLkuxuaG5QHKyeU7o6RRqW6D1mdDDtrCdgNFJ7` |

Per-run objects for this run: endpoint `0x403e4bd6126785535b200d183523b54a9fa677c562cdce2ce59065ce65eba31d` ·
cert `0xd8597aff733c68d44bd9c52a6fd1e6727cffe6b450fafba09f2f7cc60ac4009c` ·
sla `0x35e842c828e9f82da12dfb88713f9d445cf9ce45e9452d7d0749bc0e7df01637`.

Read evidence back: `GET {aggregator}/v1/blobs/VfPR5ty_YNV5DeL7tnYQQBN4JyeuNIz2Kb3g4R3f_8A` → manifest → per-file blobs.

Reproduce: `node --import tsx services/auditor/src/cli.ts demo 42`. The audit **verdict** and the
evidence bytes are deterministic from the seed; on-chain object ids differ per run, and the
certificate's `valid_until_ms` is wall-clock (real expiry).
