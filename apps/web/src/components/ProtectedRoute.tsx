import React from 'react';
import { Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ROUTES } from '../lib/routes';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="p-2 bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl shadow-xs">
            <Loader2 className="w-8 h-8 text-[#15548A] dark:text-[#258DB1] animate-spin" />
          </div>
          <span className="text-xs font-semibold tracking-wider uppercase text-[#64748B] dark:text-[#AAB5C2]">
            Verifying session...
          </span>
        </div>
      </div>
    );
  }

  if (!user || !session) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  return <>{children}</>;
};

