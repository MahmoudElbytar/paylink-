import { charge, commission } from './fees';
import { format, money } from '../policy/config';
import { rejectReason, Risk } from '../policy/fraud';
import { canMove, move } from '../payments/state';

const config={fee_electricity_water_egp:'2.50',fee_topup_percent:'1.5',fee_topup_min_egp:'1',
  fee_internet_threshold_egp:'200',fee_internet_low_egp:'2',fee_internet_high_egp:'4',
  agent_commission_percent:'40',velocity_max_payments:'5',daily_limit_basic_egp:'5000',daily_limit_verified_egp:'30000'};
describe('Domain rules',()=>{
  test('strict decimals and exact presentation',()=>{
    expect(money('350.00')).toBe(35000n);
    expect(format(-1n)).toBe('-0.01');
    for(const bad of ['1.234','-1',0.1,'1e3'])expect(()=>money(bad)).toThrow();
  });
  test('strategy respects thresholds, promotion and commission',()=>{
    expect(charge('PERCENTAGE','TOPUPNET',1000n,config)).toBe(100n);
    expect(charge('PERCENTAGE','TOPUPNET',20000n,config)).toBe(300n);
    expect(charge('TIERED','NETCO',20000n,config)).toBe(200n);
    expect(charge('TIERED','NETCO',20001n,config)).toBe(400n);
    expect(charge('FIXED','ELECTROCO',35000n,config)).toBe(250n);
    expect(commission(250n,config)).toBe(100n);
    const promo={...config,promotion_biller:'ELECTROCO',promotion_start:'2026-12-01',promotion_end:'2026-12-19'};
    expect(charge('FIXED','ELECTROCO',35000n,promo,new Date('2026-12-18'))).toBe(0n);
    expect(charge('FIXED','ELECTROCO',35000n,promo,new Date('2026-12-19'))).toBe(250n);
  });
  test('state guard cannot refund Unknown until definitive failure',()=>{
    expect(canMove('UNKNOWN','REFUNDED')).toBe(false);
    expect(move('UNKNOWN','FAILED')).toBe('FAILED');
    expect(move('FAILED','REFUNDED')).toBe('REFUNDED');
    expect(()=>move('COMPLETED','UNKNOWN')).toThrow();
  });
  test('fraud chain applies both daily limits and prior attempts',()=>{
    const x:Risk={blocked:false,blockedUntil:null,now:new Date(),level:'BASIC',recent:0,daily:499500n,amount:1000n,fee:0n,min:500n,max:1000000n};
    expect(rejectReason(x,config)).toBe('Daily limit exceeded');
    expect(rejectReason({...x,level:'VERIFIED'},config)).toBeUndefined();
    expect(rejectReason({...x,recent:5},config)).toBe('Velocity limit reached');
    expect(rejectReason({...x,blocked:true,recent:5},config)).toContain('blocked');
  });
});
