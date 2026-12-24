# ADR 001: Keep the payment core in a modular monolith

Status: Phase 2 design decision. See the final report for verified implementation and test evidence.

## Context

PayLink must keep payment state, wallet holds and ledger movements consistent. The app must support three mock billers that behave differently, run with Docker Compose, and let the team change an integration without changing the wallet. Phase 1 already declared NestJS and PostgreSQL.

## Options

| Option | Benefits | Costs |
| --- | --- | --- |
| Layered NestJS modular monolith | Establishes a clear HTTP, domain and persistence boundary; a single PostgreSQL transaction protects the money path; simpler Compose and local testing | Deploys the core together; module boundaries rely on interfaces, code review and tests |
| Independent Wallet, Payments and Biller services | Independent deployments and scaling; separate fault domains | Cross-service money movements need coordination and compensation; partial failures, retries and local setup are harder to reason about |

## Decision

Keep the synchronous core as a layered NestJS app. Controllers translate HTTP input and output. Business modules own the rules and call a stable biller integration interface. PostgreSQL protects invariants and persists state and an audit record. Keep outbound biller calls outside the wallet transaction. Split notification and reconciliation execution into a separate worker consuming durable events (ADR 002), without splitting the core money transaction.

## Consequences and verification

Transaction correctness is easier to test than with a distributed payment core. The app and database remain a shared failure domain for the core. Exercise concurrent wallet requests against a real database and inspect the ElectroCo change diff to verify the architecture boundary. Publish measurements rather than treating this decision as proof of throughput or availability.
