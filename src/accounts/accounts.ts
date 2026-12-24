import { Injectable, BadRequestException, ConflictException, UnauthorizedException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Database } from '../db/database';
import { audit, money, format, textValue, uid } from '../policy/config';
import { balances, entry } from './ledger';

const derive=promisify(scrypt);
const tokenHash=(t:string)=>createHash('sha256').update(t).digest('hex');
export type Actor={id:string; role:'CUSTOMER'|'AGENT'|'SUPPORT'|'ADMIN'};
export function role(a:Actor,...allowed:Actor['role'][]) {
  if(!allowed.includes(a.role)) throw new ForbiddenException('Role is not allowed');
}
@Injectable()
export class Accounts {
  constructor(private readonly db:Database) {}
  async register(p:Record<string,unknown>) {
    const phone=textValue(p.phone,'phone',30);
    const password=textValue(p.password,'password',128);
    if (password.length<8) throw new BadRequestException('Use at least 8 password characters');
    const salt=randomBytes(16);
    const hash=salt.toString('hex')+':'+(await derive(password,salt,64) as Buffer).toString('hex');
    return this.db.tx(async c=>{
      const {rows:[a]}=await c.query<Actor>("INSERT INTO account(phone,password_hash,role) VALUES($1,$2,'CUSTOMER') ON CONFLICT DO NOTHING RETURNING id,role",[phone,hash]);
      if(!a) throw new ConflictException('Account already exists');
      await c.query('INSERT INTO wallet(account_id) VALUES($1)',[a.id]);
      await audit(c,a.id,'REGISTER','Basic account created');
      return {...a,verification:'BASIC'};
    });
  }
  async login(p:Record<string,unknown>) {
    const phone=textValue(p.phone,'phone',30), password=textValue(p.password,'password',128);
    const {rows:[a]}=await this.db.pool.query<Actor&{password_hash:string}>('SELECT id,role,password_hash FROM account WHERE phone=$1',[phone]);
    let ok=false;
    if(a?.password_hash==='!demo-bootstrap') ok=process.env.DEMO_MODE==='1' && password==='paylink-demo-password';
    else if(a) {
      const [salt,hash]=a.password_hash.split(':');
      if(salt && hash && /^[a-f0-9]{128}$/.test(hash)) {
        const actual=await derive(password,Buffer.from(salt,'hex'),64) as Buffer;
        ok=timingSafeEqual(actual,Buffer.from(hash,'hex'));
      }
    }
    if(!a || !ok) throw new UnauthorizedException('Invalid login');
    const token=randomBytes(32).toString('hex');
    await this.db.pool.query("INSERT INTO session_token VALUES($1,$2,now()+interval '12 hours')",[tokenHash(token),a.id]);
    return {token,id:a.id,role:a.role};
  }
  async actor(auth:string|undefined):Promise<Actor> {
    if (!auth || !/^Bearer [a-f0-9]{64}$/.test(auth)) throw new UnauthorizedException('Use a Bearer token');
    const {rows:[a]}=await this.db.pool.query<Actor>('SELECT a.id,a.role FROM session_token s JOIN account a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now()',[tokenHash(auth.slice(7))]);
    if(!a) throw new UnauthorizedException('Invalid or expired session');
    return a;
  }
  async wallet(a:Actor,history=false) {
    return this.db.tx(async c=>{
      const {rows:[w]}=await c.query<{id:string}>('SELECT id FROM wallet WHERE account_id=$1',[a.id]);
      if(!w) throw new NotFoundException('Wallet unavailable');
      if(history) return (await c.query('SELECT entry_type,payment_id,available_delta_piasters,held_delta_piasters,created_at FROM ledger_entry WHERE wallet_id=$1 ORDER BY created_at DESC LIMIT 100',[w.id])).rows;
      const b=await balances(c,w.id); return {available:format(b.available),held:format(b.held),currency:'EGP'};
    });
  }
  async topup(a:Actor,p:Record<string,unknown>) {
    const amount=money(p.amount);
    if(amount<=0n || amount>1000000n) throw new BadRequestException('Invalid top-up amount');
    if(p.method!=='card' && p.method!=='cash') throw new BadRequestException('Use simulated card or agent cash');
    if(p.method==='cash') role(a,'AGENT');
    const id=p.method==='cash' ? uid(p.accountId) : a.id;
    return this.db.tx(async c=>{
      const {rows:[w]}=await c.query<{id:string}>('SELECT id FROM wallet WHERE account_id=$1 FOR UPDATE',[id]);
      if(!w) throw new NotFoundException('Wallet unavailable');
      await entry(c,w.id,a.id,null,'TOPUP',amount,0n,'Simulated '+String(p.method));
      const b=await balances(c,w.id);return {available:format(b.available),held:format(b.held)};
    });
  }
  async manage(a:Actor,id:string,action:string,p:Record<string,unknown>={}) {
    if(action==='role') role(a,'ADMIN'); else role(a,'ADMIN','SUPPORT');
    return this.db.tx(async c=>{
      const sql=action==='verify'?"verification_level='VERIFIED'":action==='block'
        ?'blocked=true':action==='unblock'?'blocked=false,blocked_until=null':'role=$2';
      if(action==='role' && !['CUSTOMER','AGENT','SUPPORT','ADMIN'].includes(String(p.role))) throw new BadRequestException('Invalid role');
      const {rows:[result]}=await c.query('UPDATE account SET '+sql+' WHERE id=$1 RETURNING id,role,verification_level,blocked',
        action==='role'?[uid(id),p.role]:[uid(id)]);
      if(!result) throw new NotFoundException('Account unavailable');
      await audit(c,a.id,'ACCOUNT_'+action.toUpperCase(),id);
      return result;
    });
  }
}
