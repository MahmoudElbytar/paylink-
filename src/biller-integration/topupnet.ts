import {
  BillerAdapter, BillerStatus, billerRequest, decimalAmount, jsonBody, mockHeaders, observedStatus,
} from './adapter';

export class TopUpNetAdapter implements BillerAdapter {
  readonly refusalReason = 'TopUpNet declined the mobile top-up.';
  private readonly url: string;
  constructor(url = process.env.TOPUP_URL ?? 'http://localhost:9103') {
    this.url = url.replace(/\/$/, '');
  }

  async inquiry(input: string): Promise<null> {
    const data = await billerRequest(this.url + `/inquiry?phone=${encodeURIComponent(input)}`,
      {}, 10_000, jsonBody);
    if (data.kind !== 'customer_entered_amount') throw new Error('Unexpected TopUpNet inquiry response');
    return null;
  }

  private status(data: Record<string, unknown>, ref: string): BillerStatus {
    if (data.reference !== ref) return 'unknown';
    if (data.status === 'success') return 'paid';
    if (data.status === 'failed') return 'failed';
    // 'accepted' acknowledges receipt only; completion comes by callback/query.
    return 'unknown';
  }

  async pay(ref: string, input: string, amount: bigint, timingMs: number): Promise<BillerStatus> {
    const body = JSON.stringify({ reference: ref, phone: input, amount: decimalAmount(amount) });
    return observedStatus(async () => this.status(await billerRequest(this.url + '/payments', {
      method: 'POST', body,
      headers: { 'Content-Type': 'application/json', ...mockHeaders(process.env.TOPUP_MOCK_MODE) },
    }, timingMs, jsonBody), ref));
  }

  async query(ref: string, timingMs: number): Promise<BillerStatus> {
    return observedStatus(async () => this.status(await billerRequest(
      this.url + `/payments/${encodeURIComponent(ref)}`, {}, timingMs, jsonBody,
    ), ref));
  }
}
