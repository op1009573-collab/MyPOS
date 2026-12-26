import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  permissions,
  rolePermissions,
  roles,
  systemSettings,
  users,
} from '../db/schema.ts';

export const CORE_ROLES = [
  {
    slug: 'admin',
    name: 'System Administrator',
    description:
      'Complete system authority over user accounts, role permissions, approval workflows, POS operations, and business reports.',
  },
  {
    slug: 'manager',
    name: 'Manager',
    description:
      'Holistic visibility into POS sales, customer orders, financial reports, and staff monitoring; restricted actions require admin approval.',
  },
  {
    slug: 'cashier',
    name: 'Cashier',
    description:
      'Point-of-Sale checkout, customer order processing, receipts, and personal transaction history.',
  },
] as const;

export const CORE_PERMISSIONS = [
  {
    code: 'dashboard',
    name: 'Dashboard Overview',
    description: 'Access role-specific operational dashboard summary.',
    category: 'General',
  },
  {
    code: 'process_sales',
    name: 'Process Sales (POS)',
    description: 'Create orders, accept payments, issue receipts, and complete POS sales.',
    category: 'Sales & POS',
  },
  {
    code: 'view_sales',
    name: 'View Sales & Transactions',
    description: 'View transaction history and sales records (Cashiers see personal sales only).',
    category: 'Sales & POS',
  },
  {
    code: 'manage_products',
    name: 'Manage Products & Menu',
    description: 'Add, edit, toggle availability, or delete menu products and categories.',
    category: 'Menu & Pricing',
  },
  {
    code: 'modify_prices',
    name: 'Modify Product Prices',
    description: 'Change selling prices or cost figures of existing menu items.',
    category: 'Menu & Pricing',
  },
  {
    code: 'view_financial_reports',
    name: 'View Financial Reports',
    description: 'Access daily/weekly/monthly sales, expense summaries, and net income analytics.',
    category: 'Finance & Reports',
  },
  {
    code: 'manage_expenses',
    name: 'Manage Expenses',
    description: 'Record, edit, or delete business operating expenses.',
    category: 'Finance & Reports',
  },
  {
    code: 'manage_employees',
    name: 'Manage Employees',
    description: 'Create employee accounts, approve pending accounts, delete accounts, or reset passwords.',
    category: 'Administration',
  },
  {
    code: 'manage_permissions',
    name: 'Manage Permissions & Approvals',
    description: 'Configure role matrices, grant/revoke employee permissions, and decide access requests.',
    category: 'Administration',
  },
  {
    code: 'view_activity_logs',
    name: 'View System Activity Logs',
    description: 'Inspect audit trails of logins, permission changes, and data modifications.',
    category: 'Administration',
  },
  {
    code: 'system_settings',
    name: 'System Settings',
    description: 'Modify business branch metadata, receipt footer, and system-wide configuration.',
    category: 'Administration',
  },
] as const;

export const DEFAULT_MATRIX: Record<string, Record<string, string>> = {
  admin: {
    dashboard: 'yes',
    process_sales: 'yes',
    view_sales: 'yes',
    manage_products: 'yes',
    modify_prices: 'yes',
    view_financial_reports: 'yes',
    manage_expenses: 'yes',
    manage_employees: 'yes',
    manage_permissions: 'yes',
    view_activity_logs: 'yes',
    system_settings: 'yes',
  },
  manager: {
    dashboard: 'yes',
    process_sales: 'restricted',
    view_sales: 'yes',
    manage_products: 'restricted',
    modify_prices: 'restricted',
    view_financial_reports: 'yes',
    manage_expenses: 'restricted',
    manage_employees: 'restricted',
    manage_permissions: 'no',
    view_activity_logs: 'restricted',
    system_settings: 'no',
  },
  cashier: {
    dashboard: 'yes',
    process_sales: 'yes',
    view_sales: 'personal_only',
    manage_products: 'no',
    modify_prices: 'no',
    view_financial_reports: 'no',
    manage_expenses: 'no',
    manage_employees: 'no',
    manage_permissions: 'no',
    view_activity_logs: 'no',
    system_settings: 'no',
  },
};

export async function ensureCoreRbacAndSettings(): Promise<Record<string, number>> {
  const roleIdBySlug: Record<string, number> = {};

  for (const r of CORE_ROLES) {
    const existing = await db.select().from(roles).where(eq(roles.slug, r.slug)).limit(1);
    if (existing[0]) {
      roleIdBySlug[r.slug] = existing[0].id;
    } else {
      const inserted = await db.insert(roles).values(r).returning();
      roleIdBySlug[r.slug] = inserted[0].id;
    }
  }

  const permIdByCode: Record<string, number> = {};
  for (const p of CORE_PERMISSIONS) {
    const existing = await db
      .select()
      .from(permissions)
      .where(eq(permissions.code, p.code))
      .limit(1);
    if (existing[0]) {
      permIdByCode[p.code] = existing[0].id;
    } else {
      const inserted = await db.insert(permissions).values(p).returning();
      permIdByCode[p.code] = inserted[0].id;
    }
  }

  const existingMatrixCount = await db.select({ value: count() }).from(rolePermissions);
  if (Number(existingMatrixCount[0]?.value ?? 0) === 0) {
    for (const [roleSlug, permMap] of Object.entries(DEFAULT_MATRIX)) {
      const roleId = roleIdBySlug[roleSlug];
      for (const [permCode, accessLevel] of Object.entries(permMap)) {
        const permissionId = permIdByCode[permCode];
        if (roleId && permissionId) {
          await db
            .insert(rolePermissions)
            .values({ roleId, permissionId, accessLevel })
            .onConflictDoNothing();
        }
      }
    }
  }

  const defaultSettings: Array<{ key: string; value: string }> = [
    { key: 'business_name', value: 'No Choice Food Hub' },
    { key: 'system_abbreviation', value: 'NCFH-MS' },
    { key: 'branch_address', value: 'Rizal Avenue, Calbayog City, Western Samar' },
    { key: 'contact_number', value: '(055) 209-1842' },
    { key: 'receipt_footer', value: 'Thank you for dining with No Choice Food Hub, Calbayog City!' },
    { key: 'currency_symbol', value: '₱' },
  ];

  for (const setting of defaultSettings) {
    await db.insert(systemSettings).values(setting).onConflictDoNothing();
  }

  return roleIdBySlug;
}

export async function getUserCount(): Promise<number> {
  const res = await db.select({ value: count() }).from(users);
  return Number(res[0]?.value ?? 0);
}
