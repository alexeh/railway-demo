import { Controller, Get } from '@nestjs/common';
import { Cache } from './redis';
import { Db } from './db';
import { Storage } from './storage';
import { CatalogService, type Model, type Stats } from './catalog.service';
import { environmentName } from './environment';

const HEALTH_CHECK_TIMEOUT_MS = 3000;

type Health = {
  ok: boolean;
  db: boolean;
  redis: boolean;
  bucket: boolean;
  environment: string;
};

@Controller()
export class AppController {
  constructor(
    private readonly db: Db,
    private readonly cache: Cache,
    private readonly storage: Storage,
    private readonly catalog: CatalogService,
  ) {}

  @Get('health')
  async health(): Promise<Health> {
    const [db, redis, bucket] = await Promise.all([
      this.check(() => this.db.healthy()),
      this.check(() => this.cache.healthy()),
      this.check(() => this.storage.healthy()),
    ]);
    return { ok: db && redis && bucket, db, redis, bucket, environment: environmentName() };
  }

  @Get('stats')
  async stats(): Promise<Stats> {
    return this.catalog.stats();
  }

  @Get('model')
  async model(): Promise<Model> {
    return this.catalog.model();
  }

  private async check(probe: () => Promise<boolean>): Promise<boolean> {
    const timeout = new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), HEALTH_CHECK_TIMEOUT_MS).unref();
    });
    try {
      return await Promise.race([probe(), timeout]);
    } catch {
      return false;
    }
  }
}
