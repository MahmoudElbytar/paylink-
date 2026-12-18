# Pattern and TDD evidence worksheet

Use these sections to collect evidence for the final report. A proposed pattern is not evidence that the final code uses it.

| Pattern candidate | Problem to demonstrate | Map to exact owner folder/file |
| --- | --- | --- |
| Adapter | Convert biller-specific transport, fields, units and outcomes to a common contract | [verify integration adapter paths] |
| Factory | Resolve the right biller implementation from a catalogue code without putting protocol logic in payment orchestration | [verify integration registry/factory] |
| Strategy | Pick a fee/commission policy without changing how cash is reserved and captured | [verify fee policy paths] |
| State | Allow only legal transitions; do not refund Unknown on elapsed time alone | [verify payment state policy path] |
| Chain of Responsibility, Observer or Command | Choose one actually used; show ordered fraud checks, subscribed domain effects or durable re-query commands | [verify chosen pattern and path] |

For **each of five patterns**, attach one short note:

1. Problem: a concrete symptom in the prior code.
2. Before: actual path, commit and short excerpt.
3. AI refactor: actual prompt and relevant answer; name the tool.
4. Critique: what you kept or changed and why; cite a genuine test or counterexample.
5. Final: actual path, commit and short excerpt; describe what behavior your test protects.

## Three genuine red → green → refactor traces

| Candidate feature | Red: test-only commit + failing output | Green: smallest code commit + passing output | Refactor: cleanup commit + passing output |
| --- | --- | --- | --- |
| Retry/idempotency | [SHA, test, expected failure] | [SHA, result] | [SHA, result] |
| Payment hold lifecycle | [SHA, test, expected failure] | [SHA, result] | [SHA, result] |
| Typed biller contract or notification retries | [SHA, test, expected failure] | [SHA, result] | [SHA, result] |

If the implementation exists before a test, list that test in the ordinary results, not in this table as red-first evidence. If still needed, follow red → green → refactor now for genuinely unimplemented smaller features. Use a merge method that preserves the history; a squash of the entire feature branch could hide these commits on the graded tag. Name the AI tool in any commit as specified by the actual brief. Have a teammate review each PR.

## Prompt log continuation

Append only real exchanges to `docs/prompt-log.md`, with date, author, stage, actual tool, prompt and outcome. Count Phase 2 entries and actual suggestions fixed/rejected before quoting those numbers. The required target is at least five new entries and at least five rejected or fixed AI suggestions, not five generic comments. Examples of judgments to look for in your own record: timeout incorrectly refunded a hold; test floated a money value; event was only stored in memory; repeated callback charged twice; code tied shared workflow to an ElectroCo v2 field.

## Implemented patterns

| Pattern | Before and concern | Final path and review point |
| --- | --- | --- |
| Adapter | No runtime biller contract in the Phase 1 snapshot. A single direct HTTP call cannot handle SOAP and JSON consistently. | `src/biller-integration/{adapter,electroco,aquaco,topupnet}.ts`. Check signature, amounts, normalization, and that timeout is Unknown. |
| Factory/registry | Provider lookup inside payment orchestration would tie domain logic to every provider. | `src/biller-integration/index.ts`. The actual setup prompt asked for one factory interface; the new-biller API test registers without editing orchestration. |
| Strategy | Conditional fee arithmetic in the workflow would duplicate rules at inquiry and pay. | `src/fees/fees.ts`. Reuse charge/commission and exact rounding; test tier boundaries and promotion. |
| State transition policy | The initial schema checked allowed state names, not transitions between them. | `src/payments/state.ts`. Only allowed transitions; Unknown cannot move directly to Refunded. |
| Chain of Responsibility | Scattering account, rate and daily checks would make priority and reason unclear. | `src/policy/fraud.ts`. Each rule returns a reason or passes control to the next; wallet availability is verified inside its database transaction. |
| Event consumer | Direct SMS or CSV processing inside a payment call would couple outcomes to those side effects. | `src/events/{queue,worker}.ts`. Durable event consumption and retry without changing a settled wallet when a notification fails. |

Actual prompt notes are in `docs/prompt-log.md`, and verified TDD titles, outputs and paths are in `release-evidence.md`. Team-specific before/after excerpts and critique still need teammate review.
