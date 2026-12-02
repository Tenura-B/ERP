import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { EnvConfig } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ALLOW_PASSWORD_CHANGE_REQUIRED_KEY,
  IS_PUBLIC_KEY,
  PERMISSIONS_KEY,
  type AuthenticatedUser,
} from './auth.decorators.js';
import {
  hasRequiredPermissions,
  resolvePermissionsForUser,
  type Permission,
} from './permissions.js';

export const ACCESS_COOKIE_NAME = 'df_access_token';
export const REFRESH_COOKIE_NAME = 'df_refresh_token';

interface AccessTokenPayload {
  sub: string;
  email: string;
  role: string;
  tv: number;
  type: 'access';
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    const token = this.extractToken(req);
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    if (payload.type !== 'access' || !payload.sub) {
      throw new UnauthorizedException('Invalid access token');
    }

    const user = await this.prisma.systemUser.findUnique({
      where: { id: payload.sub },
    });

    if (
      !user ||
      user.status !== 'Active' ||
      user.tokenVersion !== payload.tv
    ) {
      throw new UnauthorizedException('Session is no longer active');
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      permissions: resolvePermissionsForUser(user),
      tokenVersion: user.tokenVersion,
      mustChangePassword: user.mustChangePassword,
    };

    const allowPasswordChangeRequired =
      this.reflector.getAllAndOverride<boolean>(
        ALLOW_PASSWORD_CHANGE_REQUIRED_KEY,
        [context.getHandler(), context.getClass()],
      );

    if (user.mustChangePassword && !allowPasswordChangeRequired) {
      throw new ForbiddenException(
        'Temporary password must be changed before accessing ERP modules.',
      );
    }

    return true;
  }

  private extractToken(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, string> | undefined;
    if (cookies?.[ACCESS_COOKIE_NAME]) {
      return cookies[ACCESS_COOKIE_NAME];
    }
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    return undefined;
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const req = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    if (!req.user) {
      throw new UnauthorizedException('Authentication required');
    }

    if (!hasRequiredPermissions(req.user.permissions, required)) {
      throw new ForbiddenException(
        `Insufficient permissions for role "${req.user.role}"`,
      );
    }

    return true;
  }
}
