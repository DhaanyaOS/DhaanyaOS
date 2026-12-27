/**
 * Centralized role-scoped route definitions following the `/{role}/{page-name}` convention.
 */
export const ROUTES = {
  LOGIN: '/login',
  REGISTER: '/register',
  ACCEPT_INVITATION: '/accept-invitation',
  ONBOARDING: '/onboarding',
  OWNER: {
    ROOT: '/owner',
    DASHBOARD: '/owner/dashboard',
    WAREHOUSES: '/owner/warehouses',
    WAREHOUSE_DETAIL: '/owner/warehouses/:warehouseId',
    EMPLOYEES: '/owner/employees',
    EMPLOYEE_DETAIL: '/owner/employees/:employeeId',
    COMMODITIES: '/owner/commodities',
    COMMODITY_DETAIL: '/owner/commodities/:commodityId',
    STOCK_APPROVALS: '/owner/stock-approvals',
    STOCK_HISTORY: '/owner/stock-history',
    STOCK_REPORTS: '/owner/stock-reports',
    STOCK_MOVEMENT: '/owner/stock-movement',
  },
  EMPLOYEE: {
    ROOT: '/employee',
    DASHBOARD: '/employee/dashboard',
    WAREHOUSES: '/employee/warehouses',
    WAREHOUSE_DETAIL: '/employee/warehouses/:warehouseId',
    STOCK_MOVEMENT: '/employee/stock-movement',
    SUBMISSIONS: '/employee/submissions',
  },
  ADMIN: {
    ROOT: '/admin',
    DASHBOARD: '/admin/dashboard',
    BUSINESSES: '/admin/businesses',
    ONBOARDING: '/admin/onboarding',
    REPORTS_MONITOR: '/admin/reports-monitor',
    SUPPORT: '/admin/support',
    TEAM: '/admin/team',
    CONFIG: '/admin/config',
    BILLING: '/admin/billing',
    SECURITY: '/admin/security',
  },
} as const;

/**
 * Builds a role-scoped URL path (`/{role}/{page-name}`) for existing and future roles.
 */
export function buildRoleRoute(role: string, pageName: string): string {
  const normalizedRole = role.trim().toLowerCase();
  const normalizedPage = pageName.trim().replace(/^\/+/, '');
  return `/${normalizedRole}/${normalizedPage}`;
}

/**
 * Resolves the default dashboard URL for a membership or platform operator role.
 */
export function getRoleHomeRoute(role?: string | null): string {
  const normalized = (role || '').trim().toUpperCase();
  if (normalized === 'SUPER_ADMIN' || normalized === 'PLATFORM_ADMIN') {
    return ROUTES.ADMIN.DASHBOARD;
  }
  if (normalized === 'EMPLOYEE') {
    return ROUTES.EMPLOYEE.STOCK_MOVEMENT;
  }
  if (normalized === 'OWNER' || normalized === 'ADMIN') {
    return ROUTES.OWNER.DASHBOARD;
  }
  if (normalized) {
    return buildRoleRoute(normalized, 'dashboard');
  }
  return ROUTES.OWNER.DASHBOARD;
}
