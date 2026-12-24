import { PoolClient } from 'pg';
export async function enqueue(c:PoolClient,type:string,key:string,payload:Record<string,unknown>) {
  await c.query('INSERT INTO event_queue(event_type,dedupe_key,payload) VALUES($1,$2,$3) ON CONFLICT(dedupe_key) DO NOTHING',
    [type,key,JSON.stringify(payload)]);
}
