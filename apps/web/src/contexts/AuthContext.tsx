import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { User, Session, AuthError } from '@supabase/supabase-js';
import {
  supabase,
  isSupabaseConfigured,
  isInvalidAuthSessionError,
  clearLocalAuthSession,
  onSessionInvalidated,
} from '../lib/supabase';
import { setQueryCacheUser } from '../lib/queryCache';

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ error: AuthError | Error | null }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    onboardingCode?: string
  ) => Promise<{ data: { user: User | null; session: Session | null }; error: AuthError | Error | null }>;
  signOut: () => Promise<{ error: AuthError | Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    setQueryCacheUser(user?.id);
  }, [user?.id]);

  useEffect(() => {
    let isMounted = true;

    // 1. Initial session restoration on startup
    const initializeAuth = async () => {
      try {
        if (!isSupabaseConfigured) {
          if (isMounted) {
            setLoading(false);
          }
          return;
        }

        const { data, error } = await supabase.auth.getSession();
        if (error) {
          console.error('[DhaanyaOS Auth] Error restoring session:', error.message);
          if (isInvalidAuthSessionError(error.message)) {
            await clearLocalAuthSession();
            if (isMounted) {
              setSession(null);
              setUser(null);
              setLoading(false);
            }
            return;
          }
        }

        let activeSession = data.session;
        let activeUser = data.session?.user ?? null;

        // Validate cached session against Supabase Auth so revoked/missing sessions redirect to login
        if (activeSession?.access_token) {
          const { data: userData, error: userError } = await supabase.auth.getUser(
            activeSession.access_token
          );

          if (userError) {
            const isDefinitiveAuthFailure =
              userError.status === 401 ||
              userError.status === 403 ||
              isInvalidAuthSessionError(userError.message);

            if (isDefinitiveAuthFailure) {
              const { data: refreshed, error: refreshError } =
                await supabase.auth.refreshSession();

              if (!refreshError && refreshed.session) {
                activeSession = refreshed.session;
                activeUser = refreshed.session.user;
              } else {
                await clearLocalAuthSession();
                activeSession = null;
                activeUser = null;
              }
            }
          } else if (userData?.user) {
            activeUser = userData.user;
          }
        }

        if (isMounted) {
          setSession(activeSession);
          setUser(activeUser);
          setLoading(false);
        }
      } catch (err) {
        console.error('[DhaanyaOS Auth] Unexpected error initializing session:', err);
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    initializeAuth();

    // 2. Subscribe to auth state changes (LOGIN, LOGOUT, TOKEN_REFRESHED, etc.)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      if (!isMounted) return;

      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      setLoading(false);
    });

    const unsubscribeInvalidated = onSessionInvalidated(() => {
      if (!isMounted) return;
      setSession(null);
      setUser(null);
      setLoading(false);
    });

    // 3. Clean up subscriptions on unmount
    return () => {
      isMounted = false;
      subscription.unsubscribe();
      unsubscribeInvalidated();
    };
  }, []);

  const signIn = async (
    email: string,
    password: string
  ): Promise<{ error: AuthError | Error | null }> => {
    if (!isSupabaseConfigured) {
      return {
        error: new Error('SUPABASE_NOT_CONFIGURED'),
      };
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (!error && data.session) {
        setSession(data.session);
        setUser(data.session.user);
      }

      return { error };
    } catch (err) {
      return {
        error: err instanceof Error ? err : new Error(String(err)),
      };
    }
  };

  const signUp = async (
    email: string,
    password: string,
    fullName: string,
    onboardingCode?: string
  ): Promise<{ data: { user: User | null; session: Session | null }; error: AuthError | Error | null }> => {
    if (!isSupabaseConfigured) {
      return {
        data: { user: null, session: null },
        error: new Error('SUPABASE_NOT_CONFIGURED'),
      };
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          ...(onboardingCode?.trim() ? { onboardingCode: onboardingCode.trim().toUpperCase() } : {}),
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = json?.error?.code;
        if (code === 'PUBLIC_REGISTRATION_DISABLED') {
          return {
            data: { user: null, session: null },
            error: new Error('PUBLIC_REGISTRATION_DISABLED'),
          };
        }
        return {
          data: { user: null, session: null },
          error: new Error(json?.error?.message || `Registration failed: HTTP ${res.status}`),
        };
      }

      const returnedUser = (json?.data?.user ?? null) as User | null;
      const returnedSession = (json?.data?.session ?? null) as Session | null;

      if (returnedSession?.access_token && returnedSession?.refresh_token) {
        const { data: sessionData, error: sessionErr } = await supabase.auth.setSession({
          access_token: returnedSession.access_token,
          refresh_token: returnedSession.refresh_token,
        });
        if (!sessionErr && sessionData.session) {
          setSession(sessionData.session);
          setUser(sessionData.session.user);
          return {
            data: { user: sessionData.session.user, session: sessionData.session },
            error: null,
          };
        }
      }

      return { data: { user: returnedUser, session: returnedSession }, error: null };
    } catch (err) {
      return {
        data: { user: null, session: null },
        error: err instanceof Error ? err : new Error(String(err)),
      };
    }
  };

  const signOut = async (): Promise<{ error: AuthError | Error | null }> => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        await clearLocalAuthSession();
      }
      setUser(null);
      setSession(null);
      return { error };
    } catch (err) {
      await clearLocalAuthSession();
      setUser(null);
      setSession(null);
      return {
        error: err instanceof Error ? err : new Error(String(err)),
      };
    }
  };

  const value = useMemo(
    () => ({
      user,
      session,
      loading,
      isConfigured: isSupabaseConfigured,
      signIn,
      signUp,
      signOut,
    }),
    [user, session, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
