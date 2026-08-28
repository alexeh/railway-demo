import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ApiExceptionFilter, errorMessage } from './errors';
import { Db } from './db';
import { environmentName } from './environment';

const DEFAULT_PORT = 3001;
const ALWAYS_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

function allowedOrigins(): string[] {
  const configured = (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter((origin) => origin.length > 0);
  return [...new Set([...configured, ...ALWAYS_ALLOWED_ORIGINS])];
}

function isAllowed(origin: string, allowed: string[]): boolean {
  if (allowed.includes('*')) return true;
  if (allowed.includes(origin.replace(/\/$/, ''))) return true;
  try {
    return new URL(origin).hostname.endsWith('.up.railway.app');
  } catch {
    return false;
  }
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('bootstrap');
  const app = await NestFactory.create(AppModule);
  const allowed = allowedOrigins();

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow: boolean) => void,
    ) => {
      if (origin === undefined || isAllowed(origin, allowed)) {
        callback(null, true);
        return;
      }
      logger.warn(`blocked cross-origin request from ${origin}`);
      callback(null, false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();

  await app.get(Db).applySchema();

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port, '0.0.0.0');
  logger.log(`environment ${environmentName()}, listening on port ${port}`);
  logger.log(`cors origins: ${allowed.join(', ')}`);
}

bootstrap().catch((error: unknown) => {
  new Logger('bootstrap').error(`the api failed to start: ${errorMessage(error)}`);
  process.exit(1);
});
