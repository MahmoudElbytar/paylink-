import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { Database } from '../db/database';
import { Actor, role } from '../accounts/accounts';
import { audit, money, textValue, uid } from '../policy/config';
export type Service={id:string; code:string; active:boolean; min_amount_piasters:string; max_amount_piasters:string; fee_kind:string};
export async function service(c:PoolClient,id:string) {
  const {rows:[s]}=await c.query<Service>(
    'SELECT s.id,b.code,b.active AND s.active AS active,b.min_amount_piasters,b.max_amount_piasters,s.fee_kind FROM biller_service s JOIN biller b ON b.id=s.biller_id WHERE s.id=$1',[uid(id)]);
  if(!s || !s.active) throw new NotFoundException('Biller service is unavailable');
  return s;
}
@Injectable()
export class Catalog {
  constructor(private readonly db:Database) {}
  async list(code?:string) {
    return (await this.db.pool.query('SELECT b.id,b.code,b.name,s.id service_id,s.name service,s.required_fields FROM biller b LEFT JOIN biller_service s ON s.biller_id=b.id AND s.active WHERE b.active AND ($1::text IS NULL OR b.code=$1) ORDER BY b.code,s.name',[code?.toUpperCase()??null])).rows;
  }
  async biller(a:Actor,id:string|undefined,p:Record<string,unknown>) {
    role(a,'ADMIN');
    return this.db.tx(async c=>{
      const name=textValue(p.name,'name');
      const min=money(p.minAmount),max=money(p.maxAmount);
      if(min<=0n || max<min) throw new BadRequestException('Invalid limits');
      const {rows:[b]}=id ? await c.query(
        'UPDATE biller SET name=$2,min_amount_piasters=$3,max_amount_piasters=$4,active=$5 WHERE id=$1 RETURNING *',
        [uid(id),name,min.toString(),max.toString(),p.active!==false]) : await c.query(
        'INSERT INTO biller(code,name,min_amount_piasters,max_amount_piasters) VALUES($1,$2,$3,$4) RETURNING *',
        [textValue(p.code,'code',32).toUpperCase(),name,min.toString(),max.toString()]);
      if(!b) throw new NotFoundException('Biller not found');
      await audit(c,a.id,'BILLER_CHANGE',String(b.id)); return b;
    });
  }
  async changeService(a:Actor,billerId:string,id:string|undefined,p:Record<string,unknown>) {
    role(a,'ADMIN'); return this.db.tx(async c=>{
      const name=textValue(p.name,'service');
      const fields=p.requiredFields;
      if(!Array.isArray(fields)||!fields.length||fields.some(x=>typeof x!=='string')||fields.length>10)
        throw new BadRequestException('Supply requiredFields as an array');
      if(!['FIXED','PERCENTAGE','TIERED'].includes(String(p.feeKind))) throw new BadRequestException('Invalid feeKind');
      const {rows:[s]}=id ? await c.query(
        'UPDATE biller_service SET name=$3,required_fields=$4,fee_kind=$5,active=$6 WHERE id=$1 AND biller_id=$2 RETURNING *',
        [uid(id),uid(billerId),name,JSON.stringify(fields),p.feeKind,p.active!==false]) : await c.query(
        'INSERT INTO biller_service(biller_id,name,required_fields,fee_kind) VALUES($1,$2,$3,$4) RETURNING *',
        [uid(billerId),name,JSON.stringify(fields),p.feeKind]);
      if(!s) throw new NotFoundException('Service not found');
      await audit(c,a.id,'SERVICE_CHANGE',String(s.id));return s;
    });
  }
}
