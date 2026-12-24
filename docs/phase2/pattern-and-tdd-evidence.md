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

1. Problem: a concrete symptom in prior code, or the documented gap if the pattern was absent from the Phase 1 snapshot. Do not invent a prior implementation.
2. Before: actual path, commit and short excerpt, or the commit/path evidence that the file did not exist.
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
| Adapter | The Phase 1 snapshot had no biller integration contract; a SOAP/JSON normalization boundary was needed for the Phase 2 mock providers. | `src/biller-integration/{adapter,electroco,aquaco,topupnet}.ts`. Check signature, amounts, normalization, and that timeout is Unknown. |
| Factory/registry | The Phase 1 snapshot had no provider registry or payment orchestration. | `src/biller-integration/index.ts`. The summarized Phase 2 Integration instruction requests an adapter factory; the new-biller API test registers without editing orchestration. |
| Strategy | The Phase 1 snapshot had no fee strategy module; Phase 2 needs fixed, percentage and tiered rules. | `src/fees/fees.ts`. Reuse charge/commission and exact rounding; test tier boundaries and promotion. |
| State transition policy | The Phase 1 snapshot had no payment state-transition module. | `src/payments/state.ts`. Only allowed transitions; Unknown cannot move directly to Refunded. |
| Chain of Responsibility | The Phase 1 snapshot had no fraud-policy module; Phase 2 requires ordered account, velocity, amount and daily-limit checks. | `src/policy/fraud.ts`. Each rule returns a reason or passes control to the next; wallet availability is verified inside its database transaction. |

The durable event queue and worker in `src/events/queue.ts` and `src/events/worker.ts` are additional design elements, not counted among the five patterns above.

## Before/after evidence recovered from Git

The Phase 1 tag is `6eb0af6760890c43230f03fa9589e55f821771d2`. Its `src/app.module.ts` imported only `HealthModule`, and `git ls-tree phase-1 src` contained no biller integration, fee strategy, payment-state policy or fraud-policy modules. Therefore the truthful before state for these five new patterns is that their owner files did not exist; there is no earlier implementation excerpt or demonstrated defect in equivalent code to quote.

The after excerpts below are from the current source. Tests are named exactly as they appear in the suite.

### Adapter

`src/biller-integration/adapter.ts` normalizes transport failures without treating them as definitive biller refusals:

```ts
export async function observedStatus(action: () => Promise<BillerStatus>): Promise<BillerStatus> {
  try {
    return await action();
  } catch {
    return 'unknown';
  }
}
```

`src/biller-integration/adapters.spec.ts`: `maps a connection failure conservatively`; the live mock-contract tests also cover SOAP/XML, HMAC-signed ElectroCo v2, integer piasters, timeout re-query and TopUpNet callback handling. Technical critique: preserving Unknown is financially safer than converting a transport error to failure; it depends on the worker eventually re-querying.

### Factory / registry

`src/biller-integration/index.ts` normalizes codes and fails explicitly for an unregistered provider:

```ts
register(code: string, adapter: BillerAdapter): void {
  this.adapters.set(code.trim().toUpperCase(), adapter);
}
get(code: string): BillerAdapter {
  const adapter = this.adapters.get(code.trim().toUpperCase());
  if (!adapter) throw new RangeError(`No adapter for biller code ${code}`);
  return adapter;
}
```

`src/biller-integration/adapters.spec.ts`: `resolves codes and permits another integration without payment changes`; E2E hard case 8 covers configured adapter onboarding. Technical critique: provider-specific behavior stays outside payment orchestration, but a production provider still needs an explicit registration and configuration.

### Strategy

`src/fees/fees.ts` selects a fixed, percentage or tiered fee function by configured kind:

```ts
const strategies: Record<string, FeeStrategy> = {
  FIXED: fixed, PERCENTAGE: percentage, TIERED: tiered,
};
```

`src/fees/fees.spec.ts`: `strategy respects thresholds, promotion and commission`, with exact integer-piaster arithmetic. Technical critique: the selection map keeps fee arithmetic separate from payment flow; the current unknown-kind fallback to `fixed` should be confirmed by the team because it can conceal invalid configuration.

### State-transition policy

`src/payments/state.ts` defines allowed transitions, including Unknown to a definitive result and Failed to Refunded:

```ts
SENT_TO_BILLER: ['COMPLETED', 'FAILED', 'UNKNOWN'],
UNKNOWN: ['COMPLETED', 'FAILED'],
FAILED: ['REFUNDED'],
```

`src/fees/fees.spec.ts`: `state guard cannot refund Unknown until definitive failure`. Technical critique: the explicit transition table makes the no-refund-from-Unknown invariant testable; each new state needs its legal exits added deliberately.

### Chain of Responsibility

`src/policy/fraud.ts` evaluates ordered rules and returns the first rejection reason:

```ts
const chain: Rule[] = [accountRule, velocityRule, amountRule, dailyLimitRule];
for (const rule of chain) {
  const found = rule(x, r);
  if (found) return found;
}
```

The current source expresses those four rules inline in `chain`. `src/fees/fees.spec.ts`: `fraud chain applies both daily limits and prior attempts`; `test/phase2.e2e.spec.ts`: `daily limit includes service fees`. Technical critique: the order defines which reason the customer receives when multiple rules fail, so order is part of the observable behavior.

## Prompt provenance and remaining human evidence

`docs/prompt-log.md` records the Phase 2 Integration instruction as a summary: expose an adapter factory with inquiry/pay/query, normalize signed ElectroCo v2 integer piasters, and treat TopUpNet acceptance as Unknown. This is relevant to the Adapter and Factory, but is not a verbatim transcript. The available prompt log does not retain a distinct original prompt and AI answer for Strategy, State-transition policy or Chain of Responsibility. The technical critiques above are source/test-based notes, not claims that a teammate made or approved them. Add the actual prompts/answers and teammate critique from team records if the rubric requires them. Role leads are listed in the report. PR #1 merged without GitHub review records, so teammate review remains unverified.
