export const ROLES = {
  ADMIN: 'admin',
  IT_SUPPORT: 'it_support',
  EMPLOYEE: 'employee',
  FINANCE: 'finance',
  PURCHASING: 'purchasing',
} as const;

export const PERMISSIONS = {
  USER_MANAGE: 'user.manage',
  EMPLOYEE_READ: 'employee.read',
  EMPLOYEE_MANAGE: 'employee.manage',
  ASSET_READ: 'asset.read',
  ASSET_READ_OWN: 'asset.read_own',
  ASSET_MANAGE: 'asset.manage',
  ASSET_PRICE_READ: 'asset.price.read',
  BARCODE_MANAGE: 'barcode.manage',
  BORROW_REQUEST: 'borrow.request',
  BORROW_READ_OWN: 'borrow.read_own',
  BORROW_READ_ALL: 'borrow.read_all',
  BORROW_APPROVE: 'borrow.approve',
  BORROW_HANDOVER: 'borrow.handover',
  REQUISITION_REQUEST: 'requisition.request',
  REQUISITION_READ_OWN: 'requisition.read_own',
  REQUISITION_READ_ALL: 'requisition.read_all',
  REQUISITION_APPROVE: 'requisition.approve',
  REQUISITION_ISSUE: 'requisition.issue',
  CONSUMABLE_READ: 'consumable.read',
  CONSUMABLE_MANAGE: 'consumable.manage',
  REPAIR_REPORT: 'repair.report',
  REPAIR_READ_OWN: 'repair.read_own',
  REPAIR_READ_ALL: 'repair.read_all',
  REPAIR_MANAGE: 'repair.manage',
  REPAIR_COST_READ: 'repair.cost.read',
  LIFECYCLE_MANAGE: 'lifecycle.manage',
  DASHBOARD_VIEW: 'dashboard.view',
  REPORT_VIEW: 'report.view',
  REPORT_FINANCE: 'report.finance',
  SETTING_MANAGE: 'setting.manage',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;

export const ROLE_DEFINITIONS: Record<string, { name: string; permissions: PermissionCode[] }> = {
  [ROLES.ADMIN]: { name: 'ผู้ดูแลระบบ', permissions: Object.values(P) },
  [ROLES.IT_SUPPORT]: {
    name: 'เจ้าหน้าที่ IT',
    // No price / cost permissions (decision confirmed with the business owner)
    permissions: [
      P.EMPLOYEE_READ, P.ASSET_READ, P.ASSET_MANAGE, P.BARCODE_MANAGE,
      P.BORROW_READ_ALL, P.BORROW_HANDOVER, P.REQUISITION_READ_ALL, P.REQUISITION_ISSUE,
      P.CONSUMABLE_READ, P.CONSUMABLE_MANAGE,
      P.REPAIR_READ_ALL, P.REPAIR_MANAGE, P.REPAIR_REPORT,
      P.LIFECYCLE_MANAGE, P.DASHBOARD_VIEW, P.REPORT_VIEW,
    ],
  },
  [ROLES.EMPLOYEE]: {
    name: 'พนักงาน',
    permissions: [
      P.ASSET_READ_OWN, P.BORROW_REQUEST, P.BORROW_READ_OWN, P.REQUISITION_REQUEST, P.REQUISITION_READ_OWN,
      P.CONSUMABLE_READ, P.REPAIR_REPORT, P.REPAIR_READ_OWN, P.DASHBOARD_VIEW,
    ],
  },
  [ROLES.FINANCE]: {
    name: 'การเงิน',
    permissions: [P.ASSET_READ, P.ASSET_PRICE_READ, P.REPAIR_READ_ALL, P.REPAIR_COST_READ, P.DASHBOARD_VIEW, P.REPORT_VIEW, P.REPORT_FINANCE],
  },
  [ROLES.PURCHASING]: {
    name: 'จัดซื้อ',
    permissions: [P.ASSET_READ, P.REPAIR_READ_ALL, P.CONSUMABLE_READ, P.BORROW_READ_ALL, P.REQUISITION_READ_ALL, P.DASHBOARD_VIEW, P.REPORT_VIEW],
  },
};

