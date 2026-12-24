import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../i18n/LanguageContext';
import { ROUTES } from '../lib/routes';
import { WorkspaceLoadingScreen } from './ShimmerSkeletons';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, loading } = useAuth();
  const { t } = useTranslation();

  if (loading) {
    return <WorkspaceLoadingScreen label={t.workspace.verifyingSession} />;
  }

  if (!user || !session) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  return <>{children}</>;
};

