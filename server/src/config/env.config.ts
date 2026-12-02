import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    API_PREFIX: z.string().trim().min(1).default('api'),
    CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:3000'),
    DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'DATABASE_URL is required')
      .refine(
        (url) => url.startsWith('mysql://') || url.startsWith('mariadb://'),
        'DATABASE_URL must be a mysql:// or mariadb:// connection string',
      ),
    JWT_ACCESS_SECRET: z
      .string()
      .trim()
      .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters')
      .default('drinkflow-dev-access-secret-change-in-prod-32chars'),
    JWT_REFRESH_SECRET: z
      .string()
      .trim()
      .min(16, 'JWT_REFRESH_SECRET must be at least 16 characters')
      .default('drinkflow-dev-refresh-secret-change-in-prod-32chars'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
    JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).default(604800),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    ENABLE_DEV_SEED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    DEV_TEST_PASSWORD: z.string().trim().min(8).default('DevPass123!'),
    INITIAL_ADMIN_NAME: z.string().trim().optional(),
    INITIAL_ADMIN_EMAIL: z.string().trim().email().optional(),
    INITIAL_ADMIN_PASSWORD: z.string().min(8).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV !== 'production') return;

    if (
      val.JWT_ACCESS_SECRET.startsWith('drinkflow-dev-') ||
      val.JWT_ACCESS_SECRET.startsWith('change-me-')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'Production requires a strong custom JWT_ACCESS_SECRET.',
      });
    }
    if (
      val.JWT_REFRESH_SECRET.startsWith('drinkflow-dev-') ||
      val.JWT_REFRESH_SECRET.startsWith('change-me-')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'Production requires a strong custom JWT_REFRESH_SECRET.',
      });
    }
    if (val.ENABLE_DEV_SEED) {
      ctx.addIssue({
        code: 'custom',
        path: ['ENABLE_DEV_SEED'],
        message: 'ENABLE_DEV_SEED must be false in production.',
      });
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment configuration: ${details}`);
  }
  return parsed.data;
}
