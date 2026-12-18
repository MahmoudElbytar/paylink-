import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Actor, role } from '../accounts/accounts';
import { Database } from '../db/database';
import { audit, money, rules, textValue, uid } from '../policy/config';
import { enqueue } from './queue';

const moneyRules=new Set(['daily_limit_basic_egp','daily_limit_verified_egp','min_payment_egp','max_payment_egp','fee_electricity_water_egp',
  'fee_topup_percent','fee_topup_min_egp','fee_internet_low_egp','fee_internet_high_egp','fee_internet_threshold_egp','agent_commission_percent']);
const integerRules=new Set(['velocity_max_payments','velocity_window_seconds','velocity_block_minutes','biller_timeout_seconds','notification_max_retries']);
@Injectable()
export class Operations {
  constructor(private readonly db:Database) {}
  async config(a:Actor) {role(a,'ADMIN');return this.db.tx(c=>rules(c));}
  async changeConfig(a:Actor,key:string,raw:unknown) {
    role(a,'ADMIN');
    const value=raw===''?'':textValue(raw,'value',100);
    let valid=false;
    if(moneyRules.has(key)) {
      const n=money(value);valid=!key.endsWith('percent') || n<=10000n;
    } else if(integerRules.has(key)) valid=/^\d{1,5}$/.test(value)&&Number(value)>0&&
      (key!=='biller_timeout_seconds'||Number(value)<=30);
    else if(key==='retry_seconds') valid=/^\d{1,5},\d{1,5},\d{1,5}$/.test(value) &&
      value.split(',').map(Number).every((n,i,ns)=>n>0&&(!i||n>ns[i-1]));
    else if(key==='promotion_biller') valid=/^[A-Z0-9_]*$/.test(value);
    else if(key==='promotion_start'||key==='promotion_end') valid=value===''||Number.isFinite(Date.parse(value));
    if(!valid)throw new BadRequestException('Unknown rule or invalid value');
    return this.db.tx(async c=>{
      const updated=await c.query('UPDATE config_rule SET value=$2 WHERE key=$1 RETURNING key,value',[key,value]);
      if(!updated.rowCount)throw new NotFoundException('Rule unavailable');
      await audit(c,a.id,'RULE_CHANGE',key+'='+value);
      return updated.rows[0];
    });
  }
  async settlement(a:Actor,p:Record<string,unknown>) {
    role(a,'ADMIN','SUPPORT');
    const code=textValue(p.billerCode,'billerCode');
    const date=textValue(p.businessDate,'businessDate',10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
      new Date(date).toISOString().slice(0,10)!==date) throw new BadRequestException('Use a valid YYYY-MM-DD date');
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(date>today)throw new BadRequestException('Settlement date cannot be in the future');
    if(p.complete!==true) throw new BadRequestException('Confirm the settlement file is final and complete');
    const csv=typeof p.csv==='string'?p.csv:'';
    if(!csv || csv.length>100000) throw new BadRequestException('Supply CSV text, at most 100 KB');
    const [header,...lines]=csv.trim().split(/\r?\n/);
    if(header.trim()!=='reference,amount')throw new BadRequestException('CSV header must be reference,amount');
    const seen=new Set<string>();
    const parsed=lines.map(l=>{
      const m=/^([\w-]{1,120}),(\d+(?:\.\d{1,2})?)$/.exec(l.trim());
      if(!m||seen.has(m[1]))throw new BadRequestException('Invalid or duplicate settlement line');
      seen.add(m[1]);return {reference:m[1],amount:money(m[2]).toString()};
    });
    return this.db.tx(async c=>{
      const {rows:[b]}=await c.query<{id:string}>('SELECT id FROM biller WHERE code=$1',[code.toUpperCase()]);
      if(!b)throw new NotFoundException('Biller unavailable');
      const {rows:[f]}=await c.query<{id:string}>('INSERT INTO settlement_file(biller_id,business_date) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',[b.id,date]);
      if(!f)throw new ConflictException('Settlement already uploaded for that day and biller');
      for(const l of parsed)await c.query('INSERT INTO settlement_line(file_id,biller_reference,amount_piasters) VALUES($1,$2,$3)',[f.id,l.reference,l.amount]);
      await audit(c,a.id,'SETTLEMENT_UPLOAD',f.id);
      await enqueue(c,'reconcile',f.id,{fileId:f.id});
      return {fileId:f.id,status:'QUEUED'};
    });
  }
  async reconciliation(a:Actor,id?:string) {
    role(a,'ADMIN','SUPPORT');
    const r=await this.db.pool.query(`SELECT f.id AS file_id,f.business_date,r.id AS report_id,r.generated_at,
      COALESCE(jsonb_agg(to_jsonb(d)) FILTER (WHERE d.id IS NOT NULL),'[]') diffs FROM settlement_file f
      LEFT JOIN reconciliation_report r ON r.file_id=f.id LEFT JOIN reconciliation_diff d ON d.report_id=r.id
      WHERE ($1::uuid IS NULL OR f.id=$1) GROUP BY f.id,r.id ORDER BY f.business_date DESC LIMIT 100`,[id?uid(id):null]);
    if(id&&!r.rowCount)throw new NotFoundException('Settlement unavailable');return id?r.rows[0]:r.rows;
  }
  async notifications(a:Actor) {
    return (await this.db.pool.query('SELECT n.channel,n.status,n.attempts,n.reason,p.reference FROM notification n JOIN payment p ON p.id=n.payment_id WHERE p.account_id=$1 OR p.agent_id=$1 ORDER BY n.id LIMIT 100',[a.id])).rows;
  }
  async auditLog(a:Actor) {role(a,'ADMIN','SUPPORT');return (await this.db.pool.query('SELECT * FROM audit_log ORDER BY at DESC LIMIT 100')).rows;}
}
