import { createHmac } from 'node:crypto';
import {
  BillerAdapter, BillerStatus, billerRequest, jsonBody, mockHeaders, observedStatus,
} from './adapter';

export class ElectroCoAdapter implements BillerAdapter {
  readonly refusalReason = 'ElectroCo declined the bill payment.';
  private readonly url: string;
  constructor(
    url = process.env.ELECTRO_URL ?? 'http://localhost:9101',
    private readonly secret = process.env.ELECTRO_MOCK_SECRET ?? 'local-demo-only',
  ) {
    this.url = url.replace(/\/$/, '');
  }

  private request(method: 'GET' | 'POST', path: string, timingMs: number, body = '') {
    const signature = createHmac('sha256', this.secret)
      .update(`${method}\n${path}\n${body}`).digest('hex');
    return billerRequest(this.url + path, {
      method,
      body: body || undefined,
      headers: { 'Content-Type': 'application/json', 'X-Signature': signature,
        ...mockHeaders(method === 'POST' ? process.env.ELECTRO_MOCK_MODE : undefined) },
    }, timingMs, jsonBody);
  }

  async inquiry(input: string): Promise<bigint> {
    const data = await this.request('GET', `/v2/inquiry?meterId=${encodeURIComponent(input)}`, 10_000);
    const due = data.duePiasters;
    if (typeof due !== 'number' || !Number.isSafeInteger(due) || due < 0) {
      throw new TypeError('ElectroCo returned invalid integer piasters');
    }
    return BigInt(due);
  }

  private status(data: Record<string, unknown>, ref: string): BillerStatus {
    if (data.transactionId !== ref) return 'unknown';
    return data.result === 'paid' || data.result === 'failed' ? data.result : 'unknown';
  }

  async pay(ref: string, input: string, amount: bigint, timingMs: number): Promise<BillerStatus> {
    // The v2 wire format is a JSON integer. Do not round an out-of-range amount.
    if (amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new RangeError('ElectroCo amount is not a positive safe integer');
    }
    const body = JSON.stringify({ meterId: input, transactionId: ref, amountPiasters: Number(amount) });
    return observedStatus(async () => this.status(await this.request('POST', '/v2/payments', timingMs, body), ref));
  }

  async query(ref: string, timingMs: number): Promise<BillerStatus> {
    return observedStatus(async () =>
      this.status(await this.request('GET', `/v2/payments/${encodeURIComponent(ref)}`, timingMs), ref));
  }
}
