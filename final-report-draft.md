# PayLink · Phase 2 final report draft

**Team and Phase 2 role leads:** Pending team confirmation; roles have not been assigned in this report.
**Repository:** https://github.com/MahmoudElbytar/paylink-  **Final tag:** Pending; no remote tag or release SHA verified.
**Demo:** Pending; no recording link or grader-access check available.

> Evidence worksheet: replace brackets with real results or explicitly say not run/not implemented. Remove this note only after review. Final PDF limit: 15 pages.

## 1. System and scope

PayLink is a NestJS backend for bill payment and wallet management. It keeps paid, failed, refunded and uncertain money movements distinct and integrates ElectroCo, AquaCo and TopUpNet mocks. The Phase 2 work builds on the TypeScript/PostgreSQL stack declared in Phase 1. List the features actually present on the release and mark any uncovered requirement. Cite the OpenAPI path, number of endpoints and number of database tables after verification.

## 2. Architecture

Explain the HTTP layer, payment and wallet logic, catalogue/fee policies, biller adapters, PostgreSQL, and the separately running notifications and reconciliation worker. Show one diagram with the transaction boundary and event flow. Describe how replay handling differs for the request, provider and worker. Explain why external calls do not happen while holding a wallet transaction. Link to ADRs 001–003 for the alternatives and data ownership discussion. Summarize the measured or unmeasured performance, availability and modifiability outcomes from the quality analysis.

## 3. Pattern catalogue

Use the five verified patterns and paths from `pattern-and-tdd-evidence.md`. Include the problem, before excerpt, actual AI refactor prompt and answer, critique and final code reference for each. If the final code uses a different pattern from the initial plan, report the actual pattern.

## 4. Tests and coverage

**Evidence revision and environment:** Implementation commit `265d41f3deff4f2e3a6f2ae826db9960b2004f86` on `phase-2`, Node 26.13.0, disposable PostgreSQL 16.16. GitHub Actions run [51608099263](https://github.com/MahmoudElbytar/paylink-/actions/runs/51608099263) passed `build-test` and `compose-smoke`; the main-only `deploy-local` job was skipped. Later changes are documentation-only.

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

**Unit / API / database totals:** 5 suites, 33 passed, 0 failed, 0 skipped. Command: `npm run test:cov -- --runInBand`; see `docs/phase2/evidence/local-jest.txt`.
**Domain coverage:** 95.68% instrumented lines, 89.56% statements, 74.62% branches and 94.73% functions (`src/main.ts` excluded; 70% line threshold).
**Performance:** Isolated local Compose run offered 110 requests/s for 60 seconds with 100 connections; 6,566 completed payments in 60.53 seconds, 109.44/s average, 101/s minimum sampled rate, 283.354 ms p95, zero errors/timeouts/non-2xx, and all payments `COMPLETED`. See `docs/phase2/evidence/performance-benchmark.json`. This synthetic local measurement is not a production capacity claim.
**Correctness / resilience:** 100 simultaneous payments on one wallet yielded exactly one completion, 99 rejections and a zero balance. ElectroCo inquiry/payment/idempotency succeeded while AquaCo was stopped; AquaCo recovered healthy after restart. Worker-restart queue drain and production failover remain unverified.
**TDD trace:** [three actual red → green → refactor paths; do not count a retrofitted test as red-first]

**Verified component check:** The local command `npx jest src/biller-integration/adapters.spec.ts --runInBand` passed 7/7 tests using the real mock HTTP servers and a local callback receiver. This is adapter-level evidence only: it does not certify database ledger outcomes, callback deduplication in Payment Processing, CI coverage or deployment.

## 5. ElectroCo v2 change request

The v2 mock changes field names, expects integer piasters, and requires an HMAC-SHA256 signature on each request. The adapter sends v2 fields, converts validated integer wire values to bigint piasters, and returns the same normalized results consumed by the app.

| v2-specific source | Change to inspect |
| --- | --- |
| `src/biller-integration/electroco.ts` | v2 routes, field names, integer piasters, HMAC signing, status translation |
| `mock-billers/server.py` | mock v2 contract and signature check; v1 mock routes remain available independently |
| `src/biller-integration/adapters.spec.ts` | live mock checks of signed v2, integer amounts and the timeout re-query |

This is the source-level footprint, not a verified v1-to-v2 Git diff. Add a dedicated before/after commit link if one exists and check its changed paths. The v2 protocol details belong in the integration, not in Payment Processing or Wallet. Add verified shared regression results once the final backend suite runs; do not imply a live ElectroCo integration.

## 6. CI/CD and deployment

Local lint/build passed. The Docker Compose stack was rebuilt from this worktree; all services became healthy, `/health` returned `{"status":"ok","db":"up"}`, the HTTP smoke and ElectroCo-during-AquaCo-outage smoke passed, and `npm run demo` completed with synthetic data. Hosted `build-test` and `compose-smoke` passed at implementation commit `265d41f3deff4f2e3a6f2ae826db9960b2004f86` ([run 51608099263](https://github.com/MahmoudElbytar/paylink-/actions/runs/51608099263)); the main-only deploy job was skipped. The earlier failed `main` run has no logs and remains unexplained. Team-laptop deployment, final release tag and rollback evidence remain to be supplied. See `deployment-comparison.md`.

## 7. AI lessons and remaining limitations

Report what was useful and what your team corrected using actual Phase 2 prompt-log counts. Explain at least one meaningful correction with code or test evidence, not a generic claim that AI saved time. Identify mock-only behavior, known missing tests, and anything not verified before submission. The running local stack does not prove production availability or real payment processing.

## Submission check

Verify the private repository permissions, teammate review, remote `final` tag, one final PDF on the course page, and demo access. The grader uses the commit under the tag, not untagged updates.
