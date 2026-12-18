import { Rules, money } from '../policy/config';

type FeeStrategy = (amount:bigint, r:Rules) => bigint;
const fixed:FeeStrategy = (_amount,r) => money(r.fee_electricity_water_egp);
const percentage:FeeStrategy = (amount,r) => {
  const rate = money(r.fee_topup_percent);
  const rounded = (amount*rate + 5000n) / 10000n;
  const min = money(r.fee_topup_min_egp);
  return rounded < min ? min : rounded;
};
const tiered:FeeStrategy = (amount,r) => amount <= money(r.fee_internet_threshold_egp)
  ? money(r.fee_internet_low_egp) : money(r.fee_internet_high_egp);
const strategies:Record<string,FeeStrategy> = { FIXED:fixed, PERCENTAGE:percentage, TIERED:tiered };
export function charge(kind:string, code:string, amount:bigint, r:Rules, now=new Date()):bigint {
  if (code === r.promotion_biller && Date.parse(r.promotion_start) <= now.getTime()
      && Date.parse(r.promotion_end) > now.getTime()) return 0n;
  return (strategies[kind] ?? fixed)(amount,r);
}
export function commission(fee:bigint,r:Rules):bigint {
  return (fee*money(r.agent_commission_percent)+5000n)/10000n;
}
