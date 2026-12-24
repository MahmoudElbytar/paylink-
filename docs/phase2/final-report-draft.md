# PayLink · Phase 2 final report draft

**Team and Phase 2 role leads (provided by user):** Seif — Requirements and product; Mahmoud — Quality and DevOps; Momen — Architecture; Aly — Backend and integration.
**Repository:** https://github.com/MahmoudElbytar/paylink- (public by team choice; the brief specifies private, so confirm this is acceptable). **Final tag:** Pending; no remote `final` tag exists.
**Demo:** Not recorded yet. **Course upload:** User reports the report was uploaded; verify or replace it with this latest PDF after review.

> Evidence worksheet: replace brackets with real results or explicitly say not run/not implemented. Remove this note only after review. Final PDF limit: 15 pages.

## 1. System and scope

PayLink is a NestJS backend for bill payment and wallet management. It keeps paid, failed, refunded and uncertain money movements distinct and integrates ElectroCo, AquaCo and TopUpNet mocks. The Phase 2 implementation provides 30 documented HTTP operations and 18 business tables plus the migration ledger. The billers and payment flows are classroom mocks only; no real funds or live biller integration are involved.

## 2. Architecture

The API coordinates accounts, wallet ledger entries, catalogue and fee rules, payment state, biller adapters, PostgreSQL, and a separate notification/reconciliation worker. A wallet transaction checks funds and records the hold; biller HTTP calls happen after that transaction. Confirmed outcomes capture or release the hold, while an Unknown outcome retains it for later status inquiry. Request idempotency, provider references and worker event keys protect different replay boundaries. ADRs 001–003 record the architecture, communication and data-ownership choices; `quality-analysis.md` gives measured outcomes and remaining limits.

## 3. Pattern catalogue

The implemented Adapter, Factory/Registry, Strategy, State-transition policy and Chain-of-Responsibility patterns, Phase 1 absence baseline, current source excerpts and corresponding tests are listed in `pattern-and-tdd-evidence.md`. The Phase 2 Integration instruction is only summarized, and original prompts/answers for Strategy, State and Chain are not retained; add them from team records if required rather than reconstructing quotations. The listed critiques are technical source/test observations, not teammate endorsements.

## 4. Tests and coverage

**Evidence revision and environment:** Node 26.13.0 and disposable PostgreSQL 16.16. GitHub Actions run [51608791491](https://github.com/MahmoudElbytar/paylink-/actions/runs/51608791491) passed `build-test` and `compose-smoke` for pushed head `429a4e0484fbc478273622b8ac6fcb7a1a5739b6`; the main-only `deploy-local` job was skipped. PR [#1](https://github.com/MahmoudElbytar/paylink-/pull/1) merged to `main` as `34a971e0876de717d6026172bddece01759b899b`. GitHub shows no formal reviews on that PR, so teammate review remains unverified.

| Brief hard case | Test ID and verified result |
| --- | --- |
| 1. Duplicate request returns same payment with one charge | `hard case 1: repeated request returns same reference and charges once` |
| 2. Slow ElectroCo gives Unknown, keeps the hold and notifies | `hard case 2: unknown keeps funds held and retries inquiry rather than paying again` |
| 3. AquaCo refusal releases hold and gives a clear failure SMS | `hard case 3: Aqua refusal releases hold and sends reason` |
| 4. Concurrent requests never overdraw | `hard case 4: 100 simultaneous payments never overdraw one wallet` |
| 5. SMS outage preserves payment; retries end undelivered | `hard case 5: outage retries SMS 3 times without rolling payment back` |
| 6. Duplicate TopUpNet callback is ignored and logged | `hard case 6: approved duplicate TopUpNet callback is ignored and logged` |
| 7. Settlement line for failed payment triggers reconciliation difference | `hard case 7: settlement flags a locally refunded payment without charging again` |
| 8. New test biller only changes adapter integration and configuration | `hard case 8: a newly registered adapter works via catalog configuration` |
| Daily outflow includes service fees | `daily limit includes service fees` |

**Unit / API / database totals:** 5 suites, 33 passed, 0 failed, 0 skipped. Command: `npm run test:cov -- --runInBand`; see `evidence/local-jest.txt`.
**Domain coverage:** 95.68% instrumented lines, 89.56% statements, 74.62% branches and 94.73% functions (`src/main.ts` excluded; 70% line threshold).
**Performance:** Isolated local Compose run offered 110 requests/s for 60 seconds with 100 connections; 6,566 completed payments in 60.53 seconds, 109.44/s average, 101/s minimum sampled rate, 283.354 ms p95, zero errors/timeouts/non-2xx, and all payments `COMPLETED`. See `evidence/performance-benchmark.json`. This synthetic local measurement is not a production capacity claim.
**Correctness / resilience:** 100 simultaneous payments on one wallet yielded exactly one completion, 99 rejections and a zero balance. ElectroCo inquiry/payment/idempotency succeeded while AquaCo was stopped; AquaCo recovered healthy after restart. Worker-restart queue drain and production failover remain unverified.
**TDD trace:** Three preserved red → green → refactor paths cover future settlement dates, returning biller refusal reasons, and explaining settlement-confirmed hold releases. Full commit IDs and targeted outputs are in `release-evidence.md`.

**Verified component check:** The local command `npx jest src/biller-integration/adapters.spec.ts --runInBand` passed 7/7 tests using the real mock HTTP servers and a local callback receiver. This is adapter-level evidence only: it does not certify database ledger outcomes, callback deduplication in Payment Processing, CI coverage or deployment.

## 5. ElectroCo v2 change request

The v2 mock changes field names, expects integer piasters, and requires an HMAC-SHA256 signature on each request. The adapter sends v2 fields, converts validated integer wire values to bigint piasters, and returns the same normalized results consumed by the app.

| v2-specific source | Change to inspect |
| --- | --- |
| `src/biller-integration/electroco.ts` | v2 routes, field names, integer piasters, HMAC signing, status translation |
| `mock-billers/server.py` | mock v2 contract and signature check; v1 mock routes remain available independently |
| `src/biller-integration/adapters.spec.ts` | live mock checks of signed v2, integer amounts and the timeout re-query |

This is the source-level footprint, not a verified v1-to-v2 Git diff. The v2 protocol details belong in the integration, not in Payment Processing or Wallet. The shared PostgreSQL suite and hosted CI pass; no live ElectroCo integration was performed.

## 6. CI/CD and deployment

Local lint/build passed. The Docker Compose stack was rebuilt from this worktree; all services became healthy, `/health` returned `{"status":"ok","db":"up"}`, the HTTP smoke and ElectroCo-during-AquaCo-outage smoke passed, and `npm run demo` completed with synthetic data. Hosted tests and Compose smoke passed at pushed head `429a4e0` (run 51608791491); the production deploy job was skipped by its main-only opt-in rule. A separate local Compose rollback to prior Phase 2 commit `cf41044` and back passed using a disposable migrated database; see `evidence/local-rollback.txt`. This does not verify a team-managed deployment or production database backup/restore. PR #1 is already merged, but GitHub has no review records, so arrange an actual teammate review. The final release tag remains outstanding.

## 7. AI lessons and remaining limitations

One actual AI mistake supplied by the team: the first backend stored AquaCo's refusal reason but returned only `Refunded` in the payment response. A test failed; the response was changed to expose the reason once the payment reached a final state, and the hard-case test now checks it. Together with the earlier ledger/schema inconsistency in prompt-log entry 5, two genuine wrong-answer examples are documented. The user supplied these team leads: Seif (Requirements and product), Mahmoud (Quality and DevOps), Momen (Architecture), and Aly (Backend and integration). Remaining limits include mock-only integrations, no live biller, no production failover evidence, no recorded demo, and no formal teammate review in GitHub.

## Submission check

Before submission, resolve the public-versus-private mismatch with the course/team; obtain a teammate review (PR #1 has none recorded); add original prompts/answers and teammate pattern critiques from team records if required; create the `final` tag only after review; record the accessible demo; and verify the course portal has this latest PDF. The user reports an upload, but this report was updated afterward.
