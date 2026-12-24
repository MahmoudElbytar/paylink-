import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { PoolClient } from 'pg';
import { Actor, role } from '../accounts/accounts';
import { balances, entry } from '../accounts/ledger';
import { BillerFactory, BillerStatus } from '../biller-integration';
import { service } from '../catalog/catalog';
import { Database } from '../db/database';
import { enqueue } from '../events/queue';
import { charge, commission } from '../fees/fees';
import { audit, format, money, rules, textValue, uid } from '../policy/config';
import { rejectReason } from '../policy/fraud';
import { move, State } from './state';

type Pay={id:string;reference:string;account_id:string;agent_id:string|null;service_id:string;
 amount_piasters:string;fee_piasters:string;commission_piasters:string;state:State;bill_input:string;request_fingerprint:string};
const output=(p:Pay,reason?:string)=>({reference:p.reference,state:p.state,amount:format(BigInt(p.amount_piasters)),
 fee:format(BigInt(p.fee_piasters)),...(reason?{reason}:{})});
const refusalReason=(result:BillerStatus,detail?:string)=> result==='failed' ? (detail??'Biller refused payment') : undefined;
async function advance(c:PoolClient,p:Pay,state:State,reason:string) {
  const next=move(p.state,state);
  await c.query('UPDATE payment SET state=$2 WHERE id=$1',[p.id,next]);
  await c.query('INSERT INTO payment_event(payment_id,from_state,to_state,reason) VALUES($1,$2,$3,$4)',[p.id,p.state,next,reason]);
  p.state=next;
}
@Injectable()
export class Payments {
  factory=new BillerFactory();
  constructor(private readonly db:Database) {}
  async inquiry(p:Record<string,unknown>) {
    const input=textValue(p.input,'bill input'), sid=textValue(p.serviceId,'serviceId');
    const [s,r]=await this.db.tx(async c=>[await service(c,sid),await rules(c)] as const);
    const amount=(await this.factory.get(s.code).inquiry(input))??money(p.amount);
    const fee=charge(s.fee_kind,s.code,amount,r);
    return {amount:format(amount),fee:format(fee),total:format(amount+fee),serviceId:s.id};
  }
  async pay(a:Actor,key:string|undefined,p:Record<string,unknown>) {
    role(a,'CUSTOMER','AGENT');
    const idempotency=textValue(key,'Idempotency-Key',120);
    const input=textValue(p.input,'bill input');
    const sid=uid(p.serviceId);
    const amount=money(p.amount);
    if(amount<=0n) throw new BadRequestException('Amount must be positive');
    const agent=a.role==='AGENT'?a.id:null;
    const customer=agent?uid(p.accountId):a.id;
    const fingerprint=createHash('sha256').update(JSON.stringify([sid,input,format(amount),agent])).digest('hex');
    const prepared=await this.db.tx(async c=>{
      const {rows:[wallet]}=await c.query<{id:string}>('SELECT id FROM wallet WHERE account_id=$1 FOR UPDATE',[customer]);
      if(!wallet) throw new NotFoundException('Wallet unavailable');
      const {rows:[existing]}=await c.query<Pay>('SELECT * FROM payment WHERE account_id=$1 AND idempotency_key=$2',[customer,idempotency]);
      if(existing) {
        if(existing.request_fingerprint!==fingerprint) throw new ConflictException('Idempotency key belongs to a different payment');
        return {pay:existing};
      }
      const s=await service(c,sid), r=await rules(c);
      const adapter=this.factory.get(s.code);
      const {rows:[account]}=await c.query<{blocked:boolean; blocked_until:Date|null; verification_level:string}>(
        'SELECT blocked,blocked_until,verification_level FROM account WHERE id=$1 FOR UPDATE',[customer]);
      const now=new Date();
      const {rows:[counts]}=await c.query<{recent:number; daily:string}>(`
        SELECT count(*) FILTER (WHERE created_at>now()-($2::int * interval '1 second'))::int recent,
        coalesce(sum(amount_piasters+fee_piasters) FILTER (WHERE state IN ('FUNDS_HELD','SENT_TO_BILLER','UNKNOWN','COMPLETED')
          AND created_at >= (date_trunc('day',now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo')),0)::text daily
        FROM payment WHERE account_id=$1`,[customer,Number(r.velocity_window_seconds)]);
      const low=money(r.min_payment_egp),high=money(r.max_payment_egp);
      const min=BigInt(s.min_amount_piasters)>low?BigInt(s.min_amount_piasters):low;
      const max=BigInt(s.max_amount_piasters)<high?BigInt(s.max_amount_piasters):high;
      const fee=charge(s.fee_kind,s.code,amount,r,now);
      const result=rejectReason({blocked:account.blocked,blockedUntil:account.blocked_until,now,
        level:account.verification_level,recent:counts.recent,daily:BigInt(counts.daily),amount,fee,min,max},r);
      const {rows:[pay]}=await c.query<Pay>(`INSERT INTO payment(reference,idempotency_key,account_id,agent_id,service_id,
        amount_piasters,fee_piasters,state,bill_input,request_fingerprint,commission_piasters)
        VALUES($1,$2,$3,$4,$5,$6,$7,'INITIATED',$8,$9,$10) RETURNING *`,
        [randomUUID(),idempotency,customer,agent,s.id,amount.toString(),fee.toString(),input,fingerprint,
         agent?commission(fee,r).toString():'0']);
      await c.query("INSERT INTO payment_event(payment_id,to_state,reason) VALUES($1,'INITIATED','Payment requested')",[pay.id]);
      const b=await balances(c,wallet.id);
      const reason=result??(b.available<amount+fee?'Insufficient available funds':undefined);
      if(reason) {
        if(reason==='Velocity limit reached') {
          await c.query("UPDATE account SET blocked_until=now()+($2::int*interval '1 minute') WHERE id=$1",[customer,Number(r.velocity_block_minutes)]);
          await audit(c,customer,'VELOCITY_BLOCK',reason);
        }
        await advance(c,pay,'REJECTED',reason);
        await enqueue(c,'notify',pay.id+':rejected',{paymentId:pay.id,reason});
        return {pay,reason};
      }
      await entry(c,wallet.id,a.id,pay.id,'HOLD',-(amount+fee),amount+fee,'Hold before biller call');
      await advance(c,pay,'FUNDS_HELD','Wallet funds held');
      await advance(c,pay,'SENT_TO_BILLER','Biller dispatch initiated');
      await c.query("INSERT INTO retry_job(payment_id,run_at,attempt) VALUES($1,now()+($2::int*interval '1 second'),0)",
        [pay.id,Number(r.biller_timeout_seconds)+5]);
      return {pay,adapter,timeout:Number(r.biller_timeout_seconds)*1000};
    });
    if(!prepared.adapter) return output(prepared.pay,prepared.reason);
    let result:BillerStatus;
    try {result=await prepared.adapter.pay(prepared.pay.reference,input,amount,prepared.timeout);}
    catch {result='unknown';}
    const reason=refusalReason(result,prepared.adapter.refusalReason);
    const resolved=await this.resolve(prepared.pay.reference,result,reason);
    return output(resolved,resolved.state==='REFUNDED'?reason:undefined);
  }
  async resolve(reference:string,result:BillerStatus,reason?:string,callback=false):Promise<Pay> {
    return this.db.tx(async c=>{
      const {rows:[p]}=await c.query<Pay>('SELECT * FROM payment WHERE reference=$1 FOR UPDATE',[reference]);
      if(!p) throw new NotFoundException('Payment not found');
      if(callback) {
        const {rows:[b]}=await c.query<{code:string}>('SELECT b.code FROM biller_service s JOIN biller b ON b.id=s.biller_id WHERE s.id=$1',[p.service_id]);
        if(b?.code!=='TOPUPNET') throw new BadRequestException('Callback is not for a TopUpNet payment');
      }
      if(p.state!=='SENT_TO_BILLER' && p.state!=='UNKNOWN') {
        if(callback) await audit(c,null,'CALLBACK_IGNORED',reference+' '+p.state);
        return p;
      }
      if(result==='unknown') {
        if(p.state==='SENT_TO_BILLER') {
          await advance(c,p,'UNKNOWN','Waiting for definitive biller result');
          await enqueue(c,'notify',p.id+':unknown',{paymentId:p.id,reason:'Payment is being processed; funds remain held'});
          const r=await rules(c);
          for(const [i,delay] of r.retry_seconds.split(',').map(Number).entries()) {
            await c.query("INSERT INTO retry_job(payment_id,run_at,attempt) VALUES($1,now()+($2::int*interval '1 second'),$3) ON CONFLICT DO NOTHING",
              [p.id,delay,i+1]);
          }
        }
        return p;
      }
      const total=BigInt(p.amount_piasters)+BigInt(p.fee_piasters);
      const {rows:[wallet]}=await c.query<{id:string}>('SELECT id FROM wallet WHERE account_id=$1 FOR UPDATE',[p.account_id]);
      if(result==='paid') {
        await advance(c,p,'COMPLETED','Biller confirmed payment');
        await entry(c,wallet.id,p.account_id,p.id,'CHARGE',0n,-total,'Biller confirmed');
        const cut=BigInt(p.commission_piasters), net=BigInt(p.fee_piasters)-cut;
        if(net>0n) {
          const {rows:[w]}=await c.query<{id:string}>("SELECT w.id FROM wallet w JOIN account a ON a.id=w.account_id WHERE a.phone='system-fee-wallet'");
          await entry(c,w.id,null,p.id,'FEE_INCOME',net,0n,'Fee net of agent commission');
        }
        if(p.agent_id && cut>0n) {
          const {rows:[w]}=await c.query<{id:string}>('SELECT id FROM wallet WHERE account_id=$1 FOR UPDATE',[p.agent_id]);
          await entry(c,w.id,p.agent_id,p.id,'COMMISSION',cut,0n,'Commission on completed payment');
        }
        await enqueue(c,'notify',p.id+':completed',{paymentId:p.id,reason:'Biller confirmed payment'});
      } else {
        const failure=reason??'Biller definitively refused the payment';
        await advance(c,p,'FAILED',failure);
        await entry(c,wallet.id,p.account_id,p.id,'HOLD_RELEASE',total,-total,failure);
        await advance(c,p,'REFUNDED','Hold returned to wallet');
        await enqueue(c,'notify',p.id+':refunded',{paymentId:p.id,reason:failure});
      }
      await c.query("UPDATE retry_job SET status='DONE' WHERE payment_id=$1 AND status IN ('PENDING','RUNNING')",[p.id]);
      return p;
    });
  }
  async lookup(a:Actor,ref:string) {
    const {rows:[p]}=await this.db.pool.query<Pay>('SELECT * FROM payment WHERE reference=$1',[textValue(ref,'reference')]);
    if(!p || (!['ADMIN','SUPPORT'].includes(a.role) && p.account_id!==a.id && p.agent_id!==a.id)) throw new NotFoundException('Payment not found');
    return {...output(p),history:(await this.db.pool.query('SELECT from_state,to_state,reason,at FROM payment_event WHERE payment_id=$1 ORDER BY seq',[p.id])).rows};
  }
  async history(a:Actor) {
    return (await this.db.pool.query<Pay>('SELECT * FROM payment WHERE account_id=$1 OR agent_id=$1 ORDER BY created_at DESC LIMIT 100',[a.id])).rows.map(x=>output(x));
  }
}
