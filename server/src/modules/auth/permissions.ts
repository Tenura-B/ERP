export const ALL_PERMISSIONS = [
  'dashboard:view',
  'pos:access',
  'products:read',
  'products:write',
  'inventory:read',
  'inventory:write',
  'purchases:read',
  'purchases:write',
  'orders:read',
  'orders:write',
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

export type ErpRole =
  | 'Admin'
  | 'Manager'
  | 'Sales Staff'
  | 'Warehouse Staff'
  | 'Accountant'
  | 'Driver';

export const ROLE_PERMISSION_MAP: Record<ErpRole, Permission[]> = {
  Admin: ['*'],
  Manager: [
    'dashboard:view',
    'pos:access',
    'products:read',
    'products:write',
    'inventory:read',
    'inventory:write',
    'purchases:read',
    'purchases:write',
    'orders:read',
    'orders:write',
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
    'returns:read',
    'returns:write',
    'expenses:read',
    'expenses:write',
    'accounting:read',
    'reports:read',
  ],
  'Sales Staff': [
    'dashboard:view',
    'pos:access',
    'products:read',
    'inventory:read',
    'orders:read',
    'orders:write',
    'customers:read',
    'customers:write',
    'invoices:read',
    'invoices:write',
    'payments:read',
    'payments:write',
    'deliveries:read',
    'returns:read',
    'returns:write',
  ],
  'Warehouse Staff': [
    'dashboard:view',
    'pos:access',
    'products:read',
    'inventory:read',
    'inventory:write',
    'purchases:read',
    'purchases:write',
    'orders:read',
    'deliveries:read',
    'deliveries:write',
    'vehicles:read',
    'returns:read',
    'returns:write',
  ],
  Accountant: [
    'dashboard:view',
    'products:read',
    'purchases:read',
    'customers:read',
    'orders:read',
    'invoices:read',
    'invoices:write',
    'payments:read',
    'payments:write',
    'expenses:read',
    'expenses:write',
    'accounting:read',
    'reports:read',
  ],
  Driver: [
    'dashboard:view',
    'deliveries:read',
    'deliveries:write',
    'vehicles:read',
    'orders:read',
  ],
};

export function getPermissionsForRole(role: string): Permission[] {
  return ROLE_PERMISSION_MAP[role as ErpRole] ?? ['dashboard:view'];
}

export function hasRequiredPermissions(
  userPermissions: readonly string[],
  required: readonly Permission[],
): boolean {
  if (userPermissions.includes('*')) return true;
  return required.every((perm) => userPermissions.includes(perm));
}
