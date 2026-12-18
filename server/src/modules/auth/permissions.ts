export const ALL_PERMISSIONS = [
  'dashboard:view',
  'pos:access',
  'products:read',
  'products:write',
  'inventory:read',
  'inventory:write',
  'inventory:manual_deduct',
  'purchases:read',
  'purchases:write',
  'orders:read',
  'orders:write',
  'orders:high_discount',
  'customers:read',
  'customers:write',
  'invoices:read',
  'invoices:write',
  'payments:read',
  'payments:write',
  'deliveries:read',
  'deliveries:write',
  'vehicles:read',
  'vehicles:write',
  'trips:read',
  'trips:write',
  'trips:settle',
  'trips:approve_variance',
  'vansales:write',
  'returns:read',
  'returns:write',
  'expenses:read',
  'expenses:write',
  'accounting:read',
  'reports:read',
  'users:manage',
  'settings:manage',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number] | '*';

export const ADMIN_ROLE_NAME = 'Admin';

const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export function normalizePermissions(perms: readonly string[]): Permission[] {
  const unique = new Set<Permission>();
  for (const perm of perms) {
    if (perm === '*') {
      return ['*'];
    }
    if (VALID_PERMISSION_SET.has(perm)) {
      unique.add(perm as Permission);
    }
  }
  return Array.from(unique);
}

export function parsePermissionsJson(
  raw: string | null | undefined,
): Permission[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizePermissions(
      parsed.filter((item): item is string => typeof item === 'string'),
    );
  } catch {
    return [];
  }
}

export function resolvePermissionsForUser(user: {
  role: string;
  permissionsJson?: string | null;
}): Permission[] {
  if (user.role === ADMIN_ROLE_NAME) {
    return ['*'];
  }
  return parsePermissionsJson(user.permissionsJson);
}

export function hasRequiredPermissions(
  userPermissions: readonly string[],
  required: readonly Permission[],
): boolean {
  if (userPermissions.includes('*')) return true;
  return required.every((perm) => userPermissions.includes(perm));
}
