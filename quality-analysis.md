# Architecture quality analysis

The NestJS core and PostgreSQL worker make different trade-offs for the three main quality goals. The Phase 1 requirements define the targets. The measurements below are a reproducible plan, not a report of results.

| Goal | Why this design helps | Limitation and evidence to capture |
| --- | --- | --- |
| Performance | Direct in-process rule evaluation avoids unnecessary network calls. Short wallet transactions avoid keeping a row locked during biller I/O. The worker keeps SMS and settlement processing out of the request path. | A busy wallet still serializes, as it should. Ledger aggregations and event polling can compete for database capacity. With funded synthetic wallets and mock billers, run a steady 60-second test at 100 payments/s; record achieved rate, p95 end-to-end latency, error count, and environment. Label backlog separately from accepted rate. |
| Availability | A slow biller can return an Unknown outcome without releasing money; the durable retry survives restart. Delivery failure does not roll back payment. | App and database are still failure domains; local Compose offers no managed failover. Stop AquaCo, verify ElectroCo still works, then restart the worker and verify pending notification work drains. A healthy HTTP endpoint alone does not prove either biller or worker health. |
| Modifiability | Stable normalized biller results isolate transport-specific fields, units and signing. Fee and payment rules do not parse vendor payloads. Migrations version the persisted schema. | Verify with a dedicated change diff and contract tests. Add a test adapter and a configuration record, then show the wallet and payment modules did not change. Record the changed paths; a pattern diagram is not proof. |

Supporting checks: run parallel and replay cases for zero double charges/negative balances; compare ledger entries to actor/time/reason audit data; report domain line coverage from the CI job; inspect money boundary tests for exact piaster arithmetic; time a clean Compose start and record the result. Mark an unrun or failing check as such.
