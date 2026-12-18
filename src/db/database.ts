import { Pool, PoolClient } from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, OnModuleDestroy } from '@nestjs/common';

@Injectable()
export class Database implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL });

  async tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async migrate() {
    const dir = process.env.MIGRATIONS_DIR ?? join(process.cwd(), 'db/migrations');
    const files = (await readdir(dir)).filter((x) => /^\d+.*\.sql$/.test(x)).sort();
    await this.tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(72719116)');
      await c.query('CREATE TABLE IF NOT EXISTS schema_migration (name text primary key)');
      for (const name of files) {
        if ((await c.query('SELECT 1 FROM schema_migration WHERE name=$1', [name])).rowCount) continue;
        const baseline = name === '001_initial_schema.sql' && (await c.query(
          "SELECT to_regclass('public.account') AS existing")).rows[0].existing;
        if (baseline) {
          const tables = ['account','wallet','biller','biller_service','payment','ledger_entry','payment_event','notification',
            'retry_job','refund_request','settlement_file','settlement_line','reconciliation_report','reconciliation_diff','audit_log','config_rule'];
          const verified = await c.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public' AND table_name=ANY($1::text[])", [tables]);
          if (verified.rows[0].n !== tables.length) throw new Error('Incomplete Phase 1 schema; back up and repair before migration');
        } else await c.query(await readFile(join(dir, name), 'utf8'));
        await c.query('INSERT INTO schema_migration VALUES($1)', [name]);
      }
      if (process.env.DEMO_MODE === '1') {
        await c.query("INSERT INTO account(phone,password_hash,role) VALUES('demo-admin','!demo-bootstrap','ADMIN') ON CONFLICT DO NOTHING");
      }
    });
  }
  async onModuleDestroy() { await this.pool.end(); }
}
