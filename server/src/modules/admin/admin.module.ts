import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpStatus,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service.js';
import { recordActivity, roundMoney, toNumber } from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import { getPermissionsForRole } from '../auth/permissions.js';

const roleSchema = z.enum([
  'Admin',
  'Manager',
  'Sales Staff',
  'Warehouse Staff',
  'Accountant',
  'Driver',
]);

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number')
  .regex(/[^A-Za-z0-9]/, 'Password must include a symbol');

const createUserSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  password: passwordSchema.optional(),
  role: roleSchema,
  status: z.enum(['Active', 'Inactive', 'Pending']).default('Active'),
});

const updateUserSchema = z.object({
  role: roleSchema,
  status: z.enum(['Active', 'Inactive', 'Pending']),
});

const approveUserSchema = z.object({
  role: roleSchema.optional(),
});

const createInviteSchema = z.object({
  email: z.string().trim().email(),
  role: roleSchema,
  expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
});

const settingsSchema = z.object({
  companyName: z.string().trim().min(1),
  currency: z.string().trim().min(1),
  warehouseName: z.string().trim().min(1),
  warehouseAddress: z.string().trim().min(1),
  taxId: z.string().trim().default(''),
  taxRatePct: z.coerce.number().min(0).max(50).default(0),
  defaultCreditTermDays: z.coerce.number().int().min(0).default(15),
  fefoEnabled: z.boolean(),
  blockOverCreditLimit: z.boolean(),
  lowStockAlertsEnabled: z.boolean(),
  openingCashBalance: z.coerce.number().min(0).default(0),
  openingBankBalance: z.coerce.number().min(0).default(0),
});

function toPublicUser(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastLogin: string;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    lastLogin: user.lastLogin,
    permissions: getPermissionsForRole(user.role),
  };
}

@Controller('admin')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('users:manage')
  @Post('users')
  async createUser(
    @Body({ schema: createUserSchema }) body: z.infer<typeof createUserSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const email = body.email.toLowerCase();
    const existing = await this.prisma.systemUser.findUnique({
      where: { email },
    });
    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    const passwordHash = body.password
      ? await argon2.hash(body.password, { type: argon2.argon2id })
      : null;

    const permissions = getPermissionsForRole(body.role);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.systemUser.create({
        data: {
          name: body.name,
          email,
          passwordHash,
          role: body.role,
          status: body.status,
          lastLogin: 'Never logged in',
          permissionsJson: JSON.stringify(permissions),
          mustChangePassword: Boolean(body.password),
        },
      });
      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Created User',
        `${body.name} (${body.role})`,
      );
      return toPublicUser(user);
    });
  }

  @RequirePermissions('users:manage')
  @Patch('users/:id')
  async updateUser(
    @Param('id') id: string,
    @Body({ schema: updateUserSchema }) body: z.infer<typeof updateUserSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (id === actor.id && body.status !== 'Active') {
      throw new BadRequestException('You cannot deactivate your own account');
    }

    const existing = await this.prisma.systemUser.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (
      existing.role === 'Admin' &&
      existing.status === 'Active' &&
      (body.role !== 'Admin' || body.status !== 'Active')
    ) {
      const otherAdmins = await this.prisma.systemUser.count({
        where: {
          id: { not: id },
          role: 'Admin',
          status: 'Active',
        },
      });
      if (otherAdmins === 0) {
        throw new BadRequestException(
          'Cannot demote or deactivate the last active Administrator.',
        );
      }
    }

    const permissions = getPermissionsForRole(body.role);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.systemUser.update({
        where: { id },
        data: {
          role: body.role,
          status: body.status,
          permissionsJson: JSON.stringify(permissions),
          tokenVersion: { increment: 1 },
        },
      });

      if (body.status !== 'Active') {
        await tx.refreshSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Updated Access',
        `Updated user ${user.name} → ${body.role} (${body.status})`,
      );
      return toPublicUser(user);
    });
  }

  @RequirePermissions('users:manage')
  @HttpCode(HttpStatus.OK)
  @Post('users/:id/approve')
  async approveUser(
    @Param('id') id: string,
    @Body({ schema: approveUserSchema }) body: z.infer<typeof approveUserSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.systemUser.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    const nextRole = body.role ?? existing.role;
    const permissions = getPermissionsForRole(nextRole);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.systemUser.update({
        where: { id },
        data: {
          status: 'Active',
          role: nextRole,
          permissionsJson: JSON.stringify(permissions),
          tokenVersion: { increment: 1 },
        },
      });

      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Approved User',
        `Approved ${user.name} as ${nextRole}`,
      );
      return { ok: true, user: toPublicUser(user) };
    });
  }

  @RequirePermissions('users:manage')
  @HttpCode(HttpStatus.OK)
  @Post('users/:id/revoke-sessions')
  async revokeSessions(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.systemUser.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const res = await tx.refreshSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.systemUser.update({
        where: { id },
        data: { tokenVersion: { increment: 1 } },
      });
      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Revoked Sessions',
        `Revoked ${res.count} session(s) for ${existing.name}`,
      );
      return {
        ok: true,
        revokedCount: res.count,
        message: `All active sessions revoked for ${existing.name}.`,
      };
    });
  }

  @RequirePermissions('users:manage')
  @Post('invites')
  async createInvite(
    @Body({ schema: createInviteSchema })
    body: z.infer<typeof createInviteSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const email = body.email.toLowerCase();
    const existingUser = await this.prisma.systemUser.findUnique({
      where: { email },
    });
    if (existingUser) {
      throw new ConflictException('A user with this email already exists');
    }

    const code = `DF-${randomBytes(2).toString('hex').toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(
      Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000,
    );

    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.userInvite.create({
        data: {
          email,
          role: body.role,
          code,
          expiresAt,
          invitedById: actor.id,
        },
      });
      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Invited Employee',
        `Issued invite ${code} for ${email} (${body.role})`,
      );
      return invite;
    });
  }

  @RequirePermissions('settings:manage')
  @Patch('settings')
  updateSettings(
    @Body({ schema: settingsSchema }) body: z.infer<typeof settingsSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const payload = {
        ...body,
        taxRatePct: roundMoney(body.taxRatePct),
        openingCashBalance: roundMoney(body.openingCashBalance),
        openingBankBalance: roundMoney(body.openingBankBalance),
      };
      const settings = await tx.systemSetting.upsert({
        where: { id: 'default' },
        update: payload,
        create: { id: 'default', ...payload },
      });
      await recordActivity(
        tx,
        actor,
        'Settings',
        'Saved System Settings',
        'Updated company/warehouse & ERP rule settings',
      );
      return {
        ...settings,
        taxRatePct: toNumber(settings.taxRatePct),
        openingCashBalance: toNumber(settings.openingCashBalance),
        openingBankBalance: toNumber(settings.openingBankBalance),
      };
    });
  }
}

@Module({
  controllers: [AdminController],
})
export class AdminModule {}
