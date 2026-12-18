import { BadRequestException } from '@nestjs/common';
import { PoolClient } from 'pg';

export type Rules = Record<string,string>;
export async function rules(c: PoolClient): Promise<Rules> {
  const { rows } = await c.query<{key:string; value:string}>('SELECT key,value FROM config_rule');
  return Object.fromEntries(rows.map(({key,value}) => [key,value]));
}
export function textValue(value: unknown, label: string, max=160): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new BadRequestException(label + ' is required');
  return value.trim();
}
export function uid(value: unknown): string {
  const x = textValue(value, 'id', 36);
  if (!/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(x)) throw new BadRequestException('Invalid ID');
  return x;
}
export function money(value: unknown): bigint {
  if (typeof value !== 'string' || !/^\d{1,9}(\.\d{1,2})?$/.test(value))
    throw new BadRequestException('Money must be an exact decimal string, e.g. "350.00"');
  const [p, q=''] = value.split('.');
  return BigInt(p) * 100n + BigInt(q.padEnd(2,'0') || '0');
}
export function format(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  const n = value < 0n ? -value : value;
  return sign + (n/100n).toString() + '.' + (n%100n).toString().padStart(2,'0');
}
export async function audit(c: PoolClient, actor: string | null, action: string, reason: string) {
  await c.query('INSERT INTO audit_log(actor_id,action,reason) VALUES($1,$2,$3)', [actor,action,reason]);
}

// Keep settlement acceptance and reporting aligned to the service business clock.
export function cairoDate(now=new Date()):string {
  return new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',
  }).format(now);
}
