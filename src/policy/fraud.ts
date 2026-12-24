import { Rules, money } from './config';
export type Risk={blocked:boolean; blockedUntil:Date|null; now:Date; level:string; recent:number; daily:bigint; amount:bigint; fee:bigint; min:bigint; max:bigint};
type Rule=(x:Risk,r:Rules)=>string|undefined;
const chain:Rule[]=[
  (x)=>x.blocked || (x.blockedUntil && x.blockedUntil>x.now) ? 'Account is temporarily or administratively blocked' : undefined,
  (x,r)=>x.recent>=Number(r.velocity_max_payments)?'Velocity limit reached':undefined,
  (x)=>x.amount<x.min||x.amount>x.max?'Amount outside allowed single-payment limits':undefined,
  (x,r)=>x.daily+x.amount+x.fee>money(x.level==='VERIFIED'?r.daily_limit_verified_egp:r.daily_limit_basic_egp)?'Daily limit exceeded':undefined,
];
export function rejectReason(x:Risk,r:Rules) {
  for(const rule of chain) {const found=rule(x,r);if(found)return found;}
}
