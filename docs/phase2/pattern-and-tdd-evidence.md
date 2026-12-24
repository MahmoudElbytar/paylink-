# Pattern and TDD evidence worksheet

Use these sections to collect evidence for the final report. A proposed pattern is not evidence that the final code uses it.

| Pattern | Problem to demonstrate | Exact owner file(s) |
| --- | --- | --- |
| Adapter | Convert biller-specific transport, fields, units and outcomes to a common contract | `src/biller-integration/adapter.ts`, `electroco.ts`, `aquaco.ts`, `topupnet.ts` |
| Factory / registry | Resolve the biller from a catalogue code without putting protocol logic in payment orchestration | `src/biller-integration/index.ts` |
| Strategy | Pick a fee/commission policy without changing how cash is reserved and captured | `src/fees/fees.ts` |
| State transition policy | Allow only legal transitions; do not refund Unknown on elapsed time alone | `src/payments/state.ts` |
| Chain of Responsibility | Apply ordered account, velocity, amount and daily-limit checks | `src/policy/fraud.ts` |

For **each of five patterns**, attach one short note:

1. Problem: a concrete symptom in the prior code.
2. Before: actual path, commit and short excerpt.
3. AI refactor: actual prompt and relevant answer; name the tool.
4. Critique: what you kept or changed and why; cite a genuine test or counterexample.
5. Final: actual path, commit and short excerpt; describe what behavior your test protects.

## Three genuine red → green → refactor traces

| Candidate feature | Red: test-only commit + failing output | Green: smallest code commit + passing output | Refactor: cleanup commit + passing output |
| --- | --- | --- | --- |
| Reject future settlement dates | `d6a1d8cb474e4cc9005d599a7b1f9f457a8d72df`; accepted 201, expected 400; `evidence/1r.txt` | `61ee27262764f8e9f7254014a7cb7cc2c0c357bb`; passed; `evidence/1g.txt` | `c82096fe4e65102e06bae3a1991d7d60a7a211cf`; passed after date-helper extraction; `evidence/1f.txt` |
| Expose biller refusal reason | `34fb9b6321ff19e9782b26d6c4ecfa73d5cda776`; missing response reason; `evidence/2r.txt` | `4592795a00f90d43742f2be6f691e1d4ee0f10f7`; passed; `evidence/2g.txt` | `5e6115c9a1a91358b43fdecdcebf235816e5b2b8`; passed after centralizing reason; `evidence/2f.txt` |
| Explain settlement-confirmed hold release | `9655cb4b2483fd5280201e4581d5aa1a31a43ab8`; vague reason; `evidence/3r.txt` | `e98a0e174586e34eb2a7d78614ac7d10e1b60962`; absence distinguished from paid match; `evidence/3g.txt` | `1ae1b58f379bcad39e6750e95e5d41d0c12d47d7`; explicit outcome map; `evidence/3f.txt` |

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

The durable event queue and worker in `src/events/queue.ts` and `src/events/worker.ts` are additional design elements, not counted among the five patterns above.

Actual prompt notes are in `docs/prompt-log.md`, and verified TDD commit IDs, outputs and paths are in `release-evidence.md`. The prompt log now records the two known wrong-answer examples, including the user-reported AquaCo refusal-response defect. The five-pattern assignment still needs before/after excerpts, the actual prompt and answer for each, and a genuine critique; the existing prompt log is not enough to claim those details. Role leads are listed in the report. PR #1 merged without GitHub review records, so teammate review remains unverified.
