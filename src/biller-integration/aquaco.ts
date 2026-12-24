import {
  BillerAdapter, BillerStatus, billerRequest, decimalAmount, mockHeaders, observedStatus,
  parseDecimalAmount,
} from './adapter';

function xmlText(input: string): string {
  return input.replace(/[<>&'"]/g, char => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
  })[char] ?? char);
}

// The local mock has a fixed, flat schema. Only read expected numeric fields.
// This does not resolve entities, load DTDs, or accept arbitrary XML tags.
function code(xml: string): string | undefined {
  if (!/^\s*<PaymentResult>[\s\S]*<\/PaymentResult>\s*$/.test(xml)) return undefined;
  return /<Code>(\d{2})<\/Code>/.exec(xml)?.[1];
}

export class AquaCoAdapter implements BillerAdapter {
  readonly refusalReason = 'AquaCo refused the payment. Check that the amount does not exceed the water bill.';
  private readonly url: string;
  constructor(url = process.env.AQUA_URL ?? 'http://localhost:9102') {
    this.url = url.replace(/\/$/, '');
  }

  private post(body: string, timingMs: number, isPayment = false): Promise<string> {
    return billerRequest(this.url + '/soap', {
      method: 'POST', body,
      headers: { 'Content-Type': 'application/xml',
        ...mockHeaders(isPayment ? process.env.AQUA_MOCK_MODE : undefined) },
    }, timingMs, response => response.text());
  }

  async inquiry(input: string): Promise<bigint> {
    const xml = await this.post(`<Inquiry><CustomerNo>${xmlText(input)}</CustomerNo></Inquiry>`, 10_000);
    const due = /<DueAmount>(\d+(?:\.\d{1,2})?)<\/DueAmount>/.exec(xml)?.[1];
    if (code(xml) !== '00' || due === undefined) throw new Error('AquaCo did not return an amount');
    return parseDecimalAmount(due);
  }

  private status(xml: string, ref: string): BillerStatus {
    const sentRef = /<PaymentRef>([^<]*)<\/PaymentRef>/.exec(xml)?.[1]?.replace(
      /&(lt|gt|amp|apos|quot);/g, (_entity: string, name: string) =>
        ({ lt: '<', gt: '>', amp: '&', apos: "'", quot: '"' })[name] ?? '',
    );
    if (sentRef !== ref) return 'unknown';
    const result = code(xml);
    return result === '00' ? 'paid' : result === '41' ? 'failed' : 'unknown';
  }

  async pay(ref: string, input: string, amount: bigint, timingMs: number): Promise<BillerStatus> {
    const body = `<Payment><CustomerNo>${xmlText(input)}</CustomerNo><PaymentRef>${xmlText(ref)}</PaymentRef>` +
      `<PayAmount>${decimalAmount(amount)}</PayAmount></Payment>`;
    return observedStatus(async () => this.status(await this.post(body, timingMs, true), ref));
  }

  async query(ref: string, timingMs: number): Promise<BillerStatus> {
    const body = `<Status><PaymentRef>${xmlText(ref)}</PaymentRef></Status>`;
    return observedStatus(async () => this.status(await this.post(body, timingMs), ref));
  }
}
