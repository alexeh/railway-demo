import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool, type QueryResultRow } from 'pg';
import { errorMessage } from './errors';

const DEFAULT_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5432/railway_demo';

@Injectable()
export class Db implements OnModuleDestroy {
  private readonly logger = new Logger(Db.name);
  private readonly pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
    if (!process.env.DATABASE_URL) {
      this.logger.warn(`DATABASE_URL is not set, using ${DEFAULT_DATABASE_URL}`);
    }
    this.pool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    });
    this.pool.on('error', (error) => {
      this.logger.warn(`postgres pool error: ${errorMessage(error)}`);
    });
  }

  async query<T extends QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const result = await this.pool.query<T>(sql, params);
    return result.rows;
  }

  async healthy(): Promise<boolean> {
    try {
      await this.pool.query('select 1');
      return true;
    } catch (error) {
      this.logger.warn(`postgres is unreachable: ${errorMessage(error)}`);
      return false;
    }
  }

  async applySchema(): Promise<void> {
    const file = this.locateSchema();
    if (!file) {
      this.logger.warn('db/schema.sql not found, skipping schema bootstrap');
      return;
    }
    const sql = readFileSync(file, 'utf8').trim();
    if (sql.length === 0) {
      this.logger.warn(`${file} is empty, skipping schema bootstrap`);
      return;
    }
    try {
      await this.pool.query(sql);
      this.logger.log(`schema applied from ${file}`);
    } catch (error) {
      this.logger.warn(`could not apply schema: ${errorMessage(error)}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end().catch(() => undefined);
  }

  private locateSchema(): string | undefined {
    return [
      join(process.cwd(), 'db', 'schema.sql'),
      join(__dirname, '..', 'db', 'schema.sql'),
      join(__dirname, '..', '..', 'db', 'schema.sql'),
    ].find((candidate) => existsSync(candidate));
  }
}
