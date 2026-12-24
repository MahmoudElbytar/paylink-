# PayLink Phase 2 release evidence

## Verified in this workspace (2026-12-24)

- `npm run lint` and `npm run build` passed on Node 26.13.0.
- `npm run test:cov -- --runInBand` passed against a disposable PostgreSQL 16.16 database: five suites, 33 tests, zero failures or skips. Overall instrumented line coverage was 95.68% (`main.ts` excluded); statements 89.56%, branches 74.62%, functions 94.73%. See `docs/phase2/evidence/local-jest.txt`. This includes fee-inclusive daily-limit coverage and 100 parallel payments against one wallet: exactly one completed, 99 rejected, and no remaining balance.
- Docker Compose rebuilt the app, worker, database and all three mock billers from the current worktree; all services became healthy and `/health` returned `{"status":"ok","db":"up"}`. `node scripts/deploy-smoke.cjs` passed, covering health/OpenAPI, payment/idempotency, refund, async callback, notifications and reconciliation. The ElectroCo-only smoke also passed while AquaCo was stopped; AquaCo returned healthy afterward. `npm run demo` completed its synthetic ElectroCo, AquaCo and TopUpNet scenarios. These are local classroom-stack results, not GitHub CI or production results.
- The reproducible 60-second load run offered 110 requests/s against the isolated local Compose stack: 6,566 completed payments over 60.53 seconds, 109.44/s average, 101/s minimum sampled rate, 283.354 ms p95, and zero errors, timeouts or non-2xx responses. All responses were `COMPLETED`; see `docs/phase2/evidence/performance-benchmark.json`. The benchmark creates synthetic records and does not establish production capacity.
- GitHub Actions run [51608791491](https://github.com/MahmoudElbytar/paylink-/actions/runs/51608791491) passed for pushed head `429a4e0484fbc478273622b8ac6fcb7a1a5739b6` on `phase-2`: `build-test` (install, lint, build, 33 PostgreSQL-backed tests and coverage gate) and `compose-smoke` (healthy stack, HTTP payment/refund/worker flow, and ElectroCo with AquaCo stopped). The `deploy-local` job was skipped by its existing main-only opt-in condition. The implementation was unchanged from `265d41f`; the later commit updated CI evidence only.
- OpenAPI documents 30 operations (including service info and health); PostgreSQL migrations create 18 business tables plus their migration ledger.

## Genuine red, green and refactor evidence

Targeted PostgreSQL tests were run at each step. The red failures below are assertions, not build failures. These are the full commit IDs on the local `phase-2` branch; corresponding targeted outputs are in `evidence/`.

| Behavior | Red (test) | Green (implementation) | Refactor (passing) |
| --- | --- | --- | --- |
| Reject settlement before its future business date | `d6a1d8cb474e4cc9005d599a7b1f9f457a8d72df`; API accepted a future file (201, expected 400); `evidence/1r.txt` | `61ee27262764f8e9f7254014a7cb7cc2c0c357bb`; test passed; `evidence/1g.txt` | `c82096fe4e65102e06bae3a1991d7d60a7a211cf`; test passed after extracting Cairo date helper; `evidence/1f.txt` |
| Show definitive biller refusal reason in the payment response | `34fb9b6321ff19e9782b26d6c4ecfa73d5cda776`; response lacked reason; `evidence/2r.txt` | `4592795a00f90d43742f2be6f691e1d4ee0f10f7`; test passed; `evidence/2g.txt` | `5e6115c9a1a91358b43fdecdcebf235816e5b2b8`; test passed after centralizing the reason; `evidence/2f.txt` |
| Explain a hold release after a complete settlement confirms absence | `9655cb4b2483fd5280201e4581d5aa1a31a43ab8`; failure reason was vague; `evidence/3r.txt` | `e98a0e174586e34eb2a7d78614ac7d10e1b60962`; absence distinguished from a paid match; `evidence/3g.txt` | `1ae1b58f379bcad39e6750e95e5d41d0c12d47d7`; explicit outcome-to-reason map; `evidence/3f.txt` |

## Still requires team access or review

An earlier `main` run [50394175674](https://github.com/MahmoudElbytar/paylink-/actions/runs/50394175674) (commit `0268bf9c8a74151ceb20546edbc4a9e5fc82a92c`) failed before starting a job and has no logs; its cause remains unknown. PR [#1](https://github.com/MahmoudElbytar/paylink-/pull/1) later merged the Phase 2 branch, but GitHub shows no formal reviews, so teammate approval remains unverified. The repository is public by the user's choice although the brief specifies private; confirm this mismatch with the course/team. The user reports the course upload is complete, but verify that the portal contains the latest revised PDF. No demo recording is available. Actual team-laptop deployment and rollback remain unverified. The local mock environment does not prove production availability or real payment processing. Optional NetCo integration and completed-payment refund approvals were not implemented.

The Phase 2 branch is already merged into `main`; no separate patch application is needed. The team should review the merged implementation and verify the supplied role attribution and summarized AI incident, replace the course-portal PDF if it predates this revision, and record the demo. Create the final tag only from the revision the team actually reviews. Do not claim a team-laptop deployment, production behavior or live biller integration from the local/CI mock evidence.
