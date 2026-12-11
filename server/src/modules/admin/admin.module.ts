import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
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
import {
  recordActivity,
  roundMoney,
  toNumber,
  type PrismaTx,
  parsePaymentTerms,
} from '../../common/erp-helpers.js';
import {
  CurrentUser,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/auth.decorators.js';
import {
  ADMIN_ROLE_NAME,
  normalizePermissions,
  parsePermissionsJson,
  resolvePermissionsForUser,
  type Permission,
} from '../auth/permissions.js';

const roleNameSchema = z
  .string()
  .trim()
  .min(2, 'Role name must be at least 2 characters')
  .max(50, 'Role name must be 50 characters or fewer');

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
  role: roleNameSchema,
  status: z.enum(['Active', 'Inactive', 'Pending']).default('Active'),
});

const updateUserSchema = z.object({
  role: roleNameSchema,
  status: z.enum(['Active', 'Inactive', 'Pending']),
});

const approveUserSchema = z.object({
  role: roleNameSchema.optional(),
});

const createInviteSchema = z.object({
  email: z.string().trim().email(),
  role: roleNameSchema,
  expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
});

const roleUpsertSchema = z.object({
  name: roleNameSchema,
  description: z.string().trim().max(191).optional().default(''),
  permissions: z
    .array(z.string().trim().min(1))
    .min(1, 'Select at least one permission'),
});

const settingsSchema = z.object({
  companyName: z.string().trim().min(1),
  currency: z.string().trim().min(1),
  warehouseName: z.string().trim().min(1),
  warehouseAddress: z.string().trim().min(1),
  taxId: z.string().trim().default(''),
  taxRatePct: z.coerce.number().min(0).max(50).default(0),
  defaultCreditTermDays: z.coerce.number().int().min(0).default(15),
  paymentTerms: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(30),
        days: z.coerce.number().int().min(0).max(365),
      }),
    )
    .min(1)
    .optional(),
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
  permissionsJson?: string | null;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    lastLogin: user.lastLogin,
    permissions: resolvePermissionsForUser(user),
  };
}

function toPublicRole(role: {
  id: string;
  name: string;
  description: string | null;
  permissionsJson: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: role.id,
    name: role.name,
    description: role.description ?? '',
    permissions: parsePermissionsJson(role.permissionsJson),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  };
}

@Controller('admin')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  private async resolveAssignedRole(
    db: PrismaService | PrismaTx,
    requestedRole: string,
  ): Promise<{ roleName: string; permissions: Permission[] }> {
    const trimmed = requestedRole.trim();
    if (trimmed.toLowerCase() === ADMIN_ROLE_NAME.toLowerCase()) {
      return { roleName: ADMIN_ROLE_NAME, permissions: ['*'] };
    }

    const roleRecord = await db.role.findUnique({
      where: { name: trimmed },
    });
    if (!roleRecord) {
      throw new BadRequestException(
        `Role "${trimmed}" does not exist. Create the role in Users & Roles first.`,
      );
    }

    return {
      roleName: roleRecord.name,
      permissions: parsePermissionsJson(roleRecord.permissionsJson),
    };
  }

  @RequirePermissions('users:manage')
  @Get('roles')
  async listRoles() {
    const roles = await this.prisma.role.findMany({
      orderBy: { createdAt: 'asc' },
    });
    return roles.map(toPublicRole);
  }

  @RequirePermissions('users:manage')
  @Post('roles')
  async createRole(
    @Body({ schema: roleUpsertSchema }) body: z.infer<typeof roleUpsertSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const cleanName = body.name.trim();
    if (cleanName.toLowerCase() === ADMIN_ROLE_NAME.toLowerCase()) {
      throw new BadRequestException(
        '"Admin" is a reserved built-in role and cannot be created manually.',
      );
    }

    const existing = await this.prisma.role.findUnique({
      where: { name: cleanName },
    });
    if (existing) {
      throw new ConflictException(`Role "${cleanName}" already exists`);
    }

    const normalized = normalizePermissions(body.permissions);
    if (normalized.length === 0) {
      throw new BadRequestException('Select at least one valid permission');
    }

    return this.prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          name: cleanName,
          description: body.description || null,
          permissionsJson: JSON.stringify(normalized),
        },
      });
      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Created Role',
        `Created role ${role.name} (${normalized.length} permission(s))`,
      );
      return toPublicRole(role);
    });
  }

  @RequirePermissions('users:manage')
  @Patch('roles/:id')
  async updateRole(
    @Param('id') id: string,
    @Body({ schema: roleUpsertSchema }) body: z.infer<typeof roleUpsertSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.role.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Role not found');
    }

    const cleanName = body.name.trim();
    if (cleanName.toLowerCase() === ADMIN_ROLE_NAME.toLowerCase()) {
      throw new BadRequestException(
        '"Admin" is a reserved built-in role name.',
      );
    }

    if (cleanName.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await this.prisma.role.findUnique({
        where: { name: cleanName },
      });
      if (dup && dup.id !== id) {
        throw new ConflictException(`Role "${cleanName}" already exists`);
      }
    }

    const normalized = normalizePermissions(body.permissions);
    if (normalized.length === 0) {
      throw new BadRequestException('Select at least one valid permission');
    }
    const permissionsJson = JSON.stringify(normalized);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.role.update({
        where: { id },
        data: {
          name: cleanName,
          description: body.description || null,
          permissionsJson,
        },
      });

      await tx.systemUser.updateMany({
        where: { role: existing.name },
        data: {
          role: cleanName,
          permissionsJson,
        },
      });

      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Updated Role',
        `Updated role ${updated.name} (${normalized.length} permission(s))`,
      );
      return toPublicRole(updated);
    });
  }

  @RequirePermissions('users:manage')
  @Delete('roles/:id')
  async deleteRole(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.role.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Role not found');
    }

    const assignedUsers = await this.prisma.systemUser.count({
      where: { role: existing.name },
    });
    if (assignedUsers > 0) {
      throw new BadRequestException(
        `Cannot delete role "${existing.name}" because ${assignedUsers} user(s) are assigned to it. Reassign those users first.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id } });
      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Deleted Role',
        `Deleted role ${existing.name}`,
      );
      return { ok: true, id };
    });
  }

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

    const { roleName, permissions } = await this.resolveAssignedRole(
      this.prisma,
      body.role,
    );

    const passwordHash = body.password
      ? await argon2.hash(body.password, { type: argon2.argon2id })
      : null;

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.systemUser.create({
        data: {
          name: body.name,
          email,
          passwordHash,
          role: roleName,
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
        `${body.name} (${roleName})`,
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

    const { roleName, permissions } = await this.resolveAssignedRole(
      this.prisma,
      body.role,
    );

    if (
      existing.role === ADMIN_ROLE_NAME &&
      existing.status === 'Active' &&
      (roleName !== ADMIN_ROLE_NAME || body.status !== 'Active')
    ) {
      const otherAdmins = await this.prisma.systemUser.count({
        where: {
          id: { not: id },
          role: ADMIN_ROLE_NAME,
          status: 'Active',
        },
      });
      if (otherAdmins === 0) {
        throw new BadRequestException(
          'Cannot demote or deactivate the last active Administrator.',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.systemUser.update({
        where: { id },
        data: {
          role: roleName,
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
        `Updated user ${user.name} → ${roleName} (${body.status})`,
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

    const requestedRole = body.role ?? existing.role;
    const { roleName, permissions } = await this.resolveAssignedRole(
      this.prisma,
      requestedRole,
    );

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.systemUser.update({
        where: { id },
        data: {
          status: 'Active',
          role: roleName,
          permissionsJson: JSON.stringify(permissions),
          tokenVersion: { increment: 1 },
        },
      });

      await recordActivity(
        tx,
        actor,
        'Users & Roles',
        'Approved User',
        `Approved ${user.name} as ${roleName}`,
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

    const { roleName } = await this.resolveAssignedRole(this.prisma, body.role);

    const code = `DF-${randomBytes(2).toString('hex').toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(
      Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000,
    );

    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.userInvite.create({
        data: {
          email,
          role: roleName,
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
        `Issued invite ${code} for ${email} (${roleName})`,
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
      const { paymentTerms, ...rest } = body;
      if (paymentTerms) {
        const labels = paymentTerms.map((t) => t.label.toLowerCase());
        if (new Set(labels).size !== labels.length) {
          throw new BadRequestException('Payment term names must be unique.');
        }
      }
      const payload = {
        ...rest,
        ...(paymentTerms
          ? { paymentTermsJson: JSON.stringify(paymentTerms) }
          : {}),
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
        paymentTerms: parsePaymentTerms(settings),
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
