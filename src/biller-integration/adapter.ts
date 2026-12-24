export type BillerStatus = 'paid' | 'failed' | 'unknown';

export interface BillerAdapter {
  readonly refusalReason?: string;
  inquiry(input: string): Promise<bigint | null>;
  pay(ref: string, input: string, amount: bigint, timingMs: number): Promise<BillerStatus>;
  query(ref: string, timingMs: number): Promise<BillerStatus>;
}

export function decimalAmount(amount: bigint): string {
  if (amount <= 0n) throw new RangeError('Amount must be positive');
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`;
}

export function parseDecimalAmount(value: string): bigint {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw new TypeError('Invalid EGP amount');
  const [pounds, cents = ''] = value.split('.');
  return BigInt(pounds) * 100n + BigInt(cents.padEnd(2, '0'));
}

export function mockHeaders(mode?: string): Record<string, string> {
  return mode ? { 'X-Mock-Mode': mode } : {};
}

export async function billerRequest<T>(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  decode: (response: Response) => Promise<T>,
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Biller responded HTTP ${response.status}`);
  return decode(response);
}

export async function jsonBody(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json();
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected a biller response object');
  }
  return value as Record<string, unknown>;
}

export async function observedStatus(action: () => Promise<BillerStatus>): Promise<BillerStatus> {
  try {
    return await action();
  } catch {
    // An unsuccessful round trip does not prove the biller rejected the payment.
    return 'unknown';
  }
}
