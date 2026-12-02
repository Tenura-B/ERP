import 'dotenv/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { withDefaultTimeouts } from '../database/prisma.service.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { ADMIN_ROLE_NAME } from '../modules/auth/permissions.js';

const adminInputSchema = z.object({
  name: z.string().trim().min(2, 'Admin name must be at least 2 characters'),
  email: z.string().trim().email('Valid ADMIN_EMAIL is required'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number')
    .regex(/[^A-Za-z0-9]/, 'Password must include a symbol'),
});

function readFlag(prefix: string): string | undefined {
  const arg = process.argv.find((a) => a.startsWith(`${prefix}=`));
  return arg ? arg.slice(prefix.length + 1) : undefined;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is missing in environment.');
  }

  const parsed = adminInputSchema.safeParse({
    name: readFlag('--name') ?? process.env.ADMIN_NAME ?? 'System Administrator',
    email: readFlag('--email') ?? process.env.ADMIN_EMAIL ?? '',
    password: readFlag('--password') ?? process.env.ADMIN_PASSWORD ?? '',
  });

  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => i.message).join('; ');
    throw new Error(
      `Invalid Admin credentials (${details}). Provide ADMIN_EMAIL and ADMIN_PASSWORD (8+ chars, upper, lower, number, symbol).`,
    );
  }

  const resetPassword = process.argv.includes('--reset-password');
  const email = parsed.data.email.toLowerCase();
  const passwordHash = await argon2.hash(parsed.data.password, {
    type: argon2.argon2id,
  });

  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(withDefaultTimeouts(databaseUrl, 5000)),
  });

  try {
    await prisma.$connect();

    const activeAdmins = await prisma.systemUser.count({
      where: {
        role: ADMIN_ROLE_NAME,
        status: 'Active',
        passwordHash: { not: null },
      },
    });

    if (activeAdmins > 0 && !resetPassword) {
      console.log(
        'An active Administrator account already exists. Pass --reset-password to replace an existing admin password.',
      );
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.systemUser.deleteMany({ where: { passwordHash: null } });

      const existingTarget = await tx.systemUser.findUnique({
        where: { email },
      });

      if (activeAdmins > 0 && !existingTarget) {
        throw new Error(
          `No Administrator account found with email ${email}. Specify the existing admin's email with --reset-password.`,
        );
      }

      await tx.systemUser.upsert({
        where: { email },
        update: {
          name: parsed.data.name,
          role: ADMIN_ROLE_NAME,
          status: 'Active',
          passwordHash,
          permissionsJson: JSON.stringify(['*']),
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
        create: {
          name: parsed.data.name,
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

    console.log(`Administrator account ready: ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('Admin setup failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
