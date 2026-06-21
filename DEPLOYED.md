# RouteSeal — Deployed (Sui testnet)

| What | Value |
|---|---|
| Network | Sui **testnet** |
| Package ID | `0x143841441ffb443e16b213b5e69af45827d6ef6d900fd6d8f32b2ad23345d3e3` |
| Module | `route_seal` |
| Publish digest | `4qJ6sAQyzDkLLm5riSAWjWDHirtXoHskmnHUZG5agYeY` |
| UpgradeCap | `0xbe67f1bc0ae91fe5f350e227c1a3d5054f591f33320a6049fcbf0523e7629d56` |
| AuditorCap | `0xf936e6459bb0c9aa8de4437c9dae3b8f7ff3f677a61981149d122540a219b068` |
| Deployer / buyer | `0xc8ac0013ed934bddffda62301c1af9f1e72b9a7afd1aeb55d2561471a8d68bfd` |
| Demo provider | `0x1af62dec3f29e89b8af696ce650d6a5cae1940b692a8b44c4fadad6402889edb` (herald) |
| Clock object | `0x6` (shared system Clock) |

Walrus: testnet — publisher `https://publisher.walrus-testnet.walrus.space`, aggregator `https://aggregator.walrus-testnet.walrus.space`.

Per-run objects (endpoint / certificate / SLA) are created at demo time and written to
`services/auditor/.deployment.json` (gitignored).

## Example demo run (seed 42, testnet) — the 2-epoch reversal

Same endpoint (`gpt-4o-mini-relay`), same price, same policy. Only the relay's behaviour changed.

| Step | Result | Tx / blob |
|---|---|---|
| register_endpoint | endpoint + Certificate(INCONCLUSIVE) | `7XrDDg9e1sBaqLFseLqV1pqv71GCb8DVfYUftZvqppPd` |
| create_sla | escrow funded 0.05 SUI, price 0.03/epoch | `2agdc1ZjyWy9ziEHD73bZUXXdwtfD5E4YctTXBnCa5vb` |
| **Epoch 1** audit (HONEST) | composite **100 → VERIFIED** | evidence `GE_qAakZ5F73NdSOetEO3F02oyhHIyA20KV9ySRXSvM` |
| publish_audit | Certificate ← VERIFIED | `BzVFocVwPBQ89eBwhqr72zK6jGgJAbsQxzdcZ2JMfTJ8` |
| settle_epoch | **✓ 0.03 SUI → provider** | `2NFx3MimPP7K8tGrcYBSn6qccUtYzTYUe8ymJDN5UcfH` |
| **Epoch 2** audit (MIXED) | capability 33, critical✗ → **DEGRADED** | evidence `Ws2NfH8CVEZSMpbjI2yxcEj9VRqk6l1zfpaCAQcbTII` |
| publish_audit | Certificate ← DEGRADED | `5ZJCekAHP7G5hJaVd65WXZRcu3eo87YgT6jt5wzyiVfZ` |
| settle_epoch | **✗ PAYMENT HELD** (abort ENotVerified) | — |

Read evidence back: `GET {aggregator}/v1/blobs/GE_qAakZ5F73NdSOetEO3F02oyhHIyA20KV9ySRXSvM` → manifest → per-file blobs.

Reproduce: `node --import tsx services/auditor/src/cli.ts demo 42` (deterministic).
