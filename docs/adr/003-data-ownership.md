# ADR 003: One PostgreSQL database with ownership by business module

Status: Phase 2 design decision.

## Context

PayLink must permit concurrent requests without an overdraw, retain an audit trail, and compare its payment records to settlement results. More than one process participates in the workflow.

## Options

| Option | Benefits | Costs |
| --- | --- | --- |
| Shared PostgreSQL instance, explicit logical ownership | Money and payment invariants can be committed together; foreign keys, uniqueness and recovery in one place | Requires reviews to keep other modules from editing the owner's data directly; database capacity is shared |
| Database per module | Explicit separation, independent schemas and capacity | Cross-database invariants, joins and recovery require protocols and reconciliation; more operational overhead for the course stack |
| Unrestricted writes to shared tables | Fast to prototype | Ownership becomes unclear and any module can bypass the ledger or state transition rules |

## Decision

Keep logical owners. Accounts and Wallet own account and ledger records; Payment Processing owns transitions and idempotency; Catalog owns biller and service metadata; Notifications owns delivery attempts; Reconciliation owns settlement records and reports. Reconciliation may request an authorized payment transition, but must not directly move funds. Record amounts as integer piasters, store immutable movement history, and derive wallet balances from ledger entries. Serialize competing wallet operations in the database and use unique keys where duplication would otherwise move money twice.

## Consequences and verification

Read-only reporting across tables is practical, but database privileges and functions should be reviewed before production use. Verify that each movement has actor/time/reason evidence and that duplicate or concurrent requests cannot write a second charge. Maintain schema changes as migrations; never change historic applied migrations silently.
