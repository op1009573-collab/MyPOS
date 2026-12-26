export type RoleSlug = 'admin' | 'manager' | 'cashier';
export type AccessLevel = 'yes' | 'no' | 'restricted' | 'personal_only';

export interface AuthUser {
  id: number;
  uid: string | null;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  roleId: number;
  roleSlug: RoleSlug;
  roleName: string;
  accountStatus: 'Pending' | 'Active' | 'Deactivated';
  isActive: boolean;
  effectivePermissions: Record<string, AccessLevel>;
}

export interface RoleRecord {
  id: number;
  slug: RoleSlug;
  name: string;
  description: string;
}

export interface PermissionRecord {
  id: number;
  code: string;
  name: string;
  description: string;
  category: string;
}

export interface EmployeeRecord {
  id: number;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  accountStatus: 'Pending' | 'Active' | 'Deactivated';
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roleId: number;
  roleSlug: RoleSlug;
  roleName: string;
  effectivePermissions?: Record<string, AccessLevel>;
  overrides?: Array<{ id: number; permissionId: number; isGranted: boolean }>;
}

export interface PermissionRequestRecord {
  id: number;
  userId: number;
  employeeName: string;
  employeeUsername: string;
  roleName: string;
  permissionId: number;
  permissionCode: string;
  permissionName: string;
  permissionCategory: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Revoked';
  reviewNote: string;
  reviewedAt: string | null;
  createdAt: string;
}

export interface ActivityLogRecord {
  id: number;
  userId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  module: string;
  details: string;
  targetType: string;
  targetId: string;
  createdAt: string;
}

export interface ProductCategory {
  id: number;
  name: string;
  description: string;
  sortOrder: number;
}

export interface ProductRecord {
  id: number;
  categoryId: number;
  categoryName: string;
  sku: string;
  name: string;
  description: string;
  price: string;
  cost: string;
  imageUrl: string;
  isAvailable: boolean;
  unitsSold: number;
}

export interface OrderItemRecord {
  id?: number;
  productId: number | null;
  productName: string;
  quantity: number;
  unitPrice: string | number;
  subtotal: string | number;
}

export interface OrderRecord {
  id: number;
  orderNumber: string;
  cashierId: number | null;
  cashierName: string;
  customerName: string;
  orderType: string;
  tableNumber: string;
  status: 'Pending' | 'Preparing' | 'Completed' | 'Cancelled';
  subtotal: string;
  discount: string;
  totalAmount: string;
  notes: string;
  createdAt: string;
  items: OrderItemRecord[];
}

export interface SaleRecord {
  id: number;
  receiptNumber: string;
  orderId: number | null;
  cashierId: number | null;
  cashierName: string;
  customerName: string;
  paymentMethod: string;
  subtotal: string;
  discount: string;
  totalAmount: string;
  amountTendered: string;
  changeAmount: string;
  status: string;
  createdAt: string;
  items: OrderItemRecord[];
}

export interface ExpenseRecord {
  id: number;
  recordedBy: number | null;
  recordedByName: string;
  category: string;
  description: string;
  amount: string;
  expenseDate: string;
  referenceNo: string;
  createdAt: string;
}
