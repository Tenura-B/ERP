import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Public } from '../modules/auth/auth.decorators.js';

export interface HealthStatus {
  status: 'ok' | 'degraded';
  database: 'connected' | 'unreachable';
  timestamp: string;
}

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  async check(): Promise<HealthStatus> {
    const databaseUp = await this.prisma.isHealthy();
    return {
      status: databaseUp ? 'ok' : 'degraded',
      database: databaseUp ? 'connected' : 'unreachable',
      timestamp: new Date().toISOString(),
    };
  }
}
