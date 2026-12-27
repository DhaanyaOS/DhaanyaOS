import React, { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { LanguageProvider } from './i18n/LanguageContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { AuthenticatedPlaceholder } from './features/dashboard/AuthenticatedPlaceholder';
import { OnboardingPage } from './features/onboarding/OnboardingPage';
import { WarehousesPage } from './features/warehouses/WarehousesPage';
import { OwnerWarehouseDetailsPage } from './features/warehouses/OwnerWarehouseDetailsPage';
import { EmployeesPage } from './features/employees/EmployeesPage';
import { OwnerEmployeeDetailsPage } from './features/employees/OwnerEmployeeDetailsPage';
import { CommoditiesPage } from './features/commodities/CommoditiesPage';
import { OwnerCommodityDetailsPage } from './features/commodities/OwnerCommodityDetailsPage';
import { EmployeeLandingPage } from './features/employees/EmployeeLandingPage';
import { EmployeeWarehousesPage } from './features/employees/EmployeeWarehousesPage';
import { EmployeeWarehouseDashboardPage } from './features/employees/EmployeeWarehouseDashboardPage';
import { EmployeeStockMovementPage } from './features/employees/EmployeeStockMovementPage';
import { EmployeeSubmissionsPage } from './features/employees/EmployeeSubmissionsPage';
import { StockApprovalsPage } from './features/stock/StockApprovalsPage';
import { StockHistoryPage } from './features/stock/StockHistoryPage';
import { StockReportsPage } from './features/stock/StockReportsPage';
import { OwnerStockMovementPage } from './features/stock/OwnerStockMovementPage';
import { AdminDashboardPage } from './features/admin/AdminDashboardPage';
import { AdminBusinessesPage } from './features/admin/AdminBusinessesPage';
import { AdminOnboardingPage } from './features/admin/AdminOnboardingPage';
import { AdminReportsMonitorPage } from './features/admin/AdminReportsMonitorPage';
import { AdminSupportPage } from './features/admin/AdminSupportPage';
import { AdminTeamPage } from './features/admin/AdminTeamPage';
import { AdminConfigPage } from './features/admin/AdminConfigPage';
import { AdminBillingPage } from './features/admin/AdminBillingPage';
import { AdminSecurityPage } from './features/admin/AdminSecurityPage';
import { AcceptInvitationPage } from './features/invitations/AcceptInvitationPage';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AdminRouteGuard } from './components/AdminRouteGuard';
import { PersistentWorkspaceLayout } from './components/WorkspaceLayout';
import { RoleHomeRedirect } from './components/RoleHomeRedirect';
import { WorkspaceLoadingScreen } from './components/ShimmerSkeletons';
import { ROUTES } from './lib/routes';

const PublicOnlyRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, loading } = useAuth();
  if (loading) return <WorkspaceLoadingScreen />;
  if (user && session) return <RoleHomeRedirect />;
  return <>{children}</>;
};

const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname]);

  return null;
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LanguageProvider>
          <ScrollToTop />
          <Routes>
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <LoginPage />
                </PublicOnlyRoute>
              }
            />
            <Route
              path="/register"
              element={
                <PublicOnlyRoute>
                  <RegisterPage />
                </PublicOnlyRoute>
              }
            />
            <Route path={ROUTES.ACCEPT_INVITATION} element={<AcceptInvitationPage />} />

            {/* Pre-role onboarding */}
            <Route
              path={ROUTES.ONBOARDING}
              element={
                <ProtectedRoute>
                  <OnboardingPage />
                </ProtectedRoute>
              }
            />

            {/* Shared Persistent Workspace Shell (keeps navbar, sidebar, logo, theme/language/status mounted across route switches) */}
            <Route
              element={
                <ProtectedRoute>
                  <PersistentWorkspaceLayout />
                </ProtectedRoute>
              }
            >
              {/* Employee routes: /employee/{page-name} */}
              <Route
                path={ROUTES.EMPLOYEE.ROOT}
                element={<Navigate to={ROUTES.EMPLOYEE.STOCK_MOVEMENT} replace />}
              />
              <Route path={ROUTES.EMPLOYEE.DASHBOARD} element={<EmployeeLandingPage />} />
              <Route path={ROUTES.EMPLOYEE.WAREHOUSES} element={<EmployeeWarehousesPage />} />
              <Route
                path={ROUTES.EMPLOYEE.WAREHOUSE_DETAIL}
                element={<EmployeeWarehouseDashboardPage />}
              />
              <Route
                path={ROUTES.EMPLOYEE.STOCK_MOVEMENT}
                element={<EmployeeStockMovementPage />}
              />
              <Route path={ROUTES.EMPLOYEE.SUBMISSIONS} element={<EmployeeSubmissionsPage />} />

              {/* Owner routes: /owner/{page-name} */}
              <Route
                path={ROUTES.OWNER.ROOT}
                element={<Navigate to={ROUTES.OWNER.DASHBOARD} replace />}
              />
              <Route path={ROUTES.OWNER.DASHBOARD} element={<AuthenticatedPlaceholder />} />
              <Route path={ROUTES.OWNER.WAREHOUSES} element={<WarehousesPage />} />
              <Route
                path={ROUTES.OWNER.WAREHOUSE_DETAIL}
                element={<OwnerWarehouseDetailsPage />}
              />
              <Route path={ROUTES.OWNER.EMPLOYEES} element={<EmployeesPage />} />
              <Route
                path={ROUTES.OWNER.EMPLOYEE_DETAIL}
                element={<OwnerEmployeeDetailsPage />}
              />
              <Route path={ROUTES.OWNER.COMMODITIES} element={<CommoditiesPage />} />
              <Route
                path={ROUTES.OWNER.COMMODITY_DETAIL}
                element={<OwnerCommodityDetailsPage />}
              />
              <Route path={ROUTES.OWNER.STOCK_APPROVALS} element={<StockApprovalsPage />} />
              <Route path={ROUTES.OWNER.STOCK_HISTORY} element={<StockHistoryPage />} />
              <Route path={ROUTES.OWNER.STOCK_REPORTS} element={<StockReportsPage />} />
              <Route path={ROUTES.OWNER.STOCK_MOVEMENT} element={<OwnerStockMovementPage />} />

              {/* Platform Operator & Root Governance routes: /admin/{section} */}
              <Route
                path={ROUTES.ADMIN.ROOT}
                element={<Navigate to={ROUTES.ADMIN.DASHBOARD} replace />}
              />
              <Route
                path={ROUTES.ADMIN.DASHBOARD}
                element={
                  <AdminRouteGuard>
                    <AdminDashboardPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.BUSINESSES}
                element={
                  <AdminRouteGuard>
                    <AdminBusinessesPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.ONBOARDING}
                element={
                  <AdminRouteGuard>
                    <AdminOnboardingPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.REPORTS_MONITOR}
                element={
                  <AdminRouteGuard>
                    <AdminReportsMonitorPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.SUPPORT}
                element={
                  <AdminRouteGuard>
                    <AdminSupportPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.TEAM}
                element={
                  <AdminRouteGuard requireSuperAdmin>
                    <AdminTeamPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.CONFIG}
                element={
                  <AdminRouteGuard requireSuperAdmin>
                    <AdminConfigPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.BILLING}
                element={
                  <AdminRouteGuard requireSuperAdmin>
                    <AdminBillingPage />
                  </AdminRouteGuard>
                }
              />
              <Route
                path={ROUTES.ADMIN.SECURITY}
                element={
                  <AdminRouteGuard requireSuperAdmin>
                    <AdminSecurityPage />
                  </AdminRouteGuard>
                }
              />
            </Route>

            {/* Legacy redirects for backwards compatibility */}
            <Route path="/employee-home" element={<Navigate to={ROUTES.EMPLOYEE.STOCK_MOVEMENT} replace />} />
            <Route path="/dashboard" element={<Navigate to={ROUTES.OWNER.DASHBOARD} replace />} />
            <Route path="/warehouses" element={<Navigate to={ROUTES.OWNER.WAREHOUSES} replace />} />
            <Route path="/employees" element={<Navigate to={ROUTES.OWNER.EMPLOYEES} replace />} />
            <Route path="/commodities" element={<Navigate to={ROUTES.OWNER.COMMODITIES} replace />} />
            <Route path="/stock-approvals" element={<Navigate to={ROUTES.OWNER.STOCK_APPROVALS} replace />} />
            <Route path="/stock-history" element={<Navigate to={ROUTES.OWNER.STOCK_HISTORY} replace />} />
            <Route path="/stock-reports" element={<Navigate to={ROUTES.OWNER.STOCK_REPORTS} replace />} />

            <Route path="/" element={<RoleHomeRedirect />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
