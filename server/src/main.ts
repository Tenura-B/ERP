import { Logger, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { EnvConfig } from './config/env.config.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from './modules/auth/auth.guards.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseOrigin(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  try {
    return new URL(headerValue).origin;
  } catch {
    return null;
  }
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService<EnvConfig, true>);

  const port = configService.get('PORT', { infer: true });
  const apiPrefix = configService.get('API_PREFIX', { infer: true });
  const corsOrigin = configService.get('CORS_ORIGIN', { infer: true });
  const trustProxy = configService.get('TRUST_PROXY', { infer: true });
  const nodeEnv = configService.get('NODE_ENV', { infer: true });

  if (trustProxy || nodeEnv === 'production') {
    app.set('trust proxy', 1);
  }

  const allowedOrigins = corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const allowedOriginSet = new Set(allowedOrigins);

  app.use(helmet());
  app.use(cookieParser());

  // Origin / CSRF verification for cookie-authenticated mutations
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      return next();
    }

    const cookies = req.cookies as Record<string, string> | undefined;
    const usesCookieAuth = Boolean(
      cookies?.[ACCESS_COOKIE_NAME] || cookies?.[REFRESH_COOKIE_NAME],
    );
    const originHeader = req.headers.origin;
    const refererOrigin = parseOrigin(req.headers.referer);

    if (usesCookieAuth && (originHeader || refererOrigin)) {
      const requestOrigin = originHeader ?? refererOrigin;
      if (requestOrigin && !allowedOriginSet.has(requestOrigin)) {
        return res.status(403).json({
          statusCode: 403,
          message: 'Cross-origin request blocked by CSRF policy',
        });
      }
    }

    return next();
  });

  app.setGlobalPrefix(apiPrefix);
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();

  await app.listen(port, '0.0.0.0');
  Logger.log(
    `DrinkFlow ERP API listening on http://0.0.0.0:${port}/${apiPrefix}`,
    'Bootstrap',
  );
}

await bootstrap();
