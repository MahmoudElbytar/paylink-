import Decimal from 'decimal.js';

export class Money {
  private constructor(private readonly value: Decimal) {}
  static of(value: string | number) {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('Use an exact decimal string');
    const n = new Decimal(value);
    if (!n.isFinite()) throw new Error('Money must be finite');
    return new Money(n.toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
  }
  static fromPiasters(n: bigint) { return new Money(new Decimal(n.toString()).div(100)); }
  add(other: Money) { return new Money(this.value.plus(other.value)); }
  subtract(other: Money) { return new Money(this.value.minus(other.value)); }
  percent(rate: string) { return Money.of(this.value.times(rate).div(100).toString()); }
  isNegative() { return this.value.isNegative(); }
  lessThan(o: Money) { return this.value.lt(o.value); }
  equals(o: Money) { return this.value.eq(o.value); }
  toPiasters(): bigint { return BigInt(this.value.times(100).toFixed(0)); }
  toString(): string { return this.value.toFixed(2); }
}
