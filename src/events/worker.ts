import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PoolClient } from 'pg';
import { Database } from '../db/database';
import { BillerStatus } from '../biller-integration';
import { Payments } from '../payments/payments';
import { rules, audit } from '../policy/config';
import { enqueue } from './queue';

type Job={id:string;payment_id:string;attempt:number;reference:string;state:string;code:string};
type Event={id:string;event_type:string;dedupe_key:string;payload:{paymentId?:string;reason?:string;fileId?:string;reference?:string;result?:BillerStatus}};

const settlementReason:Record<BillerStatus,string>={
  paid:'Matched the biller settlement',
  failed:'Absent from complete settlement after all biller re-queries',
  unknown:'Settlement has not resolved the payment',
};

@Injectable()
export class Worker implements OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private running?:Promise<unknown>;
  private readonly log=new Logger(Worker.name);
  constructor(private readonly db:Database,private readonly payments:Payments) {}
  start() {
    if(this.timer) return;
    this.timer=setInterval(()=>{
      if(!this.running) this.running=this.tick().catch((e:unknown)=>this.log.error(String(e))).finally(()=>{this.running=undefined;});
    },500);
  }
  async onModuleDestroy() {if(this.timer)clearInterval(this.timer); await this.running;}
  async tick() {await this.processEvent(); await this.retry();}
  async processEvent() {
    const pending=await this.db.tx(async c=>{
      const {rows:[e]}=await c.query<Event>("SELECT * FROM event_queue WHERE finished_at IS NULL AND available_at<=now() ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED");
      if(!e)return;
      if(e.event_type==='notify') {
        const sent=await this.notify(c,e);
        if(!sent) {
          await c.query("UPDATE event_queue SET available_at=now()+interval '2 seconds' WHERE id=$1",[e.id]);
          return;
        }
      } else if(e.event_type==='reconcile') {
        if(!e.payload.fileId)throw new Error('Invalid reconciliation event');
        await this.reconcile(c,e.payload.fileId);
      } else if(e.event_type==='resolve') {
        if(!e.payload.reference||!e.payload.result)throw new Error('Invalid resolution event');
        await c.query("UPDATE event_queue SET available_at=now()+interval '30 seconds' WHERE id=$1",[e.id]);
        return e;
      } else {
        await audit(c,null,'EVENT_UNHANDLED',e.event_type+' '+e.dedupe_key);
      }
      await c.query('UPDATE event_queue SET finished_at=now() WHERE id=$1',[e.id]);
    });
    if(pending?.payload.reference && pending.payload.result) {
      await this.payments.resolve(pending.payload.reference,pending.payload.result,
        settlementReason[pending.payload.result]);
      await this.db.pool.query('UPDATE event_queue SET finished_at=now() WHERE id=$1',[pending.id]);
    }
  }
  private async notify(c:PoolClient,e:Event) {
    const {paymentId,reason}=e.payload;
    if(!paymentId||!reason)throw new Error('Invalid notification event');
    const r=await rules(c);
    let pending=false;
    for(const channel of ['SMS','PUSH']) {
      await c.query('INSERT INTO notification(payment_id,channel,event_key,reason) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[paymentId,channel,e.dedupe_key,reason]);
      const {rows:[n]}=await c.query<{status:string;attempts:number;id:string}>(
        'SELECT id,status,attempts FROM notification WHERE event_key=$1 AND channel=$2 FOR UPDATE',[e.dedupe_key,channel]);
      if(n.status!=='PENDING')continue;
      const attempts=n.attempts+1;
      // Simulated provider, no real calls or personal data.
      const delivered=!(channel==='SMS' && process.env.DEMO_SMS_OUTAGE==='1');
      const status=delivered?'SENT':attempts>Number(r.notification_max_retries)?'UNDELIVERED':'PENDING';
      await c.query('UPDATE notification SET status=$2,attempts=$3 WHERE id=$1',[n.id,status,attempts]);
      if(status==='PENDING') pending=true;
    }
    return !pending;
  }
  private async reconcile(c:PoolClient,id:string) {
    const {rows:[file]}=await c.query<{biller_id:string; business_date:string}>(
      'SELECT biller_id,business_date::text FROM settlement_file WHERE id=$1',[id]);
    const {rows:[report]}=await c.query<{id:string}>('INSERT INTO reconciliation_report(file_id) VALUES($1) RETURNING id',[id]);
    const {rows:lines}=await c.query<{ref:string;amount:string;pid:string|null;state:string|null;expected:string|null}>(
      `SELECT l.biller_reference ref,l.amount_piasters amount,p.id pid,p.state,p.amount_piasters expected
       FROM settlement_line l LEFT JOIN (payment p JOIN biller_service s ON s.id=p.service_id AND s.biller_id=$2)
       ON p.reference=l.biller_reference WHERE l.file_id=$1`,[id,file.biller_id]);
    for(const l of lines) {
      const kind=!l.pid?'EXTERNAL_ONLY':l.amount!==l.expected?'AMOUNT_MISMATCH':
        ['FAILED','REFUNDED','REJECTED'].includes(l.state??'')?'SETTLED_FAILED':null;
      if(kind) await c.query('INSERT INTO reconciliation_diff(report_id,payment_id,kind,biller_reference) VALUES($1,$2,$3,$4)',[report.id,l.pid,kind,l.ref]);
      else if(l.state==='UNKNOWN') await enqueue(c,'resolve',id+':paid:'+l.ref,{reference:l.ref,result:'paid'});
    }
    const {rows:missing}=await c.query<{id:string;reference:string;state:string;exhausted:boolean}>(`
      SELECT p.id,p.reference,p.state,
      ((SELECT count(*) FROM retry_job r WHERE r.payment_id=p.id AND r.attempt>0 AND r.status='DONE')>=3) AS exhausted
      FROM payment p JOIN biller_service s ON s.id=p.service_id WHERE s.biller_id=$1
      AND (p.created_at AT TIME ZONE 'Africa/Cairo')::date=$2::date AND p.state IN ('COMPLETED','UNKNOWN')
      AND NOT EXISTS(SELECT 1 FROM settlement_line l WHERE l.file_id=$3 AND l.biller_reference=p.reference)`,
      [file.biller_id,file.business_date,id]);
    for(const p of missing) {
      await c.query('INSERT INTO reconciliation_diff(report_id,payment_id,kind,biller_reference) VALUES($1,$2,$3,$4)',
        [report.id,p.id,'NOT_IN_SETTLEMENT',p.reference]);
      if(p.state==='UNKNOWN' && p.exhausted)
        await enqueue(c,'resolve',id+':failed:'+p.reference,{reference:p.reference,result:'failed'});
    }
  }
  async retry() {
    const job=await this.db.tx(async c=>{
      const {rows:[j]}=await c.query<Job>(`SELECT j.id,j.payment_id,j.attempt,p.reference,p.state,b.code
      FROM retry_job j JOIN payment p ON p.id=j.payment_id JOIN biller_service s ON s.id=p.service_id
      JOIN biller b ON b.id=s.biller_id WHERE (j.status='PENDING' OR (j.status='RUNNING' AND j.lease_until<now()))
      AND j.run_at<=now() ORDER BY j.run_at LIMIT 1 FOR UPDATE OF j SKIP LOCKED`);
      if(!j)return;
      await c.query("UPDATE retry_job SET status='RUNNING',lease_until=now()+interval '60 seconds' WHERE id=$1",[j.id]);
      return j;
    });
    if(!job)return;
    if(job.state==='SENT_TO_BILLER' && job.attempt===0)
      await this.payments.resolve(job.reference,'unknown');
    if(job.state==='UNKNOWN' && job.attempt>0) {
      const {rows:[t]}=await this.db.pool.query<{value:string}>("SELECT value FROM config_rule WHERE key='biller_timeout_seconds'");
      let status:BillerStatus;
      try {status=await this.payments.factory.get(job.code).query(job.reference,Number(t.value)*1000);}
      catch {status='unknown';}
      if(status!=='unknown')await this.payments.resolve(job.reference,status);
    }
    await this.db.pool.query("UPDATE retry_job SET status='DONE' WHERE id=$1",[job.id]);
  }
}
