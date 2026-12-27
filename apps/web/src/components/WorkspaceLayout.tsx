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
import { createPortal } from 'react-dom';
import {
  LayoutDashboard,
  Warehouse as WarehouseIcon,
  UsersRound,
  Wheat,
  ClipboardCheck,
  History,
  FileBarChart2,
  ArrowLeftRight,
  ScrollText,
  LogOut,
  Loader2,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Building2,
  CircleEllipsis,
  ShieldCheck,
  UserPlus,
  Activity,
  LifeBuoy,
  Sliders,
  CreditCard,
  Lock,
  MessageSquarePlus,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../i18n/LanguageContext';
import { LanguageSelector } from './LanguageSelector';
import { ThemeToggle } from './ThemeToggle';
import { SystemStatusBadge } from './SystemStatusBadge';
import { BrandLogo } from './BrandLogo';
import { LegalComplianceModal } from './LegalComplianceModal';
import { ClientFeedbackModal, SupportConsentModal } from './ClientSupportModals';
import { FloatingSelect, FloatingSelectOption } from './FloatingSelect';
import { WorkspaceLoadingScreen } from './ShimmerSkeletons';
import { MODAL_EXIT_MS, useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { SupportedLanguage } from '../i18n/types';
import {
  getCurrentBusiness,
  getPlatformNotice,
  peekCachedCurrentBusiness,
  PlatformNoticeResponse,
} from '../lib/api';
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
  <Link to={homePath} className="flex items-center shrink-0">
    <BrandLogo
      showWordmark
      wordmark={brandName}
      imgClassName="h-7 sm:h-8 w-auto object-contain"
      wordmarkClassName="text-sm sm:text-base font-black tracking-[-0.025em] text-[#15548A] dark:text-white leading-none select-none whitespace-nowrap"
    />
  </Link>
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
  const { language, setLanguage, t } = useTranslation();
  const location = useLocation();

  const languageOptions: FloatingSelectOption[] = useMemo(
    () => [
      { value: 'en', label: t.language.en },
      { value: 'hi', label: t.language.hi },
      { value: 'mr', label: t.language.mr },
    ],
    [t.language.en, t.language.hi, t.language.mr]
  );

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [platformNotice, setPlatformNotice] = useState<PlatformNoticeResponse | null>(null);
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<string[]>([]);
  const { shouldRender: shouldRenderAccountMenu, isClosing: isAccountMenuClosing } =
    useAnimatedPresence(accountMenuOpen, MODAL_EXIT_MS);
  const { shouldRender: shouldRenderMoreOptions, isClosing: isMoreOptionsClosing } =
    useAnimatedPresence(moreOptionsOpen, MODAL_EXIT_MS);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const accountPopoverRef = useRef<HTMLDivElement | null>(null);

  // Close floating popovers automatically after navigation
  useEffect(() => {
    setMoreOptionsOpen(false);
    setAccountMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const handleViewportChange = (event: MediaQueryListEvent | MediaQueryList) => {
      if (event.matches) {
        setMoreOptionsOpen(false);
        setAccountMenuOpen(false);
      }
    };

    handleViewportChange(mediaQuery);
    mediaQuery.addEventListener('change', handleViewportChange);
    return () => mediaQuery.removeEventListener('change', handleViewportChange);
  }, []);

  useEffect(() => {
    if (!moreOptionsOpen && !accountMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreOptionsOpen(false);
        setAccountMenuOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen, moreOptionsOpen]);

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
  const cachedApiBusinessRes = peekCachedCurrentBusiness();
  const cachedApiBusiness =
    cachedApiBusinessRes?.hasBusiness && cachedApiBusinessRes.business
      ? cachedApiBusinessRes.business
      : null;

  const effectiveBusinessName =
    businessName ||
    cachedForUser?.businessName ||
    cachedApiBusiness?.name ||
    (cachedApiBusinessRes?.platformAdmin
      ? cachedApiBusinessRes.platformAdmin.role === 'SUPER_ADMIN'
        ? 'DhaanyaOS Root Console'
        : 'DhaanyaOS Ops Console'
      : undefined);
  const isEmployeeRoute = location.pathname.startsWith('/employee/');
  const isAdminRoute = location.pathname.startsWith('/admin/');
  const isEmployeeAuthType = user?.user_metadata?.auth_type === 'EMPLOYEE_PHONE';
  const resolvedRole = (
    role ||
    cachedForUser?.role ||
    cachedApiBusinessRes?.platformAdmin?.role ||
    cachedApiBusiness?.role ||
    (isEmployeeRoute || isEmployeeAuthType ? 'EMPLOYEE' : '')
  ).toUpperCase();

  const isPlatformAdmin =
    resolvedRole === 'SUPER_ADMIN' || resolvedRole === 'PLATFORM_ADMIN' || isAdminRoute;
  const isSuperAdmin = resolvedRole === 'SUPER_ADMIN';
  const isEmployee =
    !isPlatformAdmin && (resolvedRole === 'EMPLOYEE' || isEmployeeRoute || isEmployeeAuthType);
  const isOwnerOrAdmin =
    !isPlatformAdmin && (resolvedRole === 'OWNER' || resolvedRole === 'ADMIN');
  const homePath = isPlatformAdmin
    ? ROUTES.ADMIN.DASHBOARD
    : isEmployee
      ? ROUTES.EMPLOYEE.STOCK_MOVEMENT
      : getRoleHomeRoute(resolvedRole);

  useEffect(() => {
    let active = true;
    getPlatformNotice()
      .then((notice) => {
        if (active) setPlatformNotice(notice);
      })
      .catch(() => {
        // Silent fail so UI never degrades if notice fetch fails
      });
    return () => {
      active = false;
    };
  }, [location.pathname]);

  const navItems = useMemo(
    () =>
      isPlatformAdmin
        ? [
            {
              to: ROUTES.ADMIN.DASHBOARD,
              label: 'Dashboard',
              icon: LayoutDashboard,
              isActive: location.pathname === ROUTES.ADMIN.DASHBOARD,
            },
            {
              to: ROUTES.ADMIN.BUSINESSES,
              label: 'Businesses',
              icon: Building2,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.BUSINESSES),
            },
            {
              to: ROUTES.ADMIN.ONBOARDING,
              label: 'Onboarding',
              icon: UserPlus,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.ONBOARDING),
            },
            {
              to: ROUTES.ADMIN.REPORTS_MONITOR,
              label: 'Reports Monitor',
              icon: Activity,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.REPORTS_MONITOR),
            },
            {
              to: ROUTES.ADMIN.SUPPORT,
              label: 'Support & Errors',
              icon: LifeBuoy,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.SUPPORT),
            },
            ...(isSuperAdmin
              ? [
                  {
                    to: ROUTES.ADMIN.TEAM,
                    label: 'Platform Team',
                    icon: ShieldCheck,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.TEAM),
                  },
                  {
                    to: ROUTES.ADMIN.CONFIG,
                    label: 'Config & Flags',
                    icon: Sliders,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.CONFIG),
                  },
                  {
                    to: ROUTES.ADMIN.BILLING,
                    label: 'Billing & GST',
                    icon: CreditCard,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.BILLING),
                  },
                  {
                    to: ROUTES.ADMIN.SECURITY,
                    label: 'Security & Audit',
                    icon: Lock,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.SECURITY),
                  },
                ]
              : []),
          ]
        : isEmployee
        ? [
            {
              to: ROUTES.EMPLOYEE.STOCK_MOVEMENT,
              label: t.workspace.navEmployeeStockMovement,
              icon: ArrowLeftRight,
              isActive: location.pathname.startsWith(ROUTES.EMPLOYEE.STOCK_MOVEMENT),
            },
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
              to: ROUTES.EMPLOYEE.SUBMISSIONS,
              label: t.workspace.navEmployeeSubmissions,
              icon: ScrollText,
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
                icon: UsersRound,
                isActive: location.pathname.startsWith(ROUTES.OWNER.EMPLOYEES),
              },
              {
                to: ROUTES.OWNER.COMMODITIES,
                label: t.workspace.navCommodities,
                icon: Wheat,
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
    [isEmployee, isEmployeeRoute, isOwnerOrAdmin, isPlatformAdmin, isSuperAdmin, location.pathname, t.workspace]
  );

  const mobilePrimaryItems = useMemo(
    () =>
      isPlatformAdmin
        ? [
            {
              to: ROUTES.ADMIN.DASHBOARD,
              label: 'Dashboard',
              icon: LayoutDashboard,
              isActive: location.pathname === ROUTES.ADMIN.DASHBOARD,
            },
            {
              to: ROUTES.ADMIN.BUSINESSES,
              label: 'Businesses',
              icon: Building2,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.BUSINESSES),
            },
            {
              to: ROUTES.ADMIN.REPORTS_MONITOR,
              label: 'Reports',
              icon: Activity,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.REPORTS_MONITOR),
            },
            {
              to: ROUTES.ADMIN.SUPPORT,
              label: 'Support',
              icon: LifeBuoy,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.SUPPORT),
            },
          ]
        : isEmployee
        ? [
            {
              to: ROUTES.EMPLOYEE.STOCK_MOVEMENT,
              label: t.workspace.navEmployeeStockMovement,
              icon: ArrowLeftRight,
              isActive: location.pathname.startsWith(ROUTES.EMPLOYEE.STOCK_MOVEMENT),
            },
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
              to: ROUTES.EMPLOYEE.SUBMISSIONS,
              label: t.workspace.navEmployeeSubmissions,
              icon: ScrollText,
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
                to: ROUTES.OWNER.STOCK_MOVEMENT,
                label: t.workspace.navStockMovement,
                icon: ArrowLeftRight,
                isActive: location.pathname.startsWith(ROUTES.OWNER.STOCK_MOVEMENT),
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
            ]
          : [],
    [isEmployee, isEmployeeRoute, isOwnerOrAdmin, isPlatformAdmin, isSuperAdmin, location.pathname, t.workspace]
  );

  const ownerMoreOptions = useMemo(
    () =>
      isPlatformAdmin
        ? [
            {
              to: ROUTES.ADMIN.ONBOARDING,
              label: 'Onboarding',
              icon: UserPlus,
              isActive: location.pathname.startsWith(ROUTES.ADMIN.ONBOARDING),
            },
            ...(isSuperAdmin
              ? [
                  {
                    to: ROUTES.ADMIN.TEAM,
                    label: 'Team',
                    icon: ShieldCheck,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.TEAM),
                  },
                  {
                    to: ROUTES.ADMIN.CONFIG,
                    label: 'Config',
                    icon: Sliders,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.CONFIG),
                  },
                  {
                    to: ROUTES.ADMIN.BILLING,
                    label: 'Billing & GST',
                    icon: CreditCard,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.BILLING),
                  },
                  {
                    to: ROUTES.ADMIN.SECURITY,
                    label: 'Security',
                    icon: Lock,
                    isActive: location.pathname.startsWith(ROUTES.ADMIN.SECURITY),
                  },
                ]
              : []),
          ]
        : !isEmployee && (isOwnerOrAdmin || !isEmployeeRoute)
        ? [
            {
              to: ROUTES.OWNER.EMPLOYEES,
              label: t.workspace.navEmployees,
              icon: UsersRound,
              isActive: location.pathname.startsWith(ROUTES.OWNER.EMPLOYEES),
            },
            {
              to: ROUTES.OWNER.COMMODITIES,
              label: t.workspace.navCommodities,
              icon: Wheat,
              isActive: location.pathname.startsWith(ROUTES.OWNER.COMMODITIES),
            },
            {
              to: ROUTES.OWNER.WAREHOUSES,
              label: t.workspace.navWarehouses,
              icon: WarehouseIcon,
              isActive: location.pathname.startsWith(ROUTES.OWNER.WAREHOUSES),
            },
            {
              to: ROUTES.OWNER.STOCK_REPORTS,
              label: t.workspace.navStockReports,
              icon: FileBarChart2,
              isActive: location.pathname.startsWith(ROUTES.OWNER.STOCK_REPORTS),
            },
          ]
        : [],
    [isEmployee, isEmployeeRoute, isOwnerOrAdmin, isPlatformAdmin, isSuperAdmin, location.pathname, t.workspace]
  );

  const isMoreOptionActive = ownerMoreOptions.some((item) => item.isActive);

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
        className="w-9 h-9 rounded-full object-cover border border-[#E5E9EF] dark:border-[#2A2F38] shrink-0"
      />
    ) : (
      <div
        aria-hidden="true"
        className="w-9 h-9 rounded-full bg-[#15548A] dark:bg-[#2C313A] text-white flex items-center justify-center text-xs font-extrabold tracking-wide shrink-0 shadow-2xs"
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
      className={`inline-flex items-center justify-center p-2 rounded-lg text-xs font-semibold bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#2A2F38] dark:hover:bg-[#343A46] text-[#15548A] dark:text-[#E5E7EB] transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50 shrink-0 ${className}`}
    >
      {isSigningOut ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : (
        <LogOut className="w-4 h-4" />
      )}
    </button>
  );

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#0F1115] text-[#202B36] dark:text-[#ECEEF2] flex flex-col transition-colors duration-200">
      {/* Top Navbar (fixed on mobile/medium; sticky on lg+) */}
      <header className="bg-white dark:bg-[#181B20] border-b border-[#E5E9EF] dark:border-[#2A2F38] px-3.5 sm:px-6 md:px-8 h-16 fixed top-0 inset-x-0 lg:sticky lg:inset-x-auto z-50 shadow-2xs flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Brand + Current Business Name */}
        <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
          <WorkspaceBrandLogo homePath={homePath} brandName={t.brand.name} />

          {effectiveBusinessName && (
            <>
              <div className="hidden lg:block h-5 w-px bg-[#E5E9EF] dark:bg-[#2A2F38] shrink-0" />
              <div
                className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] min-w-0 max-w-[220px] md:max-w-xs"
                title={effectiveBusinessName}
              >
                <Building2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#E5E7EB] shrink-0" />
                <span className="text-xs font-bold text-[#202B36] dark:text-[#ECEEF2] truncate">
                  {effectiveBusinessName}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Right: System Status, Desktop Language/Theme, and Mobile/Medium Account Menu */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <SystemStatusBadge />
          <div className="hidden lg:flex items-center gap-3">
            <LanguageSelector />
            <ThemeToggle />
          </div>

          <div ref={accountMenuRef} className="relative lg:hidden">
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen((prev) => !prev);
                setMoreOptionsOpen(false);
              }}
              aria-label={t.workspace.accountMenu}
              aria-expanded={accountMenuOpen}
              className="inline-flex items-center justify-center rounded-full ring-2 ring-transparent transition-all hover:ring-[#15548A]/35 focus:outline-hidden focus:ring-[#15548A]/45 dark:hover:ring-[#525B6B]/60"
            >
              {renderAvatar()}
            </button>

            {shouldRenderAccountMenu &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  onClick={() => {
                    if (!isAccountMenuClosing) {
                      setAccountMenuOpen(false);
                    }
                  }}
                  className={`fixed inset-0 z-[55] bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] touch-none overscroll-contain lg:hidden ${
                    isAccountMenuClosing ? 'dhaanya-backdrop-out' : 'dhaanya-backdrop-in'
                  }`}
                >
                  <div
                    ref={accountPopoverRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label={t.workspace.accountMenu}
                    onClick={(event) => event.stopPropagation()}
                    className={`fixed top-[4.25rem] right-3.5 sm:right-6 md:right-8 z-[60] w-[min(calc(100vw-1.5rem),18.5rem)] sm:w-80 rounded-2xl border border-[#CBD5E1] bg-white p-3.5 sm:p-4 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/20 space-y-3 dhaanya-origin-top-right ${
                      isAccountMenuClosing
                        ? 'dhaanya-popover-down-out pointer-events-none'
                        : 'dhaanya-popover-down-in'
                    }`}
                  >
                {effectiveBusinessName && (
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#2A2F38] dark:bg-[#13161B]">
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-[#15548A] dark:text-[#F4C452]" />
                    <span
                      className="truncate text-xs font-bold text-[#202B36] dark:text-[#ECEEF2]"
                      title={effectiveBusinessName}
                    >
                      {effectiveBusinessName}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  {renderAvatar()}
                  <div className="min-w-0">
                    <p
                      className="truncate text-xs font-bold text-[#202B36] dark:text-[#ECEEF2]"
                      title={userDisplayName}
                    >
                      {userDisplayName}
                    </p>
                    {displayRole && (
                      <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                        {displayRole}
                      </p>
                    )}
                  </div>
                  {renderSignOutButton()}
                </div>

                <div className="border-t border-[#E5E9EF] pt-3 dark:border-[#2A2F38] space-y-2">
                  <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                    {t.workspace.settingsLabel}
                  </p>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#2A2F38] dark:bg-[#13161B]">
                    <span className="text-xs font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                      {t.workspace.themeLabel}
                    </span>
                    <ThemeToggle />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#2A2F38] dark:bg-[#13161B]">
                    <span className="text-xs font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                      {t.workspace.languageLabel}
                    </span>
                    <FloatingSelect
                      ariaLabel={t.language.selectorLabel}
                      value={language}
                      onChange={(nextLang) => setLanguage(nextLang as SupportedLanguage)}
                      options={languageOptions}
                      className="w-28 shrink-0"
                      triggerClassName="h-8 rounded-lg px-2.5 text-xs font-semibold"
                    />
                  </div>

                  {isOwnerOrAdmin && platformNotice?.globalFlags?.supportConsentToggle !== false && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setConsentModalOpen(true);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 text-left text-xs font-semibold text-[#15548A] transition-colors hover:bg-white dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229] dark:hover:text-[#F4C452]"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <LifeBuoy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Support Access (2h)</span>
                      </span>
                    </button>
                  )}

                  {!isPlatformAdmin && platformNotice?.globalFlags?.clientFeedback !== false && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setFeedbackModalOpen(true);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 text-left text-xs font-semibold text-[#15548A] transition-colors hover:bg-white dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229] dark:hover:text-[#F4C452]"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Send Feedback</span>
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setLegalModalOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 text-left text-xs font-semibold text-[#15548A] transition-colors hover:bg-white dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229] dark:hover:text-[#F4C452]"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{t.footer.legalLink}</span>
                    </span>
                  </button>
                </div>
                  </div>
                </div>,
                document.body
              )}
          </div>
        </div>
      </header>

      {/* Spacer for fixed mobile/medium navbar */}
      <div className="h-16 shrink-0 lg:hidden" aria-hidden="true" />

      {/* Body: Desktop Left Sidebar + Main Content */}
      <div className="flex-1 flex relative">

        {/* Desktop Fixed-Height Left Sidebar */}
        <aside
          className={`hidden lg:flex flex-col shrink-0 lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] bg-white dark:bg-[#181B20] border-r border-[#E5E9EF] dark:border-[#2A2F38] transition-all duration-200 ease-in-out ${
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
                      ? 'bg-[#15548A] dark:bg-[#2C313A] text-white shadow-xs'
                      : 'text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] hover:text-[#202B36] dark:hover:text-[#ECEEF2]'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>

          {/* Bottom Controls: Collapse Toggle (blue box) + Legal Link + User Profile Card (orange box) */}
          <div className="shrink-0">
            <div className="p-3 border-t border-[#E5E9EF] dark:border-[#2A2F38] space-y-1">
              <button
                type="button"
                onClick={toggleCollapse}
                className={`w-full flex items-center gap-2.5 rounded-xl py-2 text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] hover:text-[#202B36] dark:hover:text-[#ECEEF2] transition-colors ${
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

              {isOwnerOrAdmin && platformNotice?.globalFlags?.supportConsentToggle !== false && (
                <button
                  type="button"
                  onClick={() => setConsentModalOpen(true)}
                  aria-label="Support Access (2h)"
                  title="Support Access (2h)"
                  className={`w-full flex items-center gap-2.5 rounded-xl py-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] hover:text-[#15548A] dark:hover:text-[#F4C452] transition-colors ${
                    isCollapsed ? 'justify-center px-2' : 'px-3'
                  }`}
                >
                  <LifeBuoy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {!isCollapsed && <span className="truncate">Support Access (2h)</span>}
                </button>
              )}

              {!isPlatformAdmin && platformNotice?.globalFlags?.clientFeedback !== false && (
                <button
                  type="button"
                  onClick={() => setFeedbackModalOpen(true)}
                  aria-label="Send Feedback"
                  title="Send Feedback"
                  className={`w-full flex items-center gap-2.5 rounded-xl py-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] hover:text-[#15548A] dark:hover:text-[#F4C452] transition-colors ${
                    isCollapsed ? 'justify-center px-2' : 'px-3'
                  }`}
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {!isCollapsed && <span className="truncate">Send Feedback</span>}
                </button>
              )}

              <button
                type="button"
                onClick={() => setLegalModalOpen(true)}
                aria-label={t.footer.legalLink}
                title={t.footer.legalLink}
                className={`w-full flex items-center gap-2.5 rounded-xl py-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] hover:text-[#15548A] dark:hover:text-[#F4C452] transition-colors ${
                  isCollapsed ? 'justify-center px-2' : 'px-3'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span className="truncate">{t.footer.legalLink}</span>}
              </button>
            </div>

            <div className="p-3 border-t border-[#E5E9EF] dark:border-[#2A2F38]">
              <div
                title={
                  isCollapsed
                    ? `${userDisplayName}${displayRole ? ` (${displayRole})` : ''}`
                    : undefined
                }
                className={`rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] ${
                  isCollapsed
                    ? 'flex flex-col items-center gap-2 p-2'
                    : 'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 p-2.5'
                }`}
              >
                {renderAvatar()}
                {!isCollapsed && (
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold text-[#202B36] dark:text-[#ECEEF2] truncate"
                      title={userDisplayName}
                    >
                      {userDisplayName}
                    </p>
                    {displayRole && (
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF] truncate">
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

        {/* Main Content */}
        <div className="flex-1 min-w-0 flex flex-col">
          <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 pt-5 pb-24 sm:px-6 sm:pt-6 sm:pb-24 md:px-8 md:pt-8 md:pb-28 lg:py-8">
            {!isPlatformAdmin && platformNotice && (
              <div className="space-y-2.5 mb-5">
                {platformNotice.maintenanceMode?.enabled && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">Scheduled Platform Maintenance</p>
                      <p className="mt-0.5">{platformNotice.maintenanceMode.message || 'Maintenance window active.'}</p>
                    </div>
                  </div>
                )}

                {platformNotice.securityNotices.map((notice) => (
                  <div
                    key={notice.id}
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-800/70 dark:bg-red-950/35 dark:text-red-200"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        Security Advisory ({notice.severity}): {notice.title}
                      </p>
                      <p className="mt-0.5">{notice.summary}</p>
                    </div>
                  </div>
                ))}

                {platformNotice.announcements
                  .filter((a) => !dismissedNoticeIds.includes(a.id))
                  .map((ann) => {
                    const title = ann.title_i18n?.[language] || ann.title_i18n?.en || '';
                    const body = ann.body_i18n?.[language] || ann.body_i18n?.en || '';
                    return (
                      <div
                        key={ann.id}
                        className="flex items-start justify-between gap-3 rounded-2xl border border-[#15548A]/20 bg-[#EBF3FA]/80 px-4 py-2.5 text-xs text-[#15548A] dark:border-[#383F4B] dark:bg-[#181B20] dark:text-[#E5E7EB]"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Info className="h-4 w-4 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            {title && <p className="font-bold">{title}</p>}
                            {body && <p className="mt-0.5 opacity-90">{body}</p>}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDismissedNoticeIds((prev) => [...prev, ann.id])}
                          aria-label="Dismiss announcement"
                          className="rounded-lg p-1 hover:bg-white/60 dark:hover:bg-[#2A2F38]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
              </div>
            )}

            <div key={location.pathname} className="dhaanya-page-enter">
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Mobile & Medium Floating Bottom Glass-Strip Pill Dock (< lg) */}
      {mobilePrimaryItems.length > 0 && (
        <>
          {/* Backdrop when Owner "More options" floating popup is open */}
          {shouldRenderMoreOptions && ownerMoreOptions.length > 0 && (
            <div
              aria-hidden="true"
              onClick={() => {
                if (!isMoreOptionsClosing) {
                  setMoreOptionsOpen(false);
                }
              }}
              className={`fixed inset-0 z-40 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] touch-none overscroll-contain lg:hidden ${
                isMoreOptionsClosing ? 'dhaanya-backdrop-out' : 'dhaanya-backdrop-in'
              }`}
            />
          )}

          {/* Owner "More options" 2x2 Floating Glass Popup above bottom bar */}
          {shouldRenderMoreOptions && ownerMoreOptions.length > 0 && (
            <div
              role="dialog"
              aria-label={t.workspace.navMoreOptions}
              className={`fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] sm:bottom-[5rem] md:bottom-[5.25rem] inset-x-3 mx-auto sm:inset-x-auto sm:mx-0 sm:right-6 md:right-8 z-[46] w-[min(calc(100vw-1.5rem),22rem)] sm:w-[23rem] md:w-[24rem] rounded-3xl border border-[#E2E8F0]/90 bg-white/94 p-3.5 sm:p-4 md:p-5 shadow-[0_22px_54px_-10px_rgba(21,84,138,0.28),0_8px_22px_-6px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-md dark:border-[#323843]/90 dark:bg-[#181B20]/96 dark:shadow-[0_26px_58px_-10px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.06)] lg:hidden dhaanya-origin-sheet ${
                isMoreOptionsClosing ? 'dhaanya-sheet-up-out pointer-events-none' : 'dhaanya-sheet-up-in'
              }`}
            >
              <div className="mb-3 flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <span className="h-1 w-6 rounded-full bg-[#F4B51B]" aria-hidden="true" />
                  <span className="text-xs sm:text-sm font-extrabold tracking-tight text-[#202B36] dark:text-[#ECEEF2]">
                    {t.workspace.navMoreOptions}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMoreOptionsOpen(false)}
                  aria-label={t.workspace.closeDialog}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E5E9EF] bg-[#F7F8F7]/90 text-[#64748B] transition-all duration-200 hover:text-[#202B36] active:scale-95 dark:border-[#2A2F38] dark:bg-[#13161B]/90 dark:text-[#9CA3AF] dark:hover:text-[#ECEEF2]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <nav className="grid grid-cols-2 gap-2.5 sm:gap-3" aria-label={t.workspace.navMoreOptions}>
                {ownerMoreOptions.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMoreOptionsOpen(false)}
                      className={`flex min-h-[64px] sm:min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 sm:px-4 sm:py-3.5 text-center transition-all duration-200 ease-out active:scale-95 hover:-translate-y-0.5 ${
                        item.isActive
                          ? 'border-[#15548A]/25 bg-[#15548A]/[0.09] text-[#15548A] shadow-2xs dark:border-[#F4C452]/30 dark:bg-[#F4B51B]/[0.12] dark:text-[#F4C452]'
                          : 'border-[#E5E9EF]/80 bg-[#F7F8F7]/75 text-[#475569] hover:border-[#15548A]/30 hover:bg-white hover:text-[#15548A] dark:border-[#2A2F38]/80 dark:bg-[#13161B]/75 dark:text-[#D1D5DB] dark:hover:border-[#4B5563] dark:hover:bg-[#1E2229] dark:hover:text-[#ECEEF2]'
                      }`}
                    >
                      <Icon
                        className={`h-5 w-5 shrink-0 transition-transform duration-200 ${
                          item.isActive ? 'scale-110' : ''
                        }`}
                        strokeWidth={item.isActive ? 2.3 : 1.85}
                        fill={item.isActive ? 'currentColor' : 'none'}
                        fillOpacity={item.isActive ? 0.14 : 0}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-bold leading-tight">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
          )}

          {/* Full-Width Bottom Glass Navigation Bar (< lg) */}
          <nav
            aria-label="Bottom Navigation"
            className="fixed inset-x-0 bottom-0 z-[45] border-t border-[#E2E8F0]/90 bg-white/92 pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_32px_-8px_rgba(21,84,138,0.16),0_-2px_10px_-4px_rgba(15,23,42,0.06)] backdrop-blur-md dark:border-[#2A2F38]/95 dark:bg-[#181B20]/94 dark:shadow-[0_-14px_38px_-8px_rgba(0,0,0,0.72)] lg:hidden"
          >
            <div className="mx-auto flex w-full max-w-3xl items-stretch justify-around gap-1 px-2 py-1.5 sm:gap-2 sm:px-6 sm:py-2 md:px-8">
              {mobilePrimaryItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMoreOptionsOpen(false)}
                    aria-current={item.isActive ? 'page' : undefined}
                    className={`group flex min-h-[48px] flex-1 max-w-[120px] flex-col items-center justify-center gap-1 px-1.5 py-1.5 text-center transition-all duration-200 ease-out active:scale-95 hover:-translate-y-0.5 sm:min-h-[52px] sm:max-w-[148px] sm:px-3 sm:py-1.5 ${
                      item.isActive
                        ? 'text-[#15548A] dark:text-[#F4C452]'
                        : 'text-[#64748B] hover:text-[#15548A] dark:text-[#9CA3AF] dark:hover:text-[#ECEEF2]'
                    }`}
                  >
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 transition-transform duration-200 sm:h-5 sm:w-5 ${
                        item.isActive ? 'scale-110' : 'group-hover:scale-105'
                      }`}
                      strokeWidth={item.isActive ? 2.3 : 1.85}
                      fill={item.isActive ? 'currentColor' : 'none'}
                      fillOpacity={item.isActive ? 0.14 : 0}
                      aria-hidden="true"
                    />
                    <span
                      className={`line-clamp-2 w-full text-[10px] leading-[1.15] sm:line-clamp-1 sm:text-[11px] md:text-xs ${
                        item.isActive ? 'font-bold' : 'font-semibold'
                      }`}
                    >
                      {item.label}
                    </span>
                  </Link>
                );
              })}

              {ownerMoreOptions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOptionsOpen((prev) => !prev);
                    setAccountMenuOpen(false);
                  }}
                  aria-expanded={moreOptionsOpen}
                  aria-haspopup="dialog"
                  className={`group flex min-h-[48px] flex-1 max-w-[120px] flex-col items-center justify-center gap-1 px-1.5 py-1.5 text-center transition-all duration-200 ease-out active:scale-95 hover:-translate-y-0.5 sm:min-h-[52px] sm:max-w-[148px] sm:px-3 sm:py-1.5 ${
                    moreOptionsOpen || isMoreOptionActive
                      ? 'text-[#15548A] dark:text-[#F4C452]'
                      : 'text-[#64748B] hover:text-[#15548A] dark:text-[#9CA3AF] dark:hover:text-[#ECEEF2]'
                  }`}
                >
                  <CircleEllipsis
                    className={`h-[18px] w-[18px] shrink-0 transition-transform duration-200 sm:h-5 sm:w-5 ${
                      moreOptionsOpen || isMoreOptionActive ? 'scale-110' : 'group-hover:scale-105'
                    }`}
                    strokeWidth={moreOptionsOpen || isMoreOptionActive ? 2.3 : 1.85}
                    fill={moreOptionsOpen || isMoreOptionActive ? 'currentColor' : 'none'}
                    fillOpacity={moreOptionsOpen || isMoreOptionActive ? 0.14 : 0}
                    aria-hidden="true"
                  />
                  <span
                    className={`line-clamp-2 w-full text-[10px] leading-[1.15] sm:line-clamp-1 sm:text-[11px] md:text-xs ${
                      moreOptionsOpen || isMoreOptionActive ? 'font-bold' : 'font-semibold'
                    }`}
                  >
                    {t.workspace.navMoreOptions}
                  </span>
                </button>
              )}
            </div>
          </nav>
        </>
      )}

      <LegalComplianceModal
        isOpen={legalModalOpen}
        grievanceOfficerName={platformNotice?.grievanceOfficer?.name}
        grievanceOfficerEmail={platformNotice?.grievanceOfficer?.email}
        onClose={() => setLegalModalOpen(false)}
      />

      {isOwnerOrAdmin && (
        <SupportConsentModal
          isOpen={consentModalOpen}
          onClose={() => setConsentModalOpen(false)}
        />
      )}

      {!isPlatformAdmin && (
        <ClientFeedbackModal
          isOpen={feedbackModalOpen}
          onClose={() => setFeedbackModalOpen(false)}
        />
      )}
    </div>
  );
};

/**
 * Persistent route shell keeping static header, sidebar, logo, theme/language/status controls
 * mounted in memory across /owner/* and /employee/* navigations.
 */
export const PersistentWorkspaceLayout: React.FC = () => {
  const { user } = useAuth();
  const { t } = useTranslation();

  const initialApiBusiness = (() => {
    const res = peekCachedCurrentBusiness();
    if (res?.platformAdmin?.role) {
      return {
        name:
          res.platformAdmin.role === 'SUPER_ADMIN'
            ? 'DhaanyaOS Root Console'
            : 'DhaanyaOS Ops Console',
        role: res.platformAdmin.role,
      };
    }
    return res?.hasBusiness && res.business ? res.business : null;
  })();

  const [identity, setIdentity] = useState<WorkspaceShellIdentity>(() =>
    initialApiBusiness
      ? { businessName: initialApiBusiness.name, role: initialApiBusiness.role }
      : {}
  );
  const [isBootstrappingShell, setIsBootstrappingShell] = useState<boolean>(() => {
    if (!user?.id) return false;
    if (initialApiBusiness) return false;
    if (
      cachedWorkspaceIdentity?.userId === user.id &&
      cachedWorkspaceIdentity.role &&
      cachedWorkspaceIdentity.businessName
    ) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    if (!user?.id) {
      setIdentity({});
      setIsBootstrappingShell(false);
      return;
    }

    const latestCached = peekCachedCurrentBusiness();
    if (latestCached?.platformAdmin?.role) {
      setIdentity({
        businessName:
          latestCached.platformAdmin.role === 'SUPER_ADMIN'
            ? 'DhaanyaOS Root Console'
            : 'DhaanyaOS Ops Console',
        role: latestCached.platformAdmin.role,
      });
      setIsBootstrappingShell(false);
      return;
    }
    if (latestCached?.hasBusiness && latestCached.business) {
      setIdentity({
        businessName: latestCached.business.name,
        role: latestCached.business.role,
      });
      setIsBootstrappingShell(false);
      return;
    }

    if (
      cachedWorkspaceIdentity?.userId === user.id &&
      cachedWorkspaceIdentity.role &&
      cachedWorkspaceIdentity.businessName
    ) {
      setIdentity({
        businessName: cachedWorkspaceIdentity.businessName,
        role: cachedWorkspaceIdentity.role,
      });
      setIsBootstrappingShell(false);
      return;
    }

    let active = true;
    setIsBootstrappingShell(true);
    getCurrentBusiness()
      .then((res) => {
        if (!active) return;
        if (res?.platformAdmin?.role) {
          setIdentity({
            businessName:
              res.platformAdmin.role === 'SUPER_ADMIN'
                ? 'DhaanyaOS Root Console'
                : 'DhaanyaOS Ops Console',
            role: res.platformAdmin.role,
          });
          return;
        }
        if (res?.hasBusiness && res.business) {
          setIdentity({
            businessName: res.business.name,
            role: res.business.role,
          });
        }
      })
      .catch(() => {
        // Let the child route surface its own retry/error state if workspace fetch fails.
      })
      .finally(() => {
        if (active) setIsBootstrappingShell(false);
      });

    return () => {
      active = false;
    };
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

  if (isBootstrappingShell) {
    return <WorkspaceLoadingScreen label={t.workspace.loadingWorkspace} />;
  }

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
