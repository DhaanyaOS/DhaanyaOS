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

const PublicOnlyRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/dashboard" replace />;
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
            <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
            <Route
              path="/employee-home"
              element={
                <ProtectedRoute>
                  <EmployeeLandingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/employee/dashboard"
              element={<Navigate to="/employee-home" replace />}
            />
            <Route
              path="/employee/warehouses"
              element={
                <ProtectedRoute>
                  <EmployeeWarehousesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/employee/warehouses/:warehouseId"
              element={
                <ProtectedRoute>
                  <EmployeeWarehouseDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/employee/stock-movement"
              element={
                <ProtectedRoute>
                  <EmployeeStockMovementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/employee/submissions"
              element={
                <ProtectedRoute>
                  <EmployeeSubmissionsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/onboarding"
              element={
                <ProtectedRoute>
                  <OnboardingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <AuthenticatedPlaceholder />
                </ProtectedRoute>
              }
            />
            <Route
              path="/warehouses"
              element={
                <ProtectedRoute>
                  <WarehousesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/employees"
              element={
                <ProtectedRoute>
                  <EmployeesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/commodities"
              element={
                <ProtectedRoute>
                  <CommoditiesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/stock-approvals"
              element={
                <ProtectedRoute>
                  <StockApprovalsPage />
                </ProtectedRoute>
              }
            />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
