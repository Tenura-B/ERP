import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import type { EnvConfig } from '../config/env.config.js';
import { PrismaClient } from '../generated/prisma/client.js';

export function withDefaultTimeouts(
  databaseUrl: string,
  timeoutMs: number,
): string {
  const url = new URL(databaseUrl);
  const timeout = String(timeoutMs);
  if (!url.searchParams.has('connectTimeout')) {
    url.searchParams.set('connectTimeout', timeout);
  }
  if (!url.searchParams.has('acquireTimeout')) {
    url.searchParams.set('acquireTimeout', timeout);
  }
  return url.toString();
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private readonly isTestEnv: boolean;

  constructor(configService: ConfigService<EnvConfig, true>) {
    const nodeEnv = configService.get('NODE_ENV', { infer: true });
    const rawUrl = configService.get('DATABASE_URL', { infer: true });
    const timeoutMs = nodeEnv === 'test' ? 1000 : 3000;
    const adapter = new PrismaMariaDb(withDefaultTimeouts(rawUrl, timeoutMs));
    super({ adapter });
    this.isTestEnv = nodeEnv === 'test';
  }

  async onModuleInit(): Promise<void> {
    if (this.isTestEnv) return;

    try {
      await this.$connect();
      this.logger.log('Connected to MySQL database via Prisma.');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `MySQL database is not reachable yet (${message}). Start MySQL with "npm run db:up" or check DATABASE_URL.`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
