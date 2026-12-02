import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import type { EnvConfig } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { nowTimestamp, recordActivity } from '../../common/erp-helpers.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from './auth.guards.js';
import {
  ADMIN_ROLE_NAME,
  parsePermissionsJson,
  resolvePermissionsForUser,
  type Permission,
} from './permissions.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

interface RefreshTokenPayload {
  sub: string;
  jti: string;
  tv: number;
  type: 'refresh';
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  async onModuleInit() {
    await this.bootstrapInitialAdminFromEnv();
  }

  private async bootstrapInitialAdminFromEnv() {
    const rawEmail = this.configService.get('INITIAL_ADMIN_EMAIL', {
      infer: true,
    });
    const rawPassword = this.configService.get('INITIAL_ADMIN_PASSWORD', {
      infer: true,
    });
    if (!rawEmail || !rawPassword) return;

    const existingAdmins = await this.prisma.systemUser.count({
      where: {
        role: ADMIN_ROLE_NAME,
        status: 'Active',
        passwordHash: { not: null },
      },
    });
    if (existingAdmins > 0) return;

    const email = rawEmail.toLowerCase();
    const name =
      this.configService.get('INITIAL_ADMIN_NAME', { infer: true }) ||
      'System Administrator';
    const passwordHash = await argon2.hash(rawPassword, {
      type: argon2.argon2id,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.systemUser.deleteMany({ where: { passwordHash: null } });
      await tx.systemUser.upsert({
        where: { email },
        update: {
          name,
          role: ADMIN_ROLE_NAME,
          status: 'Active',
          passwordHash,
          permissionsJson: JSON.stringify(['*']),
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
        create: {
          name,
          email,
          role: ADMIN_ROLE_NAME,
          status: 'Active',
          passwordHash,
          lastLogin: 'Initial admin setup',
          permissionsJson: JSON.stringify(['*']),
          mustChangePassword: false,
        },
      });
    });

    this.logger.log(`Bootstrapped initial Administrator account (${email}).`);
  }

  async getSetupStatus() {
    const activeAdmins = await this.prisma.systemUser.count({
      where: { passwordHash: { not: null } },
    });
    return { needsInitialAdmin: activeAdmins === 0 };
  }

  async signup(
    dto: {
      name: string;
      email: string;
      password: string;
      inviteCode?: string;
    },
    req: Request,
    res: Response,
  ) {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.systemUser.findUnique({
      where: { email },
    });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordUserCount = await this.prisma.systemUser.count({
      where: { passwordHash: { not: null } },
    });

    let assignedRole = 'Pending';
    let assignedStatus: 'Active' | 'Pending' = 'Pending';
    let permissions: Permission[] = [];
    let inviteId: string | undefined;

    if (passwordUserCount === 0) {
      assignedRole = ADMIN_ROLE_NAME;
      assignedStatus = 'Active';
      permissions = ['*'];
    } else if (dto.inviteCode?.trim()) {
      const invite = await this.prisma.userInvite.findUnique({
        where: { code: dto.inviteCode.trim() },
      });
      if (
        !invite ||
        invite.usedAt !== null ||
        invite.expiresAt < new Date() ||
        (invite.email && invite.email.toLowerCase() !== email)
      ) {
        throw new BadRequestException(
          'Invalid, expired, or mismatched invite code',
        );
      }
      assignedRole = invite.role;
      assignedStatus = 'Active';
      inviteId = invite.id;
      if (invite.role === ADMIN_ROLE_NAME) {
        permissions = ['*'];
      } else {
        const roleRecord = await this.prisma.role.findUnique({
          where: { name: invite.role },
        });
        permissions = parsePermissionsJson(roleRecord?.permissionsJson);
      }
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    const user = await this.prisma.$transaction(async (tx) => {
      // Remove legacy passwordless bootstrap placeholder if this is the first real signup
      if (passwordUserCount === 0) {
        await tx.systemUser.deleteMany({
          where: { passwordHash: null },
        });
      }

      const created = await tx.systemUser.create({
        data: {
          name: dto.name,
          email,
          passwordHash,
          role: assignedRole,
          status: assignedStatus,
          lastLogin:
            assignedStatus === 'Active'
              ? nowTimestamp().replace('T', ' ').slice(0, 16)
              : 'Awaiting approval',
          permissionsJson: JSON.stringify(permissions),
        },
      });

      if (inviteId) {
        await tx.userInvite.update({
          where: { id: inviteId },
          data: { usedAt: new Date() },
        });
      }

      await recordActivity(
        tx,
        { id: created.id, name: created.name, role: created.role },
        'Auth',
        'Signup',
        `${email} registered (${assignedRole}, ${assignedStatus})`,
      );

      return created;
    });

    if (user.status !== 'Active') {
      return {
        authenticated: false,
        pendingApproval: true,
        message:
          'Account created and pending administrator approval. An Admin must activate your account in Users & Roles.',
      };
    }

    await this.issueSessionCookies(user, req, res);

    return {
      authenticated: true,
      pendingApproval: false,
      user: this.sanitizeUser(user),
    };
  }

  async login(
    dto: { email: string; password: string },
    req: Request,
    res: Response,
  ) {
    const email = dto.email.toLowerCase();
    const user = await this.prisma.systemUser.findUnique({
      where: { email },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const mins = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / 60000,
      );
      throw new ForbiddenException(
        `Account temporarily locked after repeated failed attempts. Try again in ${mins} minute(s).`,
      );
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      await this.prisma.systemUser.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000)
            : null,
        },
      });
      await this.prisma.activityLog.create({
        data: {
          timestamp: nowTimestamp().replace('T', ' ').slice(0, 16),
          userName: user.name,
          role: user.role,
          module: 'Auth',
          action: 'Login Failed',
          details: `Failed sign-in attempt for ${email}`,
        },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.status === 'Pending') {
      throw new ForbiddenException(
        'Your account is pending administrator approval.',
      );
    }
    if (user.status !== 'Active') {
      throw new ForbiddenException('Your account has been deactivated.');
    }

    const updated = await this.prisma.systemUser.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLogin: nowTimestamp().replace('T', ' ').slice(0, 16),
      },
    });

    await this.issueSessionCookies(updated, req, res);

    await this.prisma.activityLog.create({
      data: {
        timestamp: nowTimestamp().replace('T', ' ').slice(0, 16),
        userName: updated.name,
        role: updated.role,
        module: 'Auth',
        action: 'Login Success',
        details: `${email} signed in`,
      },
    });

    return {
      authenticated: true,
      user: this.sanitizeUser(updated),
    };
  }

  async refresh(req: Request, res: Response) {
    const cookies = req.cookies as Record<string, string> | undefined;
    const rawRefresh = cookies?.[REFRESH_COOKIE_NAME];
    if (!rawRefresh) {
      throw new UnauthorizedException('Missing refresh token');
    }

    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(
        rawRefresh,
        {
          secret: this.configService.get('JWT_REFRESH_SECRET', { infer: true }),
        },
      );
    } catch {
      this.clearCookies(res);
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh') {
      this.clearCookies(res);
      throw new UnauthorizedException('Invalid token type');
    }

    const tokenHash = sha256(rawRefresh);
    const session = await this.prisma.refreshSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    // Replay / theft detection: if token was already rotated/revoked, invalidate all sessions for user
    if (!session || session.revokedAt !== null || session.expiresAt < new Date()) {
      await this.prisma.refreshSession.updateMany({
        where: { userId: payload.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      this.clearCookies(res);
      throw new UnauthorizedException('Refresh session revoked or expired');
    }

    if (
      session.user.status !== 'Active' ||
      session.user.tokenVersion !== payload.tv
    ) {
      this.clearCookies(res);
      throw new UnauthorizedException('User session is no longer valid');
    }

    await this.prisma.refreshSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    await this.issueSessionCookies(session.user, req, res);

    return {
      authenticated: true,
      user: this.sanitizeUser(session.user),
    };
  }

  async logout(req: Request, res: Response) {
    const cookies = req.cookies as Record<string, string> | undefined;
    const rawRefresh = cookies?.[REFRESH_COOKIE_NAME];
    if (rawRefresh) {
      await this.prisma.refreshSession.updateMany({
        where: { tokenHash: sha256(rawRefresh), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    this.clearCookies(res);
    return { ok: true };
  }

  async logoutAll(userId: string, res: Response) {
    await this.prisma.$transaction([
      this.prisma.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.systemUser.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      }),
    ]);
    this.clearCookies(res);
    return { ok: true };
  }

  async getMe(userId: string) {
    const user = await this.prisma.systemUser.findUnique({
      where: { id: userId },
    });
    if (!user) throw new UnauthorizedException('User not found');
    return this.sanitizeUser(user);
  }

  async changePassword(
    userId: string,
    dto: { currentPassword: string; newPassword: string },
    req: Request,
    res: Response,
  ) {
    const user = await this.prisma.systemUser.findUnique({
      where: { id: userId },
    });
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('User not found');
    }

    const valid = await argon2.verify(user.passwordHash, dto.currentPassword);
    if (!valid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const nextHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const u = await tx.systemUser.update({
        where: { id: userId },
        data: {
          passwordHash: nextHash,
          mustChangePassword: false,
          tokenVersion: { increment: 1 },
        },
      });
      await recordActivity(
        tx,
        { id: u.id, name: u.name, role: u.role },
        'Auth',
        'Changed Password',
        `${u.email} updated account password`,
      );
      return u;
    });

    await this.issueSessionCookies(updated, req, res);
    return { ok: true, message: 'Password updated successfully' };
  }

  private sanitizeUser(user: {
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
    lastLogin: string;
    permissionsJson?: string | null;
    mustChangePassword?: boolean;
  }) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      lastLogin: user.lastLogin,
      mustChangePassword: Boolean(user.mustChangePassword),
      permissions: resolvePermissionsForUser(user),
    };
  }

  private async issueSessionCookies(
    user: { id: string; email: string; role: string; tokenVersion: number },
    req: Request,
    res: Response,
  ) {
    const accessSecret = this.configService.get('JWT_ACCESS_SECRET', {
      infer: true,
    });
    const refreshSecret = this.configService.get('JWT_REFRESH_SECRET', {
      infer: true,
    });
    const accessTtl = this.configService.get('JWT_ACCESS_TTL_SECONDS', {
      infer: true,
    });
    const refreshTtl = this.configService.get('JWT_REFRESH_TTL_SECONDS', {
      infer: true,
    });
    const secureCookie = this.configService.get('COOKIE_SECURE', {
      infer: true,
    });

    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        tv: user.tokenVersion,
        type: 'access',
      },
      { secret: accessSecret, expiresIn: accessTtl },
    );

    const jti = randomBytes(16).toString('hex');
    const refreshToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        jti,
        tv: user.tokenVersion,
        type: 'refresh',
      },
      { secret: refreshSecret, expiresIn: refreshTtl },
    );

    await this.prisma.refreshSession.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        userAgent: req.headers['user-agent']?.slice(0, 180) ?? null,
        ipAddress: req.ip ?? null,
        expiresAt: new Date(Date.now() + refreshTtl * 1000),
      },
    });

    const baseCookieOpts: CookieOptions = {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
      path: '/',
    };

    res.cookie(ACCESS_COOKIE_NAME, accessToken, {
      ...baseCookieOpts,
      maxAge: accessTtl * 1000,
    });

    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...baseCookieOpts,
      maxAge: refreshTtl * 1000,
    });
  }

  private clearCookies(res: Response) {
    const secureCookie = this.configService.get('COOKIE_SECURE', {
      infer: true,
    });
    const opts: CookieOptions = {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
      path: '/',
    };
    res.clearCookie(ACCESS_COOKIE_NAME, opts);
    res.clearCookie(REFRESH_COOKIE_NAME, opts);
  }
}
