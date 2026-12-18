# PayLink · Phase 2 final report draft

**Team and Phase 2 role leads:** [requirements/product], [quality/DevOps], [architecture]
**Repository:** [private URL]  **Final tag:** [remote final link and verified commit]
**Demo:** [8-minute recording link, checked for grader access]

> Evidence worksheet: replace brackets with real results or explicitly say not run/not implemented. Remove this note only after review. Final PDF limit: 15 pages.

## 1. System and scope

PayLink is a NestJS backend for bill payment and wallet management. It keeps paid, failed, refunded and uncertain money movements distinct and integrates ElectroCo, AquaCo and TopUpNet mocks. The Phase 2 work builds on the TypeScript/PostgreSQL stack declared in Phase 1. List the features actually present on the release and mark any uncovered requirement. Cite the OpenAPI path, number of endpoints and number of database tables after verification.

## 2. Architecture

Explain the HTTP layer, payment and wallet logic, catalogue/fee policies, biller adapters, PostgreSQL, and the separately running notifications and reconciliation worker. Show one diagram with the transaction boundary and event flow. Describe how replay handling differs for the request, provider and worker. Explain why external calls do not happen while holding a wallet transaction. Link to ADRs 001–003 for the alternatives and data ownership discussion. Summarize the measured or unmeasured performance, availability and modifiability outcomes from the quality analysis.

## 3. Pattern catalogue

Use the five verified patterns and paths from `pattern-and-tdd-evidence.md`. Include the problem, before excerpt, actual AI refactor prompt and answer, critique and final code reference for each. If the final code uses a different pattern from the initial plan, report the actual pattern.

## 4. Tests and coverage

**Evidence revision and environment:** [SHA, versions, DB, actual CI run link]

| Brief hard case | Test ID and verified result |
| --- | --- |
| 1. Duplicate request returns same payment with one charge | [ ] |
| 2. Slow ElectroCo gives Unknown, keeps the hold and notifies | [ ] |
| 3. AquaCo refusal releases hold and gives a clear failure SMS | [ ] |
| 4. Concurrent requests never overdraw | [ ] |
| 5. SMS outage preserves payment; retries end undelivered | [ ] |
| 6. Duplicate TopUpNet callback is ignored and logged | [ ] |
| 7. Settlement line for failed payment triggers reconciliation difference | [ ] |
| 8. New test biller only changes adapter integration and configuration | [ ] |

**Unit / API / database totals:** [passed, failed, skipped by suite]
**Domain line coverage:** [actual percentage, scope and command; target above 70%]
**Performance:** [achieved rate for 60 seconds; p95/error count and environment; or not run]
**Correctness / resilience / audit evidence:** [invariants and measured results]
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

Document build, lint, tests, coverage artifact, image build, and actual main-to-local deployment. Give release SHA, run link and health-check output from the intended deployment environment. Label a simulated CI runner smoke test separately from an actual team-laptop or self-hosted deployment. Give the rollback step, backup and schema requirements. Include the local / VM / managed container comparison in `deployment-comparison.md`.

## 7. AI lessons and remaining limitations

Report what was useful and what your team corrected using actual Phase 2 prompt-log counts. Explain at least one meaningful correction with code or test evidence, not a generic claim that AI saved time. Identify mock-only behavior, known missing tests, and anything not verified before submission. The running local stack does not prove production availability or real payment processing.

## Submission check

Verify the private repository permissions, teammate review, remote `final` tag, one final PDF on the course page, and demo access. The grader uses the commit under the tag, not untagged updates.
