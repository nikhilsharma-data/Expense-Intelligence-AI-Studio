import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Settings,
  Shield,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, currencyLabel } from './api';
import { AuthScreen, PasswordResetView } from './components/AuthViews';
import {
  AdminPortalView,
  BudgetsAndRecurringView,
  ForecastAndAlertsView,
  ImportStatementsView,
  OverviewView,
  SettingsView,
  TransactionsView,
} from './components/WorkspaceViews';
import type {
  CurrencyCode,
  DashboardOverviewData,
  PeriodRange,
  UserProfile,
  WorkspacePage,
} from './types';

interface NavGroup {
  label: string;
  items: Array<{
    page: WorkspacePage;
    emoji: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { page: 'Overview', emoji: '📊', icon: LayoutDashboard },
      { page: 'Transactions', emoji: '💳', icon: ArrowLeftRight },
      { page: 'Budgets & Recurring', emoji: '🎯', icon: PiggyBank },
      { page: 'Forecast & Alerts', emoji: '🔮', icon: TrendingUp },
    ],
  },
  {
    label: 'Data & Account',
    items: [
      { page: 'Import Statements', emoji: '📥', icon: Upload },
      { page: 'Settings', emoji: '⚙️', icon: Settings },
    ],
  },
];

const OVERVIEW_PAGES = new Set<WorkspacePage>([
  'Overview',
  'Transactions',
  'Budgets & Recurring',
  'Forecast & Alerts',
  'Settings',
]);

const PERIOD_OPTIONS: Array<{ value: PeriodRange; label: string }> = [
  { value: 'all', label: 'All time' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
  { value: 'ytd', label: 'YTD' },
];

const PAGE_HEADERS: Record<WorkspacePage, { emoji: string; description: string }> = {
  Overview: {
    emoji: '📊',
    description: 'Cash flow, category breakdown, period summaries, and recent activity.',
  },
  Transactions: {
    emoji: '💳',
    description: 'Search, filter, categorize unrecognized merchants, and export CSVs.',
  },
  'Budgets & Recurring': {
    emoji: '🎯',
    description: 'Track monthly category targets and monitor recurring bills and subscriptions.',
  },
  'Forecast & Alerts': {
    emoji: '🔮',
    description: 'Next-month rolling expense projection with holdout accuracy and anomaly alerts.',
  },
  'Import Statements': {
    emoji: '📥',
    description: 'Upload CSV, Excel (.xls/.xlsx), TSV, or PDF statements directly from your bank portal.',
  },
  Settings: {
    emoji: '⚙️',
    description: 'Display currency, account data controls, and synthetic evaluation benchmarks.',
  },
  'Admin Portal': {
    emoji: '🛡️',
    description: 'Platform-wide account metrics, user directory, role management, and access controls.',
  },
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function App() {
  const [resetToken, setResetToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('reset_token');
    if (token) {
      params.delete('reset_token');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
    return token;
  });

  // Bearer token kept strictly in React memory (not localStorage/sessionStorage)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [authWarning, setAuthWarning] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  const [page, setPage] = useState<WorkspacePage>('Overview');
  const [period, setPeriod] = useState<PeriodRange>('all');
  const [initialTxCategory, setInitialTxCategory] = useState<string>('All');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [overview, setOverview] = useState<DashboardOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [uploadLimits, setUploadLimits] = useState({ maxMb: 10, maxRows: 5000 });

  useEffect(() => {
    apiRequest<{ limits?: { max_upload_size_mb: number; max_upload_rows: number } }>('health')
      .then(({ data }) => {
        if (data.limits) {
          setUploadLimits({
            maxMb: data.limits.max_upload_size_mb,
            maxRows: data.limits.max_upload_rows,
          });
        }
      })
      .catch(() => {
        // Keep defaults
      });
  }, []);

  const clearSession = useCallback(
    (warning: string | null = null, success: string | null = null) => {
      setAccessToken(null);
      setProfile(null);
      setOverview(null);
      setPage('Overview');
      setPeriod('all');
      setActionNotice(null);
      setMobileNavOpen(false);
      setAuthWarning(warning);
      setAuthSuccess(success);
    },
    [],
  );

  const handleUnauthorized = useCallback(() => {
    clearSession('Your session is no longer valid. Please sign in again.');
  }, [clearSession]);

  useEffect(() => {
    if (!accessToken) {
      setProfile(null);
      setProfileLoading(false);
      return;
    }

    let active = true;
    setProfileLoading(true);
    apiRequest<UserProfile>('me', { token: accessToken })
      .then(({ data }) => {
        if (!active) return;
        if ((data.role !== 'user' && data.role !== 'admin') || !data.is_active) {
          clearSession('Your account profile is not active. Please sign in again.');
          return;
        }
        setProfile(data);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          clearSession('Your session is no longer valid. Please sign in again.');
        } else {
          clearSession('Could not verify your account profile. Please sign in again.');
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => {
      active = false;
    };
  }, [accessToken, clearSession]);

  useEffect(() => {
    if (!accessToken || !profile || !OVERVIEW_PAGES.has(page)) return;

    let active = true;
    setOverviewLoading(true);
    setOverviewError(null);

    apiRequest<DashboardOverviewData>('dashboard-overview', {
      token: accessToken,
      params: { range: period },
    })
      .then(({ data }) => {
        if (active) setOverview(data);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          return;
        }
        setOverviewError(
          err instanceof ApiError ? err.message : 'Could not load your financial overview.',
        );
      })
      .finally(() => {
        if (active) setOverviewLoading(false);
      });

    return () => {
      active = false;
    };
  }, [accessToken, profile, page, period, refreshNonce, handleUnauthorized]);

  async function handleLogout() {
    let warning: string | null = null;
    try {
      await apiRequest('logout', { method: 'POST', token: accessToken });
    } catch {
      warning =
        'You were logged out on this device, but server-side session revocation could not be confirmed.';
    }
    clearSession(warning);
  }

  function navigateTo(target: WorkspacePage) {
    if (target === 'Transactions') {
      setInitialTxCategory('All');
    }
    setPage(target);
    setActionNotice(null);
    setMobileNavOpen(false);
  }

  function navigateToUncategorized() {
    setInitialTxCategory('Others');
    setPage('Transactions');
    setActionNotice(null);
    setMobileNavOpen(false);
  }

  function triggerRefresh(notice?: string) {
    if (notice) setActionNotice(notice);
    setRefreshNonce((n) => n + 1);
  }

  if (resetToken) {
    return (
      <PasswordResetView
        token={resetToken}
        onComplete={(notice) => {
          setResetToken(null);
          setAuthSuccess(notice);
        }}
      />
    );
  }

  if (!accessToken) {
    return (
      <AuthScreen
        initialWarning={authWarning}
        initialSuccess={authSuccess}
        onLoginSuccess={({ accessToken: nextToken }) => {
          setAuthWarning(null);
          setAuthSuccess(null);
          setAccessToken(nextToken);
        }}
      />
    );
  }

  if (profileLoading || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f7f5]">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Activity className="h-4 w-4 animate-pulse text-[#0f766e]" />
          <span>Verifying your account profile...</span>
        </div>
      </div>
    );
  }

  const currency: CurrencyCode = profile.currency || overview?.currency || 'INR';

  const navGroups: NavGroup[] = NAV_GROUPS.map((group) => {
    if (group.label === 'Data & Account' && profile.role === 'admin') {
      return {
        ...group,
        items: [...group.items, { page: 'Admin Portal', emoji: '🛡️', icon: Shield }],
      };
    }
    return group;
  });

  const showPeriodControl = page === 'Overview' || page === 'Transactions';
  const pageHeader = PAGE_HEADERS[page];

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#e4e7e4] px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0f766e] font-display text-xs font-bold text-white">
            EI
          </div>
          <span className="font-display text-[15px] font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            Expense Intelligence
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Grouped navigation */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Primary navigation">
        {navGroups.map((group) => (
          <div key={group.label}>
            <div className="mb-1.5 px-3 text-xs font-medium text-slate-400">{group.label}</div>
            <div className="space-y-0.5">
              {group.items.map(({ page: itemPage, emoji }) => {
                const active = page === itemPage;
                return (
                  <button
                    key={itemPage}
                    type="button"
                    onClick={() => navigateTo(itemPage)}
                    className={`flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                      active
                        ? 'bg-[#edf7f5] text-[#0f766e]'
                        : 'text-slate-600 hover:bg-[#f4f6f5] hover:text-slate-900'
                    }`}
                  >
                    <span className="text-base leading-none" aria-hidden="true">
                      {emoji}
                    </span>
                    <span className="truncate">{itemPage}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Account footer */}
      <div className="shrink-0 border-t border-[#e4e7e4] p-4">
        <div className="flex items-center gap-3 px-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#d6e7e4] bg-[#edf7f5] font-display text-xs font-semibold text-[#0f766e]">
            {getInitials(profile.name || 'Account')}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-slate-900">
              {profile.name || 'Account'}
            </div>
            <div className="truncate text-xs text-slate-500">
              {profile.role.charAt(0).toUpperCase() + profile.role.slice(1)} ·{' '}
              {currencyLabel(currency)}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f6f7f5] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[260px] shrink-0 border-r border-[#e4e7e4] bg-white lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-[270px] max-w-[82vw] border-r border-[#e4e7e4] bg-white">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Context Bar */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#e4e7e4] bg-white/90 px-5 backdrop-blur-md lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline whitespace-nowrap">
                Expense Intelligence
              </span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900">{page}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {showPeriodControl && (
              <div
                role="group"
                aria-label="Overview period"
                className="flex items-center gap-0.5 rounded-lg bg-[#f1f4f2] p-1"
              >
                {PERIOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPeriod(opt.value)}
                    className={`h-8 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:px-3 ${
                      period === opt.value
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {page !== 'Import Statements' && (
              <button
                type="button"
                onClick={() => navigateTo('Import Statements')}
                className="hidden h-9 items-center gap-2 rounded-lg bg-[#0f766e] px-4 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#0d5e57] whitespace-nowrap shrink-0 sm:inline-flex"
              >
                <Upload className="h-3.5 w-3.5" />
                Import statement
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 px-5 py-7 lg:px-10">
          <div className="mx-auto max-w-[1320px]">
            {actionNotice && (
              <div
                role="status"
                className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
              >
                <span>✅ {actionNotice}</span>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  aria-label="Dismiss message"
                  className="rounded p-1 text-emerald-700 hover:text-emerald-950"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {page !== 'Overview' && (
              <div className="mb-6">
                <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-slate-900 sm:text-[28px]">
                  <span className="mr-2" aria-hidden="true">
                    {pageHeader.emoji}
                  </span>
                  {page}
                </h1>
                <p className="mt-1 text-sm text-slate-500">{pageHeader.description}</p>
              </div>
            )}

            {page === 'Overview' && (
              <OverviewView
                userName={profile.name}
                overview={overview}
                currency={currency}
                loading={overviewLoading}
                error={overviewError}
                onNavigateImport={() => navigateTo('Import Statements')}
                onNavigateTransactions={() => navigateTo('Transactions')}
                onReviewUncategorized={navigateToUncategorized}
              />
            )}
            {page === 'Transactions' && (
              <TransactionsView
                token={accessToken}
                period={period}
                currency={currency}
                overview={overview}
                initialCategoryFilter={initialTxCategory}
                onDataChanged={(msg) => triggerRefresh(msg)}
                onUnauthorized={handleUnauthorized}
                onNavigateImport={() => navigateTo('Import Statements')}
              />
            )}
            {page === 'Budgets & Recurring' && (
              <BudgetsAndRecurringView
                token={accessToken}
                currency={currency}
                overview={overview}
                loading={overviewLoading}
                error={overviewError}
                onDataChanged={(msg) => triggerRefresh(msg)}
                onUnauthorized={handleUnauthorized}
                onNavigateImport={() => navigateTo('Import Statements')}
              />
            )}
            {page === 'Forecast & Alerts' && (
              <ForecastAndAlertsView
                overview={overview}
                currency={currency}
                loading={overviewLoading}
                error={overviewError}
                onNavigateImport={() => navigateTo('Import Statements')}
              />
            )}
            {page === 'Import Statements' && (
              <ImportStatementsView
                token={accessToken}
                maxMb={uploadLimits.maxMb}
                maxRows={uploadLimits.maxRows}
                onUploadSuccess={(notice) => triggerRefresh(notice)}
                onViewOverview={() => navigateTo('Overview')}
                onReviewUncategorized={navigateToUncategorized}
                onUnauthorized={handleUnauthorized}
              />
            )}
            {page === 'Settings' && (
              <SettingsView
                token={accessToken}
                profile={profile}
                overview={overview}
                onCurrencyChanged={(nextCurrency) => {
                  setProfile((prev) => (prev ? { ...prev, currency: nextCurrency } : prev));
                  triggerRefresh(`Display currency updated to ${currencyLabel(nextCurrency)}.`);
                }}
                onTransactionsDeleted={() => triggerRefresh('All transactions deleted.')}
                onAccountDeleted={() => clearSession(null, 'Account deleted.')}
                onUnauthorized={handleUnauthorized}
              />
            )}
            {page === 'Admin Portal' && profile.role === 'admin' && (
              <AdminPortalView
                token={accessToken}
                currentUserId={profile.id}
                onUnauthorized={handleUnauthorized}
              />
            )}

            <footer className="mt-14 flex flex-wrap items-center justify-between gap-2 border-t border-[#e4e7e4] pt-5 text-xs text-slate-400">
              <span>Expense Intelligence</span>
              <span>
                {currency === 'UNITS'
                  ? 'Amounts shown in imported units · choose a display currency in Settings'
                  : `Display currency set to ${currencyLabel(currency)}`}
              </span>
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}
