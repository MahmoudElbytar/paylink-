import { BillerAdapter } from './adapter';
import { AquaCoAdapter } from './aquaco';
import { ElectroCoAdapter } from './electroco';
import { TopUpNetAdapter } from './topupnet';

export type { BillerAdapter, BillerStatus } from './adapter';

// Payment processing knows only the interface. A new adapter is registered here
// (or supplied in a test/service constructor) without changing payment states.
export class BillerFactory {
  private readonly adapters = new Map<string, BillerAdapter>();
  constructor() {
    this.register('ELECTROCO', new ElectroCoAdapter());
    this.register('AQUACO', new AquaCoAdapter());
    this.register('TOPUPNET', new TopUpNetAdapter());
  }

  register(code: string, adapter: BillerAdapter): void {
    this.adapters.set(code.trim().toUpperCase(), adapter);
  }

  get(code: string): BillerAdapter {
    const adapter = this.adapters.get(code.trim().toUpperCase());
    if (!adapter) throw new RangeError(`No adapter for biller code ${code}`);
    return adapter;
  }
}
