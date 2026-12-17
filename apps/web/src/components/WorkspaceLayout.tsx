import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Warehouse as WarehouseIcon,
  Users,
  Package,
  ClipboardCheck,
  History,
  FileBarChart2,
  ArrowLeftRight,
  ClipboardList,
  LogOut,
  Loader2,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Building2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../i18n/LanguageContext';
import { LanguageSelector } from './LanguageSelector';
import { ThemeToggle } from './ThemeToggle';
import { SystemStatusBadge } from './SystemStatusBadge';
import { ROUTES, getRoleHomeRoute } from '../lib/routes';
import { onSessionInvalidated } from '../lib/supabase';

interface WorkspaceLayoutProps {
  businessName?: string;
  role?: string;
  children: React.ReactNode;
}

interface WorkspaceShellIdentity {
  businessName?: string;
  role?: string;
}

interface WorkspaceShellContextValue extends WorkspaceShellIdentity {
  syncIdentity: (next: WorkspaceShellIdentity) => void;
}

const IsInsidePersistentShellContext = createContext(false);
const WorkspaceShellIdentityContext = createContext<WorkspaceShellContextValue | null>(null);

const WorkspaceBrandLogo = React.memo<{
  homePath: string;
  brandName: string;
}>(({ homePath, brandName }) => (
  <Link to={homePath} className="flex items-center gap-2.5 shrink-0">
    <div className="p-1 bg-[#F7F8F7] rounded-lg border border-[#E5E9EF] dark:border-slate-700">
      <img
        src="/brand/dhaanyaos-logo.png"
        alt="DhaanyaOS Logo"
        className="h-8 w-auto object-contain"
      />
    </div>
    <span className="hidden sm:inline text-sm font-extrabold tracking-tight text-[#15548A] dark:text-[#38BDF8]">
      {brandName}
    </span>
  </Link>
));

const WorkspaceFooter = React.memo<{ copyright: string }>(({ copyright }) => (
  <footer className="border-t border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] py-4 px-4 text-center text-xs text-[#64748B] dark:text-[#AAB5C2] transition-colors duration-200">
    <p>{copyright}</p>
  </footer>
));

const SIDEBAR_STORAGE_KEY = 'dhaanyaos_sidebar_collapsed';

// Keep the active user's workspace identity across route transitions so the
// sidebar role, navigation items, and business badge do not flicker while pages refetch.
let cachedWorkspaceIdentity: {
  userId: string;
  businessName?: string;
  role?: string;
} | null = null;

function getUserInitials(fullName?: string, email?: string): string {
  const cleaned = (fullName || '').trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return parts[0].slice(0, 1).toUpperCase();
  }
  const emailTrimmed = (email || '').trim();
  if (emailTrimmed) {
    return emailTrimmed.slice(0, 1).toUpperCase();
  }
  return 'U';
}

const WorkspaceLayoutShell: React.FC<WorkspaceLayoutProps> = ({
  businessName,
  role,
  children,
}) => {
  const { user, signOut } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const drawerScrollRef = useRef<HTMLDivElement | null>(null);

  // Close mobile drawer automatically after navigation or Escape key
  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const handleViewportChange = (event: MediaQueryListEvent | MediaQueryList) => {
      if (event.matches) {
        setMobileDrawerOpen(false);
      }
    };

    handleViewportChange(mediaQuery);
    mediaQuery.addEventListener('change', handleViewportChange);
    return () => mediaQuery.removeEventListener('change', handleViewportChange);
  }, []);

  // Lock background page scroll on medium and smaller screens while the mobile drawer is open
  useEffect(() => {
    if (!mobileDrawerOpen || window.innerWidth >= 1024) return;

    const { body, documentElement } = document;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    const prevHtmlOverflow = documentElement.style.overflow;
    const prevHtmlOverscroll = documentElement.style.overscrollBehavior;

    documentElement.style.overflow = 'hidden';
    documentElement.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    const shouldAllowDrawerScroll = (target: EventTarget | null): boolean => {
      const container = drawerScrollRef.current;
      if (!container || !(target instanceof Node) || !container.contains(target)) {
        return false;
      }
      return container.scrollHeight > container.clientHeight;
    };

    const handleScrollAttempt = (event: TouchEvent | WheelEvent) => {
      if (!shouldAllowDrawerScroll(event.target)) {
        event.preventDefault();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDrawerOpen(false);
      }
    };

    document.addEventListener('touchmove', handleScrollAttempt, { passive: false });
    document.addEventListener('wheel', handleScrollAttempt, { passive: false });
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('touchmove', handleScrollAttempt);
      document.removeEventListener('wheel', handleScrollAttempt);
      document.removeEventListener('keydown', handleKeyDown);
      documentElement.style.overflow = prevHtmlOverflow;
      documentElement.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, [mobileDrawerOpen]);

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    cachedWorkspaceIdentity = null;
    await signOut();
    setIsSigningOut(false);
  };

  const currentUserId = user?.id || null;
  if (currentUserId && (businessName || role)) {
    const prev =
      cachedWorkspaceIdentity && cachedWorkspaceIdentity.userId === currentUserId
        ? cachedWorkspaceIdentity
        : { userId: currentUserId };
    cachedWorkspaceIdentity = {
      userId: currentUserId,
      businessName: businessName || prev.businessName,
      role: role || prev.role,
    };
  } else if (!currentUserId) {
    cachedWorkspaceIdentity = null;
  }

  const cachedForUser =
    currentUserId && cachedWorkspaceIdentity?.userId === currentUserId
      ? cachedWorkspaceIdentity
      : null;

  const effectiveBusinessName = businessName || cachedForUser?.businessName;
  const isEmployeeRoute = location.pathname.startsWith('/employee/');
  const isEmployeeAuthType = user?.user_metadata?.auth_type === 'EMPLOYEE_PHONE';
  const resolvedRole = (
    role ||
    cachedForUser?.role ||
    (isEmployeeRoute || isEmployeeAuthType ? 'EMPLOYEE' : '')
  ).toUpperCase();

  const isEmployee = resolvedRole === 'EMPLOYEE' || isEmployeeRoute || isEmployeeAuthType;
  const isOwnerOrAdmin = resolvedRole === 'OWNER' || resolvedRole === 'ADMIN';
  const homePath = isEmployee ? ROUTES.EMPLOYEE.DASHBOARD : getRoleHomeRoute(resolvedRole);

  const navItems = useMemo(
    () =>
      isEmployee
        ? [
            {
              to: ROUTES.EMPLOYEE.DASHBOARD,
              label: t.workspace.navEmployeeDashboard,
              icon: LayoutDashboard,
              isActive: location.pathname === ROUTES.EMPLOYEE.DASHBOARD,
            },
            {
              to: ROUTES.EMPLOYEE.WAREHOUSES,
              label: t.workspace.navEmployeeWarehouses,
              icon: WarehouseIcon,
              isActive: location.pathname.startsWith(ROUTES.EMPLOYEE.WAREHOUSES),
            },
            {
              to: ROUTES.EMPLOYEE.STOCK_MOVEMENT,
              label: t.workspace.navEmployeeStockMovement,
              icon: ArrowLeftRight,
              isActive: location.pathname.startsWith(ROUTES.EMPLOYEE.STOCK_MOVEMENT),
            },
            {
              to: ROUTES.EMPLOYEE.SUBMISSIONS,
              label: t.workspace.navEmployeeSubmissions,
              icon: ClipboardList,
              isActive: location.pathname.startsWith(ROUTES.EMPLOYEE.SUBMISSIONS),
            },
          ]
        : isOwnerOrAdmin || !isEmployeeRoute
          ? [
              {
                to: ROUTES.OWNER.DASHBOARD,
                label: t.workspace.navOverview,
                icon: LayoutDashboard,
                isActive: location.pathname === ROUTES.OWNER.DASHBOARD,
              },
              {
                to: ROUTES.OWNER.WAREHOUSES,
                label: t.workspace.navWarehouses,
                icon: WarehouseIcon,
                isActive: location.pathname.startsWith(ROUTES.OWNER.WAREHOUSES),
              },
              {
                to: ROUTES.OWNER.EMPLOYEES,
                label: t.workspace.navEmployees,
                icon: Users,
                isActive: location.pathname.startsWith(ROUTES.OWNER.EMPLOYEES),
              },
              {
                to: ROUTES.OWNER.COMMODITIES,
                label: t.workspace.navCommodities,
                icon: Package,
                isActive: location.pathname.startsWith(ROUTES.OWNER.COMMODITIES),
              },
              {
                to: ROUTES.OWNER.STOCK_APPROVALS,
                label: t.workspace.navStockApprovals,
                icon: ClipboardCheck,
                isActive: location.pathname.startsWith(ROUTES.OWNER.STOCK_APPROVALS),
              },
              {
                to: ROUTES.OWNER.STOCK_HISTORY,
                label: t.workspace.navStockHistory,
                icon: History,
                isActive: location.pathname.startsWith(ROUTES.OWNER.STOCK_HISTORY),
              },
              {
                to: ROUTES.OWNER.STOCK_REPORTS,
                label: t.workspace.navStockReports,
                icon: FileBarChart2,
                isActive: location.pathname.startsWith(ROUTES.OWNER.STOCK_REPORTS),
              },
              {
                to: ROUTES.OWNER.STOCK_MOVEMENT,
                label: t.workspace.navStockMovement,
                icon: ArrowLeftRight,
                isActive: location.pathname.startsWith(ROUTES.OWNER.STOCK_MOVEMENT),
              },
            ]
          : [],
    [isEmployee, isEmployeeRoute, isOwnerOrAdmin, location.pathname, t.workspace]
  );

  const rawFullName =
    typeof user?.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : '';
  const userDisplayName = rawFullName || user?.email || '';
  const avatarUrl =
    (typeof user?.user_metadata?.avatar_url === 'string' &&
      user.user_metadata.avatar_url.trim()) ||
    (typeof user?.user_metadata?.picture === 'string' &&
      user.user_metadata.picture.trim()) ||
    '';
  const userInitials = getUserInitials(rawFullName, user?.email);
  const displayRole = resolvedRole;

  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);

  const renderAvatar = () =>
    avatarUrl && !avatarError ? (
      <img
        src={avatarUrl}
        alt={userDisplayName || 'User avatar'}
        onError={() => setAvatarError(true)}
        className="w-9 h-9 rounded-full object-cover border border-[#E5E9EF] dark:border-[#374151] shrink-0"
      />
    ) : (
      <div
        aria-hidden="true"
        className="w-9 h-9 rounded-full bg-[#15548A] dark:bg-[#258DB1] text-white flex items-center justify-center text-xs font-extrabold tracking-wide shrink-0 shadow-2xs"
      >
        {userInitials}
      </div>
    );

  const renderSignOutButton = (className = '') => (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={isSigningOut}
      aria-label={isSigningOut ? t.dashboard.signingOut : t.dashboard.signOutButton}
      title={isSigningOut ? t.dashboard.signingOut : t.dashboard.signOutButton}
      className={`inline-flex items-center justify-center p-2 rounded-lg text-xs font-semibold bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#258DB1]/20 dark:hover:bg-[#258DB1]/30 text-[#15548A] dark:text-[#38BDF8] transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50 shrink-0 ${className}`}
    >
      {isSigningOut ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : (
        <LogOut className="w-4 h-4" />
      )}
    </button>
  );

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] text-[#202B36] dark:text-[#F3F4F6] flex flex-col transition-colors duration-200">
      {/* Top Navbar (fixed on mobile/medium so body scroll-lock never detaches it; sticky on lg+) */}
      <header className="bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-3 sm:px-6 h-16 fixed top-0 inset-x-0 lg:sticky lg:inset-x-auto z-50 shadow-2xs flex items-center justify-between gap-3">
        {/* Left: Mobile Menu Toggle + Brand + Current Business Name */}
        <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen((prev) => !prev)}
            className="lg:hidden p-2 rounded-lg text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334] hover:text-[#202B36] dark:hover:text-[#F3F4F6] transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30"
            aria-label={mobileDrawerOpen ? t.workspace.closeMenu : t.workspace.openMenu}
            aria-expanded={mobileDrawerOpen}
          >
            {mobileDrawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <WorkspaceBrandLogo homePath={homePath} brandName={t.brand.name} />

          {effectiveBusinessName && (
            <>
              <div className="hidden sm:block h-5 w-px bg-[#E5E9EF] dark:bg-[#374151] shrink-0" />
              <div
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] min-w-0 max-w-[220px] md:max-w-xs"
                title={effectiveBusinessName}
              >
                <Building2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span className="text-xs font-bold text-[#202B36] dark:text-[#F3F4F6] truncate">
                  {effectiveBusinessName}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Right: System Status, Language, Theme, User & Sign Out */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <SystemStatusBadge />
          <LanguageSelector />
          <ThemeToggle />
        </div>
      </header>

      {/* Spacer for fixed mobile/medium navbar */}
      <div className="h-16 shrink-0 lg:hidden" aria-hidden="true" />

      {/* Body: Left Sidebar + Main Content */}
      <div className="flex-1 flex relative">
        {/* Mobile Backdrop Overlay */}
        {mobileDrawerOpen && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label={t.workspace.closeMenu}
            className="fixed top-16 right-0 bottom-0 left-0 bg-slate-900/40 backdrop-blur-[1px] z-40 touch-none cursor-default lg:hidden"
          />
        )}

        {/* Mobile Slide-Out Drawer */}
        <aside
          className={`fixed top-16 bottom-0 left-0 z-[45] w-64 bg-white dark:bg-[#1F2937] border-r border-[#E5E9EF] dark:border-[#374151] flex flex-col overscroll-contain transition-transform duration-200 ease-out lg:hidden ${
            mobileDrawerOpen
              ? 'translate-x-0 pointer-events-auto'
              : '-translate-x-full pointer-events-none'
          }`}
          aria-label="Mobile Navigation"
          aria-hidden={!mobileDrawerOpen}
        >
          <div
            ref={drawerScrollRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4"
          >
            {effectiveBusinessName && (
              <div className="sm:hidden flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <Building2 className="w-4 h-4 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span className="text-xs font-bold text-[#202B36] dark:text-[#F3F4F6] truncate">
                  {effectiveBusinessName}
                </span>
              </div>
            )}

            <nav className="space-y-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                      item.isActive
                        ? 'bg-[#15548A] dark:bg-[#258DB1] text-white shadow-xs'
                        : 'text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334] hover:text-[#202B36] dark:hover:text-[#F3F4F6]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Mobile Profile Card */}
          <div className="shrink-0 p-3 border-t border-[#E5E9EF] dark:border-[#374151] space-y-2.5">
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 p-2.5 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
              {renderAvatar()}
              <div className="min-w-0">
                <p
                  className="text-xs font-bold text-[#202B36] dark:text-[#F3F4F6] truncate"
                  title={userDisplayName}
                >
                  {userDisplayName}
                </p>
                {displayRole && (
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] truncate">
                    {displayRole}
                  </p>
                )}
              </div>
              {renderSignOutButton()}
            </div>
            <p className="px-1 text-[11px] text-[#64748B] dark:text-[#AAB5C2]">
              {t.brand.tagline}
            </p>
          </div>
        </aside>

        {/* Desktop Fixed-Height Left Sidebar */}
        <aside
          className={`hidden lg:flex flex-col shrink-0 lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] bg-white dark:bg-[#1F2937] border-r border-[#E5E9EF] dark:border-[#374151] transition-all duration-200 ease-in-out ${
            isCollapsed ? 'w-20' : 'w-60'
          }`}
          aria-label="Sidebar Navigation"
        >
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5 pt-5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  title={isCollapsed ? item.label : undefined}
                  className={`flex items-center gap-3 rounded-xl text-sm font-semibold transition-colors ${
                    isCollapsed ? 'justify-center px-2 py-3' : 'px-3.5 py-2.5'
                  } ${
                    item.isActive
                      ? 'bg-[#15548A] dark:bg-[#258DB1] text-white shadow-xs'
                      : 'text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334] hover:text-[#202B36] dark:hover:text-[#F3F4F6]'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>

          {/* Bottom Controls: Collapse Toggle (blue box) + User Profile Card (orange box) */}
          <div className="shrink-0">
            <div className="p-3 border-t border-[#E5E9EF] dark:border-[#374151]">
              <button
                type="button"
                onClick={toggleCollapse}
                className={`w-full flex items-center gap-2.5 rounded-xl py-2 text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334] hover:text-[#202B36] dark:hover:text-[#F3F4F6] transition-colors ${
                  isCollapsed ? 'justify-center px-2' : 'px-3'
                }`}
                aria-label={isCollapsed ? t.workspace.expandSidebar : t.workspace.collapseSidebar}
                title={isCollapsed ? t.workspace.expandSidebar : t.workspace.collapseSidebar}
              >
                {isCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4 shrink-0" />
                ) : (
                  <>
                    <PanelLeftClose className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t.workspace.collapseSidebar}</span>
                  </>
                )}
              </button>
            </div>

            <div className="p-3 border-t border-[#E5E9EF] dark:border-[#374151]">
              <div
                title={
                  isCollapsed
                    ? `${userDisplayName}${displayRole ? ` (${displayRole})` : ''}`
                    : undefined
                }
                className={`rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] ${
                  isCollapsed
                    ? 'flex flex-col items-center gap-2 p-2'
                    : 'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 p-2.5'
                }`}
              >
                {renderAvatar()}
                {!isCollapsed && (
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold text-[#202B36] dark:text-[#F3F4F6] truncate"
                      title={userDisplayName}
                    >
                      {userDisplayName}
                    </p>
                    {displayRole && (
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] truncate">
                        {displayRole}
                      </p>
                    )}
                  </div>
                )}
                {renderSignOutButton(isCollapsed ? 'w-full' : '')}
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content + Footer */}
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-8 py-8">
            {children}
          </main>

          <WorkspaceFooter copyright={t.footer.copyright} />
        </div>
      </div>
    </div>
  );
};

/**
 * Persistent route shell keeping static header, sidebar, logo, theme/language/status controls
 * mounted in memory across /owner/* and /employee/* navigations.
 */
export const PersistentWorkspaceLayout: React.FC = () => {
  const { user } = useAuth();
  const [identity, setIdentity] = useState<WorkspaceShellIdentity>({});

  useEffect(() => {
    if (!user?.id) {
      setIdentity({});
    }
  }, [user?.id]);

  useEffect(() => {
    return onSessionInvalidated(() => {
      cachedWorkspaceIdentity = null;
      setIdentity({});
    });
  }, []);

  const syncIdentity = useCallback((next: WorkspaceShellIdentity) => {
    setIdentity((prev) => {
      const nextName = next.businessName || prev.businessName;
      const nextRole = next.role || prev.role;
      if (prev.businessName === nextName && prev.role === nextRole) {
        return prev;
      }
      return { businessName: nextName, role: nextRole };
    });
  }, []);

  const contextValue = useMemo<WorkspaceShellContextValue>(
    () => ({
      businessName: identity.businessName,
      role: identity.role,
      syncIdentity,
    }),
    [identity.businessName, identity.role, syncIdentity]
  );

  return (
    <IsInsidePersistentShellContext.Provider value={true}>
      <WorkspaceShellIdentityContext.Provider value={contextValue}>
        <WorkspaceLayoutShell businessName={identity.businessName} role={identity.role}>
          <Outlet />
        </WorkspaceLayoutShell>
      </WorkspaceShellIdentityContext.Provider>
    </IsInsidePersistentShellContext.Provider>
  );
};

/**
 * Page wrapper that automatically delegates to the mounted PersistentWorkspaceLayout
 * when rendered inside a nested route, preventing static chrome from remounting.
 */
export const WorkspaceLayout: React.FC<WorkspaceLayoutProps> = ({
  businessName,
  role,
  children,
}) => {
  const isInsideShell = useContext(IsInsidePersistentShellContext);
  const shellContext = useContext(WorkspaceShellIdentityContext);
  const syncIdentity = shellContext?.syncIdentity;

  useEffect(() => {
    if (!isInsideShell || !syncIdentity) return;
    if (businessName || role) {
      syncIdentity({ businessName, role });
    }
  }, [isInsideShell, syncIdentity, businessName, role]);

  if (isInsideShell) {
    return <>{children}</>;
  }

  return (
    <WorkspaceLayoutShell businessName={businessName} role={role}>
      {children}
    </WorkspaceLayoutShell>
  );
};
