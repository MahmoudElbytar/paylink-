import { PoolClient } from 'pg';
import { audit } from '../policy/config';
export async function balances(c:PoolClient,wallet:string) {
  const { rows:[row] }=await c.query<{a:string; h:string}>(
    'SELECT coalesce(sum(available_delta_piasters),0)::text a, coalesce(sum(held_delta_piasters),0)::text h FROM ledger_entry WHERE wallet_id=$1',[wallet]);
  return {available:BigInt(row.a),held:BigInt(row.h)};
}
export async function entry(c:PoolClient, wallet:string, actor:string|null, pay:string|null, kind:string,
  available:bigint, held:bigint, reason:string) {
  await c.query('INSERT INTO ledger_entry(wallet_id,payment_id,entry_type,available_delta_piasters,held_delta_piasters) VALUES($1,$2,$3,$4,$5)',
    [wallet,pay,kind,available.toString(),held.toString()]);
  await audit(c,actor,'LEDGER_'+kind,JSON.stringify({wallet,payment:pay,available:available.toString(),held:held.toString(),reason}));
}
