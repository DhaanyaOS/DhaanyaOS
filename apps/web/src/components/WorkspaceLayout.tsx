import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Warehouse as WarehouseIcon,
  Users,
  Package,
  ClipboardCheck,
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

interface WorkspaceLayoutProps {
  businessName?: string;
  children: React.ReactNode;
}

const SIDEBAR_STORAGE_KEY = 'dhaanyaos_sidebar_collapsed';

export const WorkspaceLayout: React.FC<WorkspaceLayoutProps> = ({
  businessName,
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

  // Close mobile drawer automatically after navigation
  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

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
    await signOut();
    setIsSigningOut(false);
  };

  const navItems = [
    {
      to: '/dashboard',
      label: t.workspace.navOverview,
      icon: LayoutDashboard,
      isActive: location.pathname === '/dashboard',
    },
    {
      to: '/warehouses',
      label: t.workspace.navWarehouses,
      icon: WarehouseIcon,
      isActive: location.pathname.startsWith('/warehouses'),
    },
    {
      to: '/employees',
      label: t.workspace.navEmployees,
      icon: Users,
      isActive: location.pathname.startsWith('/employees'),
    },
    {
      to: '/commodities',
      label: t.workspace.navCommodities,
      icon: Package,
      isActive: location.pathname.startsWith('/commodities'),
    },
    {
      to: '/stock-approvals',
      label: t.workspace.navStockApprovals,
      icon: ClipboardCheck,
      isActive: location.pathname.startsWith('/stock-approvals'),
    },
  ];

  const userDisplayName = user?.user_metadata?.full_name || user?.email || '';

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] text-[#202B36] dark:text-[#F3F4F6] flex flex-col transition-colors duration-200">
      {/* Top Navbar */}
      <header className="bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-3 sm:px-6 h-16 sticky top-0 z-40 shadow-2xs flex items-center justify-between gap-3">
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

          <Link to="/dashboard" className="flex items-center gap-2.5 shrink-0">
            <div className="p-1 bg-[#F7F8F7] rounded-lg border border-[#E5E9EF] dark:border-slate-700">
              <img
                src="/brand/dhaanyaos-logo.png"
                alt="DhaanyaOS Logo"
                className="h-8 w-auto object-contain"
              />
            </div>
            <span className="hidden sm:inline text-sm font-extrabold tracking-tight text-[#15548A] dark:text-[#38BDF8]">
              {t.brand.name}
            </span>
          </Link>

          {businessName && (
            <>
              <div className="hidden sm:block h-5 w-px bg-[#E5E9EF] dark:bg-[#374151] shrink-0" />
              <div
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] min-w-0 max-w-[220px] md:max-w-xs"
                title={businessName}
              >
                <Building2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span className="text-xs font-bold text-[#202B36] dark:text-[#F3F4F6] truncate">
                  {businessName}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Right: Language, Theme, User & Sign Out */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <LanguageSelector />
          <ThemeToggle />

          {userDisplayName && (
            <span
              className="hidden xl:inline-block text-xs font-medium text-[#64748B] dark:text-[#AAB5C2] max-w-[160px] truncate px-2"
              title={userDisplayName}
            >
              {userDisplayName}
            </span>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#258DB1]/20 dark:hover:bg-[#258DB1]/30 text-[#15548A] dark:text-[#38BDF8] transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50"
            title={t.dashboard.signOutButton}
          >
            {isSigningOut ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span className="hidden sm:inline">{t.dashboard.signingOut}</span>
              </>
            ) : (
              <>
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.dashboard.signOutButton}</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Body: Left Sidebar + Main Content */}
      <div className="flex-1 flex relative">
        {/* Mobile Backdrop Overlay */}
        {mobileDrawerOpen && (
          <div
            className="fixed inset-0 top-16 bg-slate-900/40 backdrop-blur-[1px] z-30 lg:hidden"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Mobile Slide-Out Drawer */}
        <aside
          className={`fixed top-16 bottom-0 left-0 z-35 w-64 bg-white dark:bg-[#1F2937] border-r border-[#E5E9EF] dark:border-[#374151] flex flex-col justify-between p-4 transition-transform duration-200 ease-out lg:hidden ${
            mobileDrawerOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
          aria-label="Mobile Navigation"
        >
          <div className="space-y-4">
            {businessName && (
              <div className="sm:hidden flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <Building2 className="w-4 h-4 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span className="text-xs font-bold text-[#202B36] dark:text-[#F3F4F6] truncate">
                  {businessName}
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

          <div className="pt-4 border-t border-[#E5E9EF] dark:border-[#374151] text-[11px] text-[#64748B] dark:text-[#AAB5C2]">
            {t.brand.tagline}
          </div>
        </aside>

        {/* Desktop Collapsible Left Sidebar */}
        <aside
          className={`hidden lg:flex flex-col justify-between shrink-0 bg-white dark:bg-[#1F2937] border-r border-[#E5E9EF] dark:border-[#374151] transition-all duration-200 ease-in-out ${
            isCollapsed ? 'w-20' : 'w-60'
          }`}
          aria-label="Sidebar Navigation"
        >
          <div className="p-3 space-y-1.5 pt-5">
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

          {/* Collapse / Expand Toggle */}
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
        </aside>

        {/* Main Content + Footer */}
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-8 py-8">
            {children}
          </main>

          <footer className="border-t border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] py-4 px-4 text-center text-xs text-[#64748B] dark:text-[#AAB5C2] transition-colors duration-200">
            <p>{t.footer.copyright}</p>
          </footer>
        </div>
      </div>
    </div>
  );
};
