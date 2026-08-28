import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { errorMessage } from './errors';

const DEFAULT_REDIS_URL = 'redis://localhost:6379';

@Injectable()
export class Cache implements OnModuleDestroy {
  private readonly logger = new Logger(Cache.name);
  private readonly client: Redis;
  private reported = false;

  constructor() {
    const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
    if (!process.env.REDIS_URL) {
      this.logger.warn(`REDIS_URL is not set, using ${DEFAULT_REDIS_URL}`);
    }
    this.client = new Redis(url, {
      lazyConnect: true,
      connectTimeout: 3000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (attempt) => Math.min(attempt * 1000, 15000),
    });
    this.client.on('error', (error) => {
      if (this.reported) return;
      this.reported = true;
      this.logger.warn(
        `redis is unreachable, serving everything uncached: ${errorMessage(error)}`,
      );
    });
    this.client.on('ready', () => {
      this.reported = false;
      this.logger.log('redis connected');
    });
    void this.client.connect().catch(() => undefined);
  }

  async get<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.client.get(key);
      return raw === null ? null : (JSON.parse(raw) as T);
    } catch {
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      return;
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.client.del(key);
    } catch {
      return;
    }
  }

  async delByPattern(pattern: string): Promise<void> {
    try {
      const keys = await this.client.keys(pattern);
      if (keys.length > 0) await this.client.del(...keys);
    } catch {
      return;
    }
  }

  async countKeys(pattern: string): Promise<number> {
    try {
      const keys = await this.client.keys(pattern);
      return keys.length;
    } catch {
      return 0;
    }
  }

  async healthy(): Promise<boolean> {
    try {
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
  }
}
