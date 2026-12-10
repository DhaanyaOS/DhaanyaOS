import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { LanguageProvider } from './i18n/LanguageContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { AuthenticatedPlaceholder } from './features/dashboard/AuthenticatedPlaceholder';
import { OnboardingPage } from './features/onboarding/OnboardingPage';
import { WarehousesPage } from './features/warehouses/WarehousesPage';
import { EmployeesPage } from './features/employees/EmployeesPage';
import { CommoditiesPage } from './features/commodities/CommoditiesPage';
import { EmployeeLandingPage } from './features/employees/EmployeeLandingPage';
import { EmployeeWarehousesPage } from './features/employees/EmployeeWarehousesPage';
import { EmployeeWarehouseDashboardPage } from './features/employees/EmployeeWarehouseDashboardPage';
import { EmployeeStockMovementPage } from './features/employees/EmployeeStockMovementPage';
import { EmployeeSubmissionsPage } from './features/employees/EmployeeSubmissionsPage';
import { StockApprovalsPage } from './features/stock/StockApprovalsPage';
import { AcceptInvitationPage } from './features/invitations/AcceptInvitationPage';
import { ProtectedRoute } from './components/ProtectedRoute';
import { RoleHomeRedirect } from './components/RoleHomeRedirect';
import { ROUTES } from './lib/routes';

const PublicOnlyRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, loading } = useAuth();
  if (loading) return null;
  if (user && session) return <RoleHomeRedirect />;
  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LanguageProvider>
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

            {/* Employee routes: /employee/{page-name} */}
            <Route
              path={ROUTES.EMPLOYEE.ROOT}
              element={<Navigate to={ROUTES.EMPLOYEE.DASHBOARD} replace />}
            />
            <Route
              path={ROUTES.EMPLOYEE.DASHBOARD}
              element={
                <ProtectedRoute>
                  <EmployeeLandingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.EMPLOYEE.WAREHOUSES}
              element={
                <ProtectedRoute>
                  <EmployeeWarehousesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.EMPLOYEE.WAREHOUSE_DETAIL}
              element={
                <ProtectedRoute>
                  <EmployeeWarehouseDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.EMPLOYEE.STOCK_MOVEMENT}
              element={
                <ProtectedRoute>
                  <EmployeeStockMovementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.EMPLOYEE.SUBMISSIONS}
              element={
                <ProtectedRoute>
                  <EmployeeSubmissionsPage />
                </ProtectedRoute>
              }
            />

            {/* Pre-role onboarding */}
            <Route
              path={ROUTES.ONBOARDING}
              element={
                <ProtectedRoute>
                  <OnboardingPage />
                </ProtectedRoute>
              }
            />

            {/* Owner routes: /owner/{page-name} */}
            <Route
              path={ROUTES.OWNER.ROOT}
              element={<Navigate to={ROUTES.OWNER.DASHBOARD} replace />}
            />
            <Route
              path={ROUTES.OWNER.DASHBOARD}
              element={
                <ProtectedRoute>
                  <AuthenticatedPlaceholder />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.OWNER.WAREHOUSES}
              element={
                <ProtectedRoute>
                  <WarehousesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.OWNER.EMPLOYEES}
              element={
                <ProtectedRoute>
                  <EmployeesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.OWNER.COMMODITIES}
              element={
                <ProtectedRoute>
                  <CommoditiesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path={ROUTES.OWNER.STOCK_APPROVALS}
              element={
                <ProtectedRoute>
                  <StockApprovalsPage />
                </ProtectedRoute>
              }
            />

            {/* Legacy redirects for backwards compatibility */}
            <Route path="/employee-home" element={<Navigate to={ROUTES.EMPLOYEE.DASHBOARD} replace />} />
            <Route path="/dashboard" element={<Navigate to={ROUTES.OWNER.DASHBOARD} replace />} />
            <Route path="/warehouses" element={<Navigate to={ROUTES.OWNER.WAREHOUSES} replace />} />
            <Route path="/employees" element={<Navigate to={ROUTES.OWNER.EMPLOYEES} replace />} />
            <Route path="/commodities" element={<Navigate to={ROUTES.OWNER.COMMODITIES} replace />} />
            <Route path="/stock-approvals" element={<Navigate to={ROUTES.OWNER.STOCK_APPROVALS} replace />} />

            <Route path="/" element={<RoleHomeRedirect />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
