# ADR 002: Use direct calls inside the core and a durable PostgreSQL event queue for the worker

Status: Phase 2 design decision. Verify the worker and the redelivery behavior on the submitted revision.

## Context

An SMS outage must not undo a completed payment. Reconciliation should consume a settlement submission without delaying the HTTP response. The local stack needs communication that survives process restarts.

## Options

| Option | Benefits | Costs |
| --- | --- | --- |
| Synchronous module calls or in-process emitter only | Immediate results and minimal infrastructure | Inline effects couple notification availability to payment; memory-only events can disappear when the app restarts |
| PostgreSQL-backed event queue and separate worker | Persist the event with the business transaction; worker can restart independently; no extra broker required for Compose | Polling adds latency and database load; row claiming, retries, and deduplication must be implemented |
| External broker, for example RabbitMQ | Separately scalable queue, routing and mature consumer features | An extra runtime dependency; still needs an outbox or equivalent to bridge the PostgreSQL commit and broker publish without losing events |

## Decision

Use direct calls for request-time validation, fees and funds reservation. Treat PostgreSQL as the event bus for notifications and reconciliation; a separate process claims and handles committed work. Persist retry state, let unresolved payment outcomes re-query rather than repay, and design consumers to handle redelivery safely. Do not promise exactly-once external delivery. A provider idempotency key is needed to guard the crash window between external delivery and local acknowledgement.

## Consequences and verification

A failing notification becomes a retry or terminal delivery record, not a change in payment state. A healthy app endpoint does not prove the worker is keeping up: monitor backlog age, retry counts and last successful processing. Verify by delaying or stopping the worker, generating a pending event, restarting it and checking resulting state and duplicate handling.
