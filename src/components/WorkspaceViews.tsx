import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Info,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ApiError,
  apiRequest,
  categoryEmoji,
  CURRENCY_OPTIONS,
  currencyLabel,
  formatAmount,
  formatSignedAmount,
  rowsToCsv,
  triggerCsvDownload,
} from '../api';
import budgetsVisualImg from '../assets/images/budgets_savings_visual_1797320891408.jpg';
import importVisualImg from '../assets/images/import_statements_visual_1797320891286.jpg';
import overviewBannerImg from '../assets/images/overview_welcome_banner_1797320891064.jpg';
import type {
  AdminOverviewData,
  AdminUsersData,
  CurrencyCode,
  DashboardOverviewData,
  MulticlassMethodMetrics,
  PeriodRange,
  ResearchEvaluationData,
  TransactionRow,
  UploadResult,
  UserProfile,
} from '../types';
import { CashflowChart, CategoryCharts, ForecastChart } from './Charts';

const DEFAULT_CATEGORIES = [
  'Income',
  'Rent',
  'Food',
  'Groceries',
  'Transport',
  'Fuel',
  'Utilities',
  'Healthcare',
  'Insurance',
  'Investments',
  'Subscriptions',
  'Shopping',
  'EMI & Loans',
  'Credit Card Payment',
  'Cash Withdrawal',
  'Vehicle',
  'Transfers',
  'Bank Charges',
  'Others',
];

const METHOD_LABELS: Record<string, string> = {
  rule_based: 'Deterministic rules',
  tfidf_logreg: 'TF-IDF + Logistic Regression',
  hybrid: 'Hybrid (Rules + ML fallback)',
};

const TEMPLATE_CSV = `date,description,amount
2025-01-01,Monthly Salary Deposit,4500.00
2025-01-03,City Rent Payment,-1450.00
2025-01-05,Freshmart Grocery Store,-118.40
2025-01-08,Uber Airport Ride,-34.75
2025-01-12,Spotify Subscription,-10.99
2025-01-18,Downtown Coffee Bistro,-18.50
`;

function formatMetric(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  return value.toFixed(digits);
}

function todayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function firstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'there';
  return trimmed.split(/\s+/)[0];
}

function EmptyStatementState({
  title,
  body,
  onNavigateImport,
}: {
  title: string;
  body: string;
  onNavigateImport: () => void;
}) {
  return (
    <section className="rounded-xl border border-[#e4e7e4] bg-white p-10 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#d6e7e4] bg-[#edf7f5] text-[#0f766e]">
        <FileSpreadsheet className="h-5 w-5" />
      </div>
      <h2 className="mt-4 font-display text-lg font-semibold tracking-tight text-slate-900">
        {title}
      </h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">{body}</p>
      <button
        type="button"
        onClick={onNavigateImport}
        className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-[#0f766e] px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#0d5e57]"
      >
        <Upload className="h-4 w-4" />
        Import statement
      </button>
    </section>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-32 animate-pulse rounded-xl border border-[#e4e7e4] bg-white" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl border border-[#e4e7e4] bg-white" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-xl border border-[#e4e7e4] bg-white" />
    </div>
  );
}

function KpiCard({
  label,
  emoji,
  value,
  subtext,
  tone = 'neutral',
}: {
  label: string;
  emoji?: string;
  value: string;
  subtext?: string;
  tone?: 'neutral' | 'positive' | 'negative';
}) {
  const valueTone =
    tone === 'positive'
      ? 'text-emerald-700'
      : tone === 'negative'
        ? 'text-rose-600'
        : 'text-slate-900';

  return (
    <div className="rounded-xl border border-[#e4e7e4] bg-white p-5">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
        <span>{label}</span>
        {emoji && (
          <span className="text-base leading-none" aria-hidden="true">
            {emoji}
          </span>
        )}
      </div>
      <div className={`font-numeric mt-2 text-2xl font-semibold tracking-tight ${valueTone}`}>
        {value}
      </div>
      {subtext && <div className="mt-1.5 text-xs text-slate-400">{subtext}</div>}
    </div>
  );
}

// ============================================================================
// OVERVIEW VIEW (Editorial Welcome Banner + KPIs + Summaries + Charts + Recent)
// ============================================================================

export function OverviewView({
  userName,
  overview,
  currency,
  loading,
  error,
  onNavigateImport,
  onNavigateTransactions,
}: {
  userName: string;
  overview: DashboardOverviewData | null;
  currency: CurrencyCode;
  loading: boolean;
  error: string | null;
  onNavigateImport: () => void;
  onNavigateTransactions: () => void;
}) {
  if (loading && !overview) return <LoadingSkeleton />;
  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
        {error}
      </div>
    );
  }
  if (!overview) return null;

  const hasData = overview.transactions_total > 0;
  if (!hasData) {
    return (
      <EmptyStatementState
        title="No transactions imported yet 📥"
        body="Upload a CSV or text-based PDF bank statement—or log a manual transaction—to view cash flow, category breakdowns, budgets, and rolling forecasts."
        onNavigateImport={onNavigateImport}
      />
    );
  }

  const { summary, spending_split: split, insights, transactions } = overview;
  const netSigned = formatSignedAmount(summary.total, currency);
  const weekdayTotal = split?.weekday_expense ?? 0;
  const weekendTotal = split?.weekend_expense ?? 0;
  const splitCombined = weekdayTotal + weekendTotal;
  const weekendPct = splitCombined > 0 ? (weekendTotal / splitCombined) * 100 : 0;
  const weekdayPct = splitCombined > 0 ? 100 - weekendPct : 0;
  const recentRows = transactions.slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Editorial visual welcome banner */}
      <section className="relative overflow-hidden rounded-2xl border border-[#e4e7e4] bg-gradient-to-r from-[#eef5f2] to-[#e4ede9]">
        <img
          src={overviewBannerImg}
          alt="Sculpted sage and emerald layered paper waves representing steady personal finance growth"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-white/95 via-white/85 to-white/25" />

        <div className="relative flex flex-wrap items-center justify-between gap-4 px-6 py-6 sm:px-8 sm:py-7">
          <div className="max-w-xl">
            <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-slate-900 sm:text-[28px]">
              Welcome back, {firstName(userName)} 👋
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Here&apos;s your financial snapshot across{' '}
              <span className="font-numeric font-semibold text-slate-900">
                {overview.transactions_total}
              </span>{' '}
              transactions in {currencyLabel(currency)}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onNavigateTransactions}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-4 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:border-[#0f766e] hover:text-[#0f766e]"
            >
              Manage ledger
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Net cash flow"
          emoji="💰"
          value={netSigned.text}
          tone={summary.total > 0 ? 'positive' : summary.total < 0 ? 'negative' : 'neutral'}
          subtext={`${overview.transactions_total} ledger entries in period`}
        />
        <KpiCard
          label="Total income"
          emoji="📈"
          value={formatAmount(summary.total_income, currency)}
          tone="positive"
          subtext={`Positive inflows (${currencyLabel(currency)})`}
        />
        <KpiCard
          label="Total expenses"
          emoji="💸"
          value={formatAmount(summary.total_expense, currency)}
          subtext={`Categorized outflows (${currencyLabel(currency)})`}
        />
        <KpiCard
          label="Savings rate"
          emoji="🌱"
          value={`${summary.savings_percent.toFixed(1)}%`}
          tone={
            summary.savings_percent >= 20
              ? 'positive'
              : summary.savings_percent < 0
                ? 'negative'
                : 'neutral'
          }
          subtext="Net retained share of income"
        />
      </div>

      {/* Period spending summaries + Weekday vs Weekend split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-[#e4e7e4] bg-white p-6 lg:col-span-7">
          <h3 className="text-base font-semibold tracking-tight text-slate-900">
            ✨ Period spending summary
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Key highlights computed directly from your imported ledger
          </p>
          {insights.insights.length > 0 ? (
            <ul className="mt-4 space-y-2.5">
              {insights.insights.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-700"
                >
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0f766e]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              Import additional transactions to generate period highlights.
            </p>
          )}
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-[#e4e7e4] bg-white p-6 lg:col-span-5">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-slate-900">
              🗓️ Weekday vs. weekend spending
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Distribution of period outflows by day of week
            </p>
          </div>

          {splitCombined > 0 ? (
            <div className="mt-5 space-y-4">
              <div className="flex h-3 w-full overflow-hidden rounded-md bg-slate-100">
                <div
                  className="bg-[#0f766e] transition-all"
                  style={{ width: `${weekdayPct.toFixed(1)}%` }}
                  title={`Weekday: ${weekdayPct.toFixed(1)}%`}
                />
                <div
                  className="bg-[#4f46e5] transition-all"
                  style={{ width: `${weekendPct.toFixed(1)}%` }}
                  title={`Weekend: ${weekendPct.toFixed(1)}%`}
                />
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#0f766e]" />
                    Mon–Fri ({weekdayPct.toFixed(1)}%)
                  </div>
                  <div className="font-numeric mt-1 text-base font-semibold text-slate-900">
                    {formatAmount(weekdayTotal, currency)}
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#4f46e5]" />
                    Sat–Sun ({weekendPct.toFixed(1)}%)
                  </div>
                  <div className="font-numeric mt-1 text-base font-semibold text-slate-900">
                    {formatAmount(weekendTotal, currency)}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              No expense transactions recorded in this period.
            </p>
          )}
        </section>
      </div>

      {/* Cashflow & Category Charts */}
      <CashflowChart rows={overview.trend} currency={currency} />
      <CategoryCharts rows={overview.categories} currency={currency} />

      {/* Recent Transactions */}
      <section className="overflow-hidden rounded-xl border border-[#e4e7e4] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-slate-900">
              🧾 Recent transactions
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Latest {recentRows.length} entries in the selected period
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateTransactions}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f766e] transition-colors hover:text-[#0d5e57]"
          >
            View and edit all transactions
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-[#f8faf9] text-xs font-medium text-slate-500">
                <th className="px-6 py-3">Date</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-6 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentRows.map((row) => {
                const signed = formatSignedAmount(row.amount, currency);
                return (
                  <tr key={row.id} className="transition-colors hover:bg-[#f8faf9]">
                    <td className="font-numeric whitespace-nowrap px-6 py-3.5 text-xs text-slate-500">
                      {row.date}
                    </td>
                    <td className="max-w-[320px] truncate px-4 py-3.5 font-medium text-slate-900">
                      {row.description}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-600">
                      <span className="mr-1.5" aria-hidden="true">
                        {categoryEmoji(row.category)}
                      </span>
                      {row.category}
                    </td>
                    <td
                      className={`font-numeric whitespace-nowrap px-6 py-3.5 text-right font-semibold ${
                        signed.isPositive ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {signed.text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// TRANSACTIONS VIEW (inline category override + manual entry + delete)
// ============================================================================

export function TransactionsView({
  token,
  period,
  currency,
  overview,
  onDataChanged,
  onUnauthorized,
  onNavigateImport,
}: {
  token: string;
  period: PeriodRange;
  currency: CurrencyCode;
  overview: DashboardOverviewData | null;
  onDataChanged: (notice?: string) => void;
  onUnauthorized: () => void;
  onNavigateImport: () => void;
}) {
  const PAGE_SIZE = 25;
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(0);

  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportingAll, setExportingAll] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [savingRowId, setSavingRowId] = useState<number | null>(null);
  const [deletingRowId, setDeletingRowId] = useState<number | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newDate, setNewDate] = useState(todayIsoDate);
  const [newType, setNewType] = useState<'expense' | 'income'>('expense');
  const [newAmount, setNewAmount] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [addingTx, setAddingTx] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const allCategories = useMemo(() => {
    const merged = new Set<string>(DEFAULT_CATEGORIES);
    for (const c of overview?.all_categories ?? []) merged.add(c);
    for (const c of overview?.available_categories ?? []) merged.add(c);
    return Array.from(merged);
  }, [overview?.all_categories, overview?.available_categories]);

  const filterCategories = useMemo(() => {
    const present = overview?.available_categories?.length
      ? overview.available_categories
      : allCategories;
    return ['All', ...present];
  }, [overview?.available_categories, allCategories]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(0);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(0);
  }, [period, categoryFilter, startDate, endDate]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const params: Record<string, string | number | undefined> = {
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    };
    if (debouncedSearch) params.search = debouncedSearch;
    if (categoryFilter !== 'All') params.category = categoryFilter;

    if (startDate) {
      params.start_date = startDate;
    } else if (period !== 'all') {
      const now = new Date();
      if (period === '30d') {
        now.setDate(now.getDate() - 30);
        params.start_date = now.toISOString().slice(0, 10);
      } else if (period === '90d') {
        now.setDate(now.getDate() - 90);
        params.start_date = now.toISOString().slice(0, 10);
      } else if (period === 'ytd') {
        params.start_date = `${now.getFullYear()}-01-01`;
      }
    }
    if (endDate) params.end_date = endDate;

    apiRequest<TransactionRow[]>('transactions', { token, params })
      .then(({ data, headers }) => {
        if (!active) return;
        setRows(data);
        const totalHeader = Number(headers.get('X-Total-Count') ?? data.length);
        setTotal(Number.isFinite(totalHeader) ? totalHeader : data.length);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorized();
          return;
        }
        setError(err instanceof ApiError ? err.message : 'Failed to load transactions.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, period, debouncedSearch, categoryFilter, startDate, endDate, page, reloadTick, onUnauthorized]);

  async function handleCategoryChange(txId: number, nextCategory: string) {
    setInlineError(null);
    setSavingRowId(txId);
    const previous = rows;
    setRows((curr) =>
      curr.map((row) => (row.id === txId ? { ...row, category: nextCategory } : row)),
    );

    try {
      await apiRequest(`transactions/${txId}`, {
        method: 'PATCH',
        token,
        body: { category: nextCategory },
      });
      onDataChanged(`Updated category to ${categoryEmoji(nextCategory)} ${nextCategory}.`);
    } catch (err) {
      setRows(previous);
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setInlineError(err instanceof ApiError ? err.message : 'Could not update category.');
    } finally {
      setSavingRowId(null);
    }
  }

  async function handleDeleteRow(txId: number) {
    setInlineError(null);
    setDeletingRowId(txId);
    try {
      await apiRequest(`transactions/${txId}`, {
        method: 'DELETE',
        token,
      });
      setReloadTick((t) => t + 1);
      onDataChanged('Transaction deleted.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setInlineError(err instanceof ApiError ? err.message : 'Could not delete transaction.');
    } finally {
      setDeletingRowId(null);
    }
  }

  async function handleAddManualTransaction(e: React.FormEvent) {
    e.preventDefault();
    setAddError(null);

    const parsedAmount = Number(newAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setAddError('Enter a valid amount greater than 0.');
      return;
    }
    if (!newDescription.trim()) {
      setAddError('Enter a merchant or description.');
      return;
    }

    const signedAmount = newType === 'expense' ? -Math.abs(parsedAmount) : Math.abs(parsedAmount);
    setAddingTx(true);
    try {
      await apiRequest('transactions', {
        method: 'POST',
        token,
        body: {
          date: newDate,
          description: newDescription.trim(),
          amount: signedAmount,
          category: newCategory || undefined,
        },
      });
      setNewAmount('');
      setNewDescription('');
      setNewCategory('');
      setShowAddForm(false);
      setPage(0);
      setReloadTick((t) => t + 1);
      onDataChanged('Manual transaction added to ledger.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setAddError(err instanceof ApiError ? err.message : 'Could not add transaction.');
    } finally {
      setAddingTx(false);
    }
  }

  function handleExportCurrentPage() {
    const csv = rowsToCsv(
      rows as unknown as Array<Record<string, unknown>>,
      [
        { key: 'date', label: 'date' },
        { key: 'description', label: 'description' },
        { key: 'category', label: 'category' },
        { key: 'amount', label: 'amount' },
      ],
    );
    triggerCsvDownload(csv, 'transactions_page.csv');
  }

  async function handleExportAllFiltered() {
    setExportingAll(true);
    try {
      const params: Record<string, string | number | undefined> = {
        limit: 5000,
        offset: 0,
      };
      if (debouncedSearch) params.search = debouncedSearch;
      if (categoryFilter !== 'All') params.category = categoryFilter;
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;

      const { data } = await apiRequest<TransactionRow[]>('transactions', { token, params });
      const csv = rowsToCsv(
        data as unknown as Array<Record<string, unknown>>,
        [
          { key: 'date', label: 'date' },
          { key: 'description', label: 'description' },
          { key: 'category', label: 'category' },
          { key: 'amount', label: 'amount' },
        ],
      );
      triggerCsvDownload(csv, 'transactions_export.csv');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
      } else {
        setInlineError('Could not export filtered transactions.');
      }
    } finally {
      setExportingAll(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(search || categoryFilter !== 'All' || startDate || endDate);
  const emptyLedger = !loading && total === 0 && !hasFilters;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-500">
          Tip: Click any row&apos;s category dropdown to reassign it immediately, or log cash purchases.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setAddError(null);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#0d5e57]"
          >
            {showAddForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {showAddForm ? 'Close form' : 'Add transaction'}
          </button>
          <button
            type="button"
            onClick={handleExportCurrentPage}
            disabled={rows.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900 disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            Export page
          </button>
          <button
            type="button"
            onClick={handleExportAllFiltered}
            disabled={total === 0 || exportingAll}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900 disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingAll ? 'Exporting...' : 'Export all'}
          </button>
        </div>
      </div>

      {/* Collapsible Manual Transaction Entry Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddManualTransaction}
          className="rounded-xl border border-[#cde0dc] bg-white p-5 shadow-xs"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">✍️ Add manual transaction</h3>
            <div className="flex items-center gap-1 rounded-lg bg-[#f1f4f2] p-0.5">
              <button
                type="button"
                onClick={() => setNewType('expense')}
                className={`h-7 rounded-md px-3 text-xs font-medium transition-colors ${
                  newType === 'expense'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                💸 Expense
              </button>
              <button
                type="button"
                onClick={() => setNewType('income')}
                className={`h-7 rounded-md px-3 text-xs font-medium transition-colors ${
                  newType === 'income'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                💼 Income
              </button>
            </div>
          </div>

          {addError && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {addError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">Date</label>
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="font-numeric h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#0f766e] focus:outline-none"
              />
            </div>

            <div className="lg:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-600">Description</label>
              <input
                type="text"
                required
                placeholder="e.g. Local Bakery Cash Purchase"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0f766e] focus:outline-none"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Amount ({currencyLabel(currency)})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                className="font-numeric h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0f766e] focus:outline-none"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-[#0f766e] focus:outline-none"
              >
                <option value="">✨ Auto-categorize</option>
                {allCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {categoryEmoji(cat)} {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end lg:col-span-2">
              <button
                type="submit"
                disabled={addingTx}
                className="h-10 w-full rounded-lg bg-[#0f766e] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0d5e57] disabled:opacity-50"
              >
                {addingTx ? 'Saving...' : 'Save entry'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter Toolbar */}
      <section className="rounded-xl border border-[#e4e7e4] bg-white p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description or merchant..."
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0f766e] focus:outline-none"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0f766e] focus:outline-none"
            >
              {filterCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All categories' : `${categoryEmoji(cat)} ${cat}`}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <input
              type="date"
              aria-label="From date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="font-numeric h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#0f766e] focus:outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <input
              type="date"
              aria-label="To date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="font-numeric h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#0f766e] focus:outline-none"
            />
          </div>

          <div className="lg:col-span-1">
            <button
              type="button"
              disabled={!hasFilters}
              onClick={() => {
                setSearch('');
                setCategoryFilter('All');
                setStartDate('');
                setEndDate('');
              }}
              title="Reset filters"
              className="flex h-10 w-full items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:text-slate-900 disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {(error || inlineError) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error || inlineError}
        </div>
      )}

      {emptyLedger ? (
        <EmptyStatementState
          title="No transactions yet 🧾"
          body="Import a CSV or PDF statement, or use the Add transaction button above to log an entry."
          onNavigateImport={onNavigateImport}
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-[#e4e7e4] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#f8faf9] text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="w-14 px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                      Loading transactions...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                      No transactions match your current filters.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const signed = formatSignedAmount(row.amount, currency);
                    const isSaving = savingRowId === row.id;
                    const isDeleting = deletingRowId === row.id;
                    return (
                      <tr key={row.id} className="transition-colors hover:bg-[#f8faf9]">
                        <td className="font-numeric whitespace-nowrap px-5 py-3 text-xs text-slate-500">
                          {row.date}
                        </td>
                        <td className="max-w-[300px] truncate px-4 py-3 font-medium text-slate-900">
                          {row.description}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <select
                            aria-label={`Category for ${row.description}`}
                            value={row.category}
                            disabled={isSaving}
                            onChange={(e) => handleCategoryChange(row.id, e.target.value)}
                            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 transition-colors hover:border-[#0f766e] focus:border-[#0f766e] focus:outline-none disabled:opacity-50"
                          >
                            {allCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {categoryEmoji(cat)} {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td
                          className={`font-numeric whitespace-nowrap px-4 py-3 text-right font-semibold ${
                            signed.isPositive ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {signed.text}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDeleteRow(row.id)}
                            title="Delete transaction"
                            aria-label={`Delete ${row.description}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-[#f8faf9] px-5 py-3 text-xs text-slate-500">
            <span>
              Showing {rows.length > 0 ? page * PAGE_SIZE + 1 : 0}–
              {Math.min((page + 1) * PAGE_SIZE, total)} of {total} transactions
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 hover:border-slate-300 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <span className="font-numeric px-1 text-slate-600">
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 hover:border-slate-300 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

// ============================================================================
// BUDGETS & RECURRING EXPENSES VIEW
// ============================================================================

export function BudgetsAndRecurringView({
  token,
  currency,
  overview,
  loading,
  error,
  onDataChanged,
  onUnauthorized,
  onNavigateImport,
}: {
  token: string;
  currency: CurrencyCode;
  overview: DashboardOverviewData | null;
  loading: boolean;
  error: string | null;
  onDataChanged: (notice?: string) => void;
  onUnauthorized: () => void;
  onNavigateImport: () => void;
}) {
  const expenseCategories = useMemo(() => {
    return (overview?.all_categories?.length ? overview.all_categories : DEFAULT_CATEGORIES).filter(
      (cat) => cat !== 'Income',
    );
  }, [overview?.all_categories]);

  const [selectedCategory, setSelectedCategory] = useState<string>('Groceries');
  const [limitInput, setLimitInput] = useState<string>('');
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetError, setBudgetError] = useState<string | null>(null);

  useEffect(() => {
    if (expenseCategories.length > 0 && !expenseCategories.includes(selectedCategory)) {
      setSelectedCategory(expenseCategories[0]);
    }
  }, [expenseCategories, selectedCategory]);

  if (loading && !overview) return <LoadingSkeleton />;
  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
        {error}
      </div>
    );
  }
  if (!overview) return null;

  if (overview.transactions_total === 0) {
    return (
      <EmptyStatementState
        title="Import transactions to track budgets and recurring charges 🎯"
        body="Once you upload statements or add entries, you can set monthly spending limits per category and automatically spot recurring bills."
        onNavigateImport={onNavigateImport}
      />
    );
  }

  const budgets = overview.budgets;
  const recurring = overview.recurring_expenses;
  const totalBudgeted = budgets.items.reduce((acc, item) => acc + item.limit, 0);
  const totalBudgetSpent = budgets.items.reduce((acc, item) => acc + item.spent, 0);
  const overBudgetCount = budgets.items.filter((item) => item.over_budget).length;

  async function saveBudget(category: string, limit: number) {
    setBudgetError(null);
    setSavingBudget(true);
    try {
      await apiRequest('budgets', {
        method: 'PUT',
        token,
        body: { category, limit },
      });
      if (limit > 0) {
        setLimitInput('');
        onDataChanged(`Monthly budget for ${categoryEmoji(category)} ${category} saved.`);
      } else {
        onDataChanged(`Removed monthly budget for ${category}.`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setBudgetError(err instanceof ApiError ? err.message : 'Could not update budget.');
    } finally {
      setSavingBudget(false);
    }
  }

  function handleBudgetSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericLimit = Number(limitInput);
    if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
      setBudgetError('Enter a monthly target greater than 0.');
      return;
    }
    void saveBudget(selectedCategory, numericLimit);
  }

  return (
    <div className="space-y-6">
      {/* Editorial visual strip */}
      <section className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#e4e7e4] bg-white md:grid-cols-12">
        <div className="flex flex-col justify-center p-6 md:col-span-7 md:p-7">
          <div className="text-xs font-semibold text-[#0f766e]">
            Active cycle · {budgets.active_month}
          </div>
          <h2 className="mt-1.5 font-display text-xl font-bold tracking-tight text-slate-900">
            Stay balanced every month ⚖️
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Set simple monthly caps for categories you want to watch, and keep tabs on fixed
            subscriptions and bills automatically.
          </p>
        </div>
        <div className="h-40 bg-gradient-to-br from-stone-100 to-emerald-50 md:col-span-5 md:h-auto">
          <img
            src={budgetsVisualImg}
            alt="Balanced limestone blocks beside an emerald glass prism in warm sunlight"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      </section>

      {/* Top 3-column summary strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <KpiCard
          label={`Budgeted spend (${budgets.active_month})`}
          emoji="🎯"
          value={
            totalBudgeted > 0
              ? `${formatAmount(totalBudgetSpent, currency)} / ${formatAmount(totalBudgeted, currency)}`
              : 'No targets set'
          }
          tone={overBudgetCount > 0 ? 'negative' : 'neutral'}
          subtext={
            budgets.items.length > 0
              ? `${budgets.items.length} categories tracked · ${overBudgetCount} over target`
              : 'Add a monthly category target below'
          }
        />
        <KpiCard
          label="Estimated recurring monthly"
          emoji="🔁"
          value={formatAmount(recurring.estimated_monthly_total, currency)}
          subtext="Sum of detected recurring bills and subscriptions"
        />
        <KpiCard
          label="Recurring payees detected"
          emoji="📅"
          value={String(recurring.items.length)}
          subtext="Merchants appearing across 2+ distinct months"
        />
      </div>

      {/* Monthly Category Budgets */}
      <section className="rounded-xl border border-[#e4e7e4] bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-slate-900">
              🎯 Monthly category budgets
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Comparing actual spending in{' '}
              <span className="font-numeric font-medium text-slate-700">{budgets.active_month}</span>{' '}
              against your monthly targets ({currencyLabel(currency)})
            </p>
          </div>
        </div>

        <form
          onSubmit={handleBudgetSubmit}
          className="mt-5 grid grid-cols-1 gap-3 border-b border-slate-100 pb-5 sm:grid-cols-12"
        >
          <div className="sm:col-span-5">
            <label className="mb-1 block text-xs font-medium text-slate-600">Category</label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0f766e] focus:outline-none"
            >
              {expenseCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {categoryEmoji(cat)} {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Monthly target ({currencyLabel(currency)})
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder="e.g. 500.00"
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              className="font-numeric h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0f766e] focus:outline-none"
            />
          </div>
          <div className="flex items-end sm:col-span-3">
            <button
              type="submit"
              disabled={savingBudget}
              className="h-10 w-full rounded-lg bg-[#0f766e] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0d5e57] disabled:opacity-50"
            >
              {savingBudget ? 'Saving...' : 'Set target'}
            </button>
          </div>
        </form>

        {budgetError && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {budgetError}
          </div>
        )}

        {budgets.items.length === 0 ? (
          <div className="mt-5 text-sm text-slate-500">
            No monthly category budgets configured yet. Pick a category above to track progress for{' '}
            <span className="font-numeric font-medium text-slate-700">{budgets.active_month}</span>.
          </div>
        ) : (
          <div className="mt-5 divide-y divide-slate-100">
            {budgets.items.map((item) => {
              const clampedPct = Math.min(100, Math.max(0, item.percent_used));
              const isNearLimit = !item.over_budget && item.percent_used >= 80;
              const barColor = item.over_budget
                ? 'bg-rose-500'
                : isNearLimit
                  ? 'bg-amber-500'
                  : 'bg-[#0f766e]';
              const statusText = item.over_budget
                ? `⚠️ Over budget by ${formatAmount(Math.abs(item.remaining), currency)}`
                : isNearLimit
                  ? `⚡ Near limit · ${formatAmount(item.remaining, currency)} left`
                  : `✅ ${formatAmount(item.remaining, currency)} remaining`;
              const statusTone = item.over_budget
                ? 'text-rose-600'
                : isNearLimit
                  ? 'text-amber-700'
                  : 'text-emerald-700';

              return (
                <div key={item.category} className="py-4 first:pt-1 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-3">
                      <span className="text-sm font-semibold text-slate-900">
                        {categoryEmoji(item.category)} {item.category}
                      </span>
                      <span className={`text-xs font-medium ${statusTone}`}>{statusText}</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-numeric text-xs font-semibold text-slate-800">
                        {formatAmount(item.spent, currency)}{' '}
                        <span className="font-normal text-slate-500">
                          / {formatAmount(item.limit, currency)} ({item.percent_used.toFixed(0)}%)
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={savingBudget}
                        onClick={() => void saveBudget(item.category, 0)}
                        className="text-xs text-slate-400 transition-colors hover:text-rose-600"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${clampedPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recurring Charges Detection */}
      <section className="overflow-hidden rounded-xl border border-[#e4e7e4] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Repeat className="h-4 w-4 text-[#0f766e]" />
            <div>
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                🔁 Detected recurring charges
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Payees with consistent charge amounts across two or more distinct months
              </p>
            </div>
          </div>
          <div className="font-numeric text-sm font-semibold text-slate-900">
            {formatAmount(recurring.estimated_monthly_total, currency)} / mo
          </div>
        </div>

        {recurring.items.length === 0 ? (
          <div className="px-6 py-8 text-sm text-slate-500">
            No recurring expenses detected yet. Import at least two months of statements to identify
            rent, subscriptions, EMIs, and utility bills automatically.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#f8faf9] text-xs font-medium text-slate-500">
                  <th className="px-6 py-3">Merchant / description</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Cadence</th>
                  <th className="px-4 py-3 text-right">Months seen</th>
                  <th className="px-4 py-3">Last charge</th>
                  <th className="px-6 py-3 text-right">Typical amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recurring.items.map((item) => (
                  <tr
                    key={`${item.description}-${item.category}`}
                    className="transition-colors hover:bg-[#f8faf9]"
                  >
                    <td className="max-w-[260px] truncate px-6 py-3.5 font-medium text-slate-900">
                      {item.description}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-600">
                      {categoryEmoji(item.category)} {item.category}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-700">
                      {item.cadence}
                    </td>
                    <td className="font-numeric whitespace-nowrap px-4 py-3.5 text-right text-xs text-slate-500">
                      {item.months_seen}
                    </td>
                    <td className="font-numeric whitespace-nowrap px-4 py-3.5 text-xs text-slate-500">
                      {item.last_date}
                    </td>
                    <td className="font-numeric whitespace-nowrap px-6 py-3.5 text-right font-semibold text-slate-900">
                      {formatAmount(item.typical_amount, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ============================================================================
// FORECAST & ALERTS VIEW (consolidated Forecast + Anomaly Detection)
// ============================================================================

export function ForecastAndAlertsView({
  overview,
  currency,
  loading,
  error,
  onNavigateImport,
}: {
  overview: DashboardOverviewData | null;
  currency: CurrencyCode;
  loading: boolean;
  error: string | null;
  onNavigateImport: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'forecast' | 'alerts'>('forecast');

  if (loading && !overview) return <LoadingSkeleton />;
  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
        {error}
      </div>
    );
  }
  if (!overview) return null;

  if (overview.transactions_total === 0) {
    return (
      <EmptyStatementState
        title="No history available for forecasting or anomaly checks 🔮"
        body="Import multi-month bank statements to project next-month expenses and screen for unusually high outflows."
        onNavigateImport={onNavigateImport}
      />
    );
  }

  const { forecast, anomalies } = overview;
  const flagCount = anomalies.flags.length;

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Forecast and alerts sections"
        className="inline-flex items-center gap-1 rounded-lg bg-[#e9eeec] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'forecast'}
          onClick={() => setActiveTab('forecast')}
          className={`h-9 rounded-md px-4 text-xs font-medium transition-colors ${
            activeTab === 'forecast'
              ? 'bg-white text-[#0f766e] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          📈 Expense Forecast
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'alerts'}
          onClick={() => setActiveTab('alerts')}
          className={`h-9 rounded-md px-4 text-xs font-medium transition-colors ${
            activeTab === 'alerts'
              ? 'bg-white text-[#0f766e] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          🚨 Unusual Spending ({flagCount})
        </button>
      </div>

      {activeTab === 'forecast' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <KpiCard
              label={
                forecast.forecast_month
                  ? `Next-month forecast (${forecast.forecast_month})`
                  : 'Next-month forecast'
              }
              emoji="🔮"
              value={
                forecast.available && forecast.forecast_amount !== null
                  ? formatAmount(forecast.forecast_amount, currency)
                  : 'Insufficient history'
              }
              subtext={forecast.method}
            />
            <KpiCard
              label="Prior-month baseline"
              emoji="📏"
              value={
                forecast.baseline_amount !== null
                  ? formatAmount(forecast.baseline_amount, currency)
                  : 'N/A'
              }
              subtext="Naive carry-forward reference"
            />
            <KpiCard
              label="Expense history window"
              emoji="🗓️"
              value={`${forecast.history_months} months`}
              subtext={`${forecast.history_transactions} historical expense entries`}
            />
          </div>

          {!forecast.available && forecast.reason && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{forecast.reason}</span>
            </div>
          )}

          <ForecastChart forecast={forecast} currency={currency} />

          <section className="overflow-hidden rounded-xl border border-[#e4e7e4] bg-white">
            <div className="border-b border-slate-100 px-6 py-4">
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                🧪 Chronological holdout evaluation
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Out-of-sample one-step error measured strictly on historical months ({currencyLabel(currency)})
              </p>
            </div>

            {forecast.evaluation.available ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-[#f8faf9] text-xs font-medium text-slate-500">
                      <th className="px-6 py-3">Model</th>
                      <th className="px-4 py-3 text-right">Holdout periods</th>
                      <th className="px-4 py-3 text-right">MAE</th>
                      <th className="px-6 py-3 text-right">RMSE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        Rolling mean forecast
                      </td>
                      <td className="font-numeric px-4 py-3.5 text-right text-slate-600">
                        {forecast.evaluation.periods}
                      </td>
                      <td className="font-numeric px-4 py-3.5 text-right font-semibold text-slate-900">
                        {formatAmount(forecast.evaluation.mae, currency)}
                      </td>
                      <td className="font-numeric px-6 py-3.5 text-right font-semibold text-slate-900">
                        {formatAmount(forecast.evaluation.rmse, currency)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-6 py-3.5 font-medium text-slate-700">
                        Prior-month baseline
                      </td>
                      <td className="font-numeric px-4 py-3.5 text-right text-slate-600">
                        {forecast.evaluation.periods}
                      </td>
                      <td className="font-numeric px-4 py-3.5 text-right text-slate-600">
                        {formatAmount(forecast.evaluation.baseline_mae, currency)}
                      </td>
                      <td className="font-numeric px-6 py-3.5 text-right text-slate-600">
                        {formatAmount(forecast.evaluation.baseline_rmse, currency)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-6 py-5 text-sm text-slate-500">
                {forecast.evaluation.reason ||
                  'Additional historical months are required before holdout accuracy can be calculated.'}
              </div>
            )}

            {forecast.limitations && (
              <div className="border-t border-slate-100 bg-[#f8faf9] px-6 py-3.5 text-xs leading-relaxed text-slate-500">
                {forecast.limitations}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-[#e4e7e4] bg-white px-5 py-4 text-sm text-slate-600">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0f766e]" />
            <div>
              <div className="font-semibold text-slate-900">{anomalies.label}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {anomalies.sparse_history_message}
              </p>
            </div>
          </div>

          {anomalies.flags.length === 0 ? (
            <section className="rounded-xl border border-[#e4e7e4] bg-white p-8 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
              <h3 className="mt-3 text-base font-semibold text-slate-900">
                All clear — no unusual spending spikes 🎉
              </h3>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                No outflows exceeded the robust historical category threshold (requires at least{' '}
                {anomalies.minimum_history} prior transactions per category).
              </p>
            </section>
          ) : (
            <section className="overflow-hidden rounded-xl border border-[#e4e7e4] bg-white">
              <div className="border-b border-slate-100 px-6 py-4">
                <h3 className="text-base font-semibold tracking-tight text-slate-900">
                  🚨 Flagged outflows for review
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Compared against prior median and MAD within each expense category
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-[#f8faf9] text-xs font-medium text-slate-500">
                      <th className="px-6 py-3">Date</th>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-6 py-3">Statistical context</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {anomalies.flags.map((flag, idx) => (
                      <tr key={`${flag.date}-${flag.description}-${idx}`} className="hover:bg-[#f8faf9]">
                        <td className="font-numeric whitespace-nowrap px-6 py-3.5 text-xs text-slate-500">
                          {flag.date}
                        </td>
                        <td className="max-w-[220px] truncate px-4 py-3.5 font-medium text-slate-900">
                          {flag.description}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-600">
                          {categoryEmoji(flag.category)} {flag.category}
                        </td>
                        <td className="font-numeric whitespace-nowrap px-4 py-3.5 text-right font-semibold text-amber-700">
                          {formatAmount(flag.amount, currency)}
                        </td>
                        <td className="px-6 py-3.5 text-xs leading-relaxed text-slate-600">
                          {flag.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// IMPORT STATEMENTS VIEW (Visual Header + Append vs Replace)
// ============================================================================

export function ImportStatementsView({
  token,
  maxMb,
  maxRows,
  onUploadSuccess,
  onViewOverview,
  onUnauthorized,
}: {
  token: string;
  maxMb: number;
  maxRows: number;
  onUploadSuccess: (notice: string) => void;
  onViewOverview: () => void;
  onUnauthorized: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);

  function handleFileSelected(file: File | null) {
    setError(null);
    setResult(null);
    setSelectedFile(file);
    setPreviewRows([]);

    if (!file) return;
    if (file.size > maxMb * 1024 * 1024) {
      setError(`File exceeds the ${maxMb} MB limit.`);
      setSelectedFile(null);
      return;
    }

    if (file.name.toLowerCase().endsWith('.csv')) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 9);
        setPreviewRows(lines.map((line) => line.split(',').map((cell) => cell.replace(/^"|"$/g, '').trim())));
      };
      reader.readAsText(file);
    }
  }

  async function handleUpload() {
    if (!selectedFile) return;
    if (importMode === 'replace' && !replaceConfirmed) {
      setError('Confirm that you want to replace existing transactions before uploading.');
      return;
    }

    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('mode', importMode);

      const { data } = await apiRequest<UploadResult>('upload', {
        method: 'POST',
        token,
        formData,
      });
      setResult(data);
      setSelectedFile(null);
      setPreviewRows([]);
      setReplaceConfirmed(false);
      if (fileInputRef.current) fileInputRef.current.value = '';

      if (data.mode === 'append') {
        onUploadSuccess(
          `Appended ${data.rows_loaded ?? 0} new transactions (${data.duplicates_skipped ?? 0} duplicates skipped).`,
        );
      } else if (data.rows_loaded !== undefined) {
        onUploadSuccess(`Replaced history with ${data.rows_loaded} imported transactions.`);
      } else {
        onUploadSuccess('PDF statement parsed.');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Statement upload failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Clean editorial banner */}
      <section className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#e4e7e4] bg-white md:grid-cols-12">
        <div className="flex flex-col justify-center p-6 md:col-span-7 md:p-7">
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Bring your statements in cleanly 📄
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Drop a monthly CSV or text-based PDF export. Duplicate rows are automatically detected
            and skipped in Append mode.
          </p>
          <div className="mt-4">
            <button
              type="button"
              onClick={() => triggerCsvDownload(TEMPLATE_CSV, 'sample_statement.csv')}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-[#f8faf9] px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#0f766e] hover:text-[#0f766e]"
            >
              <Download className="h-3.5 w-3.5" />
              Download sample CSV template
            </button>
          </div>
        </div>
        <div className="h-40 bg-gradient-to-br from-stone-100 to-teal-50 md:col-span-5 md:h-auto">
          <img
            src={importVisualImg}
            alt="Neatly aligned cream paper statements, matte teal card, and steel pen on pale stone"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      </section>

      {/* Mode selector */}
      <section className="rounded-xl border border-[#e4e7e4] bg-white p-6">
        <div>
          <h3 className="text-base font-semibold tracking-tight text-slate-900">Import mode</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Choose whether to add new statement rows to your ledger or replace existing history
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setImportMode('append');
              setError(null);
            }}
            className={`rounded-xl border p-4 text-left transition-colors ${
              importMode === 'append'
                ? 'border-[#0f766e] bg-[#edf7f5]'
                : 'border-slate-200 bg-[#f8faf9] hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                ➕ Append (skip duplicates)
              </span>
              <span className="text-xs font-semibold text-[#0f766e]">Recommended</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Keeps your existing transactions and adds only new rows. Rows matching an existing date,
              description, and exact amount are skipped automatically.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportMode('replace');
              setError(null);
            }}
            className={`rounded-xl border p-4 text-left transition-colors ${
              importMode === 'replace'
                ? 'border-amber-400 bg-amber-50'
                : 'border-slate-200 bg-[#f8faf9] hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">🔄 Replace all history</span>
              <span className="text-xs font-semibold text-amber-700">Destructive</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Permanently deletes all prior transactions on your account and replaces them with the
              rows in this upload.
            </p>
          </button>
        </div>
      </section>

      {/* File Dropzone */}
      <section className="rounded-xl border border-[#e4e7e4] bg-white p-6">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const dropped = e.dataTransfer.files?.[0] || null;
            handleFileSelected(dropped);
          }}
          className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
            dragging
              ? 'border-[#0f766e] bg-[#edf7f5]'
              : 'border-slate-300 bg-[#f8faf9] hover:border-[#0f766e]'
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf7f5] text-[#0f766e]">
            <Upload className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {selectedFile ? selectedFile.name : 'Drop a CSV or text-based PDF statement here'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Required CSV columns:{' '}
            <span className="font-numeric font-medium text-slate-700">date, description, amount</span>{' '}
            · Max {maxMb} MB / {maxRows.toLocaleString()} rows
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.pdf"
            onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:border-[#0f766e] hover:text-[#0f766e]"
          >
            Browse files
          </button>
        </div>

        {/* CSV 8-row preview */}
        {previewRows.length > 1 && (
          <div className="mt-5 overflow-hidden rounded-lg border border-slate-200">
            <div className="border-b border-slate-200 bg-[#f8faf9] px-4 py-2 text-xs font-medium text-slate-500">
              Preview (first {previewRows.length - 1} rows)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-white text-slate-500">
                    {previewRows[0].map((col, idx) => (
                      <th key={idx} className="px-4 py-2 font-medium">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewRows.slice(1).map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="font-numeric px-4 py-2 text-slate-700">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {importMode === 'replace' && (
          <label className="mt-5 flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <input
              type="checkbox"
              checked={replaceConfirmed}
              onChange={(e) => setReplaceConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-amber-400 accent-[#0f766e]"
            />
            <span>
              I understand that <strong>Replace all history</strong> will permanently overwrite my
              existing transactions before importing this statement.
            </span>
          </label>
        )}

        {error && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!selectedFile || uploading || (importMode === 'replace' && !replaceConfirmed)}
            onClick={handleUpload}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0f766e] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0d5e57] disabled:opacity-45"
          >
            <Upload className="h-4 w-4" />
            {uploading
              ? 'Importing...'
              : importMode === 'append'
                ? 'Append statement'
                : 'Replace and import'}
          </button>
        </div>

        {result && (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold">
                  🎉{' '}
                  {result.mode === 'append'
                    ? 'Statement appended successfully'
                    : result.rows_loaded !== undefined
                      ? 'Statement imported successfully'
                      : 'PDF text extracted'}
                </div>
                {result.rows_loaded !== undefined && (
                  <p className="font-numeric mt-1 text-xs text-emerald-800">
                    Loaded: {result.rows_loaded}
                    {result.mode === 'append' && result.duplicates_skipped !== undefined
                      ? ` · Duplicates skipped: ${result.duplicates_skipped}`
                      : ''}
                    {result.rows_skipped ? ` · Invalid rows skipped: ${result.rows_skipped}` : ''}
                    {result.total_transactions !== undefined
                      ? ` · Total ledger rows: ${result.total_transactions}`
                      : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onViewOverview}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0f766e] px-3 text-xs font-semibold text-white hover:bg-[#0d5e57]"
              >
                View Overview
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            {result.preview && (
              <pre className="mt-3 max-h-40 overflow-auto rounded-lg border border-emerald-200 bg-white p-3 text-xs text-slate-700">
                {result.preview}
              </pre>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

// ============================================================================
// RESEARCH BENCHMARKS SUB-VIEW (gated inside Settings)
// ============================================================================

function MethodTable({
  title,
  subtitle,
  methods,
}: {
  title: string;
  subtitle: string;
  methods: Record<string, MulticlassMethodMetrics>;
}) {
  const entries = Object.entries(methods);
  return (
    <section className="overflow-hidden rounded-xl border border-[#e4e7e4] bg-white">
      <div className="border-b border-slate-100 px-6 py-4">
        <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
        <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[540px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-100 bg-[#f8faf9] text-xs font-medium text-slate-500">
              <th className="px-6 py-3">Method</th>
              <th className="px-4 py-3 text-right">Samples</th>
              <th className="px-4 py-3 text-right">Accuracy</th>
              <th className="px-4 py-3 text-right">Precision</th>
              <th className="px-4 py-3 text-right">Recall</th>
              <th className="px-6 py-3 text-right">Macro F1</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.map(([key, metrics]) => (
              <tr key={key}>
                <td className="px-6 py-3.5 font-medium text-slate-900">
                  {METHOD_LABELS[key] || key}
                </td>
                <td className="font-numeric px-4 py-3.5 text-right text-slate-500">
                  {metrics.sample_count}
                </td>
                <td className="font-numeric px-4 py-3.5 text-right text-slate-900">
                  {formatMetric(metrics.accuracy)}
                </td>
                <td className="font-numeric px-4 py-3.5 text-right text-slate-600">
                  {formatMetric(metrics.precision_macro)}
                </td>
                <td className="font-numeric px-4 py-3.5 text-right text-slate-600">
                  {formatMetric(metrics.recall_macro)}
                </td>
                <td className="font-numeric px-6 py-3.5 text-right font-semibold text-[#0f766e]">
                  {formatMetric(metrics.f1_macro)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ResearchBenchmarksPanel({ research }: { research: ResearchEvaluationData }) {
  const [showMethodDetails, setShowMethodDetails] = useState(false);
  const [showCases, setShowCases] = useState(false);

  const cat = research.categorization;
  const anom = research.anomaly_detection;
  const cm = anom.confusion_matrix;

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-[#e4e7e4] bg-white px-5 py-4 text-xs leading-relaxed text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0f766e]" />
        <div>
          <span className="font-semibold text-slate-900">Synthetic benchmark scope: </span>
          {research.data_scope}
        </div>
      </div>

      <MethodTable
        title="Categorization holdout benchmark (in-distribution synthetic)"
        subtitle={`${cat.dataset_size} synthetic rows · ${cat.training_size} train / ${cat.evaluation_size} holdout`}
        methods={cat.methods}
      />

      <MethodTable
        title="Independent synthetic challenge set (unseen phrasing & local merchants)"
        subtitle={`${cat.independent_synthetic_holdout.evaluation_size} out-of-distribution test cases`}
        methods={cat.independent_synthetic_holdout.methods}
      />

      <section className="rounded-xl border border-[#e4e7e4] bg-white">
        <button
          type="button"
          onClick={() => setShowMethodDetails((v) => !v)}
          className="flex w-full items-center justify-between px-6 py-4 text-left text-sm font-medium text-slate-900"
        >
          <span>Methodology and limitations</span>
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform ${
              showMethodDetails ? 'rotate-180' : ''
            }`}
          />
        </button>
        {showMethodDetails && (
          <div className="space-y-3 border-t border-slate-100 px-6 py-4 text-xs leading-relaxed text-slate-600">
            <p>
              <strong className="text-slate-900">Categorization split: </strong>
              {cat.methodology}
            </p>
            <p>
              <strong className="text-slate-900">Challenge set: </strong>
              {cat.independent_synthetic_holdout.methodology}
            </p>
            <p>
              <strong className="text-slate-900">Limitations: </strong>
              {cat.limitations} {cat.independent_synthetic_holdout.limitations}
            </p>
          </div>
        )}
      </section>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <KpiCard label="Anomaly accuracy" value={formatMetric(anom.accuracy)} />
        <KpiCard label="Anomaly precision" value={formatMetric(anom.precision)} />
        <KpiCard label="Anomaly recall" value={formatMetric(anom.recall)} />
        <KpiCard label="Anomaly F1" value={formatMetric(anom.f1)} />
      </div>

      <section className="rounded-xl border border-[#e4e7e4] bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Synthetic anomaly scenario confusion matrix
            </h4>
            <p className="mt-0.5 text-xs text-slate-500">{anom.methodology}</p>
          </div>
          <span className="font-numeric text-xs text-slate-500">
            {anom.evaluation_size} labeled cases
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-[#f8faf9] p-3.5">
            <div className="text-xs text-slate-500">True positive</div>
            <div className="font-numeric mt-1 text-lg font-semibold text-emerald-700">
              {cm.true_positive}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#f8faf9] p-3.5">
            <div className="text-xs text-slate-500">True negative</div>
            <div className="font-numeric mt-1 text-lg font-semibold text-slate-900">
              {cm.true_negative}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#f8faf9] p-3.5">
            <div className="text-xs text-slate-500">False positive</div>
            <div className="font-numeric mt-1 text-lg font-semibold text-amber-700">
              {cm.false_positive}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#f8faf9] p-3.5">
            <div className="text-xs text-slate-500">False negative</div>
            <div className="font-numeric mt-1 text-lg font-semibold text-rose-600">
              {cm.false_negative}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCases((v) => !v)}
          className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f766e] hover:text-[#0d5e57]"
        >
          {showCases ? 'Hide scenario cases' : 'Inspect all synthetic anomaly cases'}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showCases ? 'rotate-180' : ''}`} />
        </button>

        {showCases && (
          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#f8faf9] text-slate-500">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Description</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5">Expected</th>
                  <th className="px-3 py-2.5">Predicted</th>
                  <th className="px-4 py-2.5">Assessment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {anom.cases.map((c, idx) => (
                  <tr key={`${c.date}-${c.description}-${idx}`}>
                    <td className="font-numeric whitespace-nowrap px-4 py-2.5 text-slate-500">
                      {c.date}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{c.description}</td>
                    <td className="px-3 py-2.5 text-slate-600">{c.category}</td>
                    <td className="font-numeric px-3 py-2.5 text-right text-slate-900">
                      {c.amount.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {c.expected_anomaly ? 'Anomaly' : 'Normal'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {c.predicted_anomaly === null
                        ? 'Sparse'
                        : c.predicted_anomaly
                          ? 'Anomaly'
                          : 'Normal'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{c.assessment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ============================================================================
// SETTINGS VIEW (Currency selector + Password-confirmed delete + Research tab)
// ============================================================================

export function SettingsView({
  token,
  profile,
  overview,
  onCurrencyChanged,
  onTransactionsDeleted,
  onAccountDeleted,
  onUnauthorized,
}: {
  token: string;
  profile: UserProfile;
  overview: DashboardOverviewData | null;
  onCurrencyChanged: (currency: CurrencyCode) => void;
  onTransactionsDeleted: () => void;
  onAccountDeleted: () => void;
  onUnauthorized: () => void;
}) {
  const [settingsTab, setSettingsTab] = useState<'account' | 'research'>('account');
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(profile.currency || 'UNITS');
  const [savingCurrency, setSavingCurrency] = useState(false);
  const [currencyError, setCurrencyError] = useState<string | null>(null);

  const [confirmClearTx, setConfirmClearTx] = useState(false);
  const [clearingTx, setClearingTx] = useState(false);
  const [clearTxError, setClearTxError] = useState<string | null>(null);

  const [deletePassword, setDeletePassword] = useState('');
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCurrency(profile.currency || 'UNITS');
  }, [profile.currency]);

  async function handleSaveCurrency(e: React.FormEvent) {
    e.preventDefault();
    setCurrencyError(null);
    setSavingCurrency(true);
    try {
      const { data } = await apiRequest<{ currency: CurrencyCode }>('preferences', {
        method: 'PATCH',
        token,
        body: { currency: selectedCurrency },
      });
      onCurrencyChanged(data.currency);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setCurrencyError(err instanceof ApiError ? err.message : 'Could not update display currency.');
    } finally {
      setSavingCurrency(false);
    }
  }

  async function handleDeleteTransactions() {
    if (!confirmClearTx) return;
    setClearTxError(null);
    setClearingTx(true);
    try {
      await apiRequest('delete-transactions', { method: 'DELETE', token });
      setConfirmClearTx(false);
      onTransactionsDeleted();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setClearTxError(err instanceof ApiError ? err.message : 'Could not delete transactions.');
    } finally {
      setClearingTx(false);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmDeleteAccount) return;
    if (!deletePassword) {
      setDeleteAccountError('Enter your current password to confirm account deletion.');
      return;
    }

    setDeleteAccountError(null);
    setDeletingAccount(true);
    try {
      await apiRequest('delete-account', {
        method: 'DELETE',
        token,
        body: { password: deletePassword },
      });
      onAccountDeleted();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        if (err.message.toLowerCase().includes('password')) {
          setDeleteAccountError(err.message);
        } else {
          onUnauthorized();
        }
        return;
      }
      setDeleteAccountError(err instanceof ApiError ? err.message : 'Could not delete account.');
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Settings sections"
        className="inline-flex items-center gap-1 rounded-lg bg-[#e9eeec] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={settingsTab === 'account'}
          onClick={() => setSettingsTab('account')}
          className={`h-9 rounded-md px-4 text-xs font-medium transition-colors ${
            settingsTab === 'account'
              ? 'bg-white text-[#0f766e] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          ⚙️ Account &amp; Controls
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={settingsTab === 'research'}
          onClick={() => setSettingsTab('research')}
          className={`h-9 rounded-md px-4 text-xs font-medium transition-colors ${
            settingsTab === 'research'
              ? 'bg-white text-[#0f766e] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          🔬 Research Benchmarks
        </button>
      </div>

      {settingsTab === 'account' ? (
        <div className="space-y-6">
          {/* Profile + Display Currency */}
          <section className="rounded-xl border border-[#e4e7e4] bg-white p-6">
            <h3 className="text-base font-semibold tracking-tight text-slate-900">
              👤 Account profile &amp; display currency
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Amounts are stored as imported numbers without exchange conversion; pick a symbol to
              label your dashboard clearly.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 border-b border-slate-100 pb-5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="text-xs text-slate-400">Full name</div>
                <div className="mt-1 text-sm font-semibold text-slate-900">{profile.name}</div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Email</div>
                <div className="mt-1 text-sm font-medium text-slate-900">{profile.email}</div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Role</div>
                <div className="mt-1 text-sm font-medium text-slate-700">
                  {profile.role.charAt(0).toUpperCase() + profile.role.slice(1)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Status</div>
                <div className="mt-1 text-sm font-semibold text-emerald-700">Active</div>
              </div>
            </div>

            <form onSubmit={handleSaveCurrency} className="mt-5 flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-1 sm:max-w-xs">
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  💱 Display currency
                </label>
                <select
                  value={selectedCurrency}
                  onChange={(e) => setSelectedCurrency(e.target.value as CurrencyCode)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0f766e] focus:outline-none"
                >
                  {CURRENCY_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={savingCurrency || selectedCurrency === profile.currency}
                className="h-10 rounded-lg bg-[#0f766e] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#0d5e57] disabled:opacity-45"
              >
                {savingCurrency ? 'Saving...' : 'Save currency'}
              </button>
            </form>

            {currencyError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                {currencyError}
              </div>
            )}
          </section>

          {/* Permanent data controls */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="flex flex-col justify-between rounded-xl border border-[#e4e7e4] bg-white p-6">
              <div>
                <div className="flex items-center gap-2 text-amber-600">
                  <AlertTriangle className="h-4 w-4" />
                  <h3 className="text-base font-semibold text-slate-900">
                    Delete all transactions
                  </h3>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Clears your imported and manual ledger entries while keeping your account profile
                  and currency preference intact.
                </p>

                <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={confirmClearTx}
                    onChange={(e) => setConfirmClearTx(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-rose-600"
                  />
                  <span>I understand this permanently deletes all my transactions.</span>
                </label>

                {clearTxError && (
                  <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {clearTxError}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={!confirmClearTx || clearingTx}
                onClick={handleDeleteTransactions}
                className="mt-5 inline-flex h-10 w-fit items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {clearingTx ? 'Deleting...' : 'Delete all transactions'}
              </button>
            </section>

            <form
              onSubmit={handleDeleteAccount}
              className="flex flex-col justify-between rounded-xl border border-rose-200 bg-white p-6"
            >
              <div>
                <div className="flex items-center gap-2 text-rose-600">
                  <AlertTriangle className="h-4 w-4" />
                  <h3 className="text-base font-semibold text-slate-900">
                    Delete account permanently
                  </h3>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Removes your user account, budgets, and every associated transaction. Re-enter
                  your password to confirm this permanent action.
                </p>

                <div className="mt-4">
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Current password
                  </label>
                  <input
                    type="password"
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder-slate-400 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <label className="mt-3.5 flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={confirmDeleteAccount}
                    onChange={(e) => setConfirmDeleteAccount(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-rose-600"
                  />
                  <span>I understand this permanently deletes my account and cannot be undone.</span>
                </label>

                {deleteAccountError && (
                  <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {deleteAccountError}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={!confirmDeleteAccount || !deletePassword || deletingAccount}
                className="mt-5 inline-flex h-10 w-fit items-center gap-2 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingAccount ? 'Deleting account...' : 'Delete account permanently'}
              </button>
            </form>
          </div>
        </div>
      ) : overview?.research_evaluation ? (
        <ResearchBenchmarksPanel research={overview.research_evaluation} />
      ) : (
        <div className="rounded-xl border border-[#e4e7e4] bg-white p-6 text-sm text-slate-500">
          Loading synthetic evaluation benchmarks...
        </div>
      )}
    </div>
  );
}

// ============================================================================
// ADMIN PORTAL VIEW
// ============================================================================

export function AdminPortalView({
  token,
  onUnauthorized,
}: {
  token: string;
  onUnauthorized: () => void;
}) {
  const [adminTab, setAdminTab] = useState<'overview' | 'users'>('overview');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [usersData, setUsersData] = useState<AdminUsersData | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    if (adminTab === 'overview') {
      apiRequest<AdminOverviewData>('admin/overview', { token })
        .then(({ data }) => {
          if (active) setOverview(data);
        })
        .catch((err) => {
          if (!active) return;
          if (err instanceof ApiError && err.status === 401) {
            onUnauthorized();
            return;
          }
          setError(err instanceof ApiError ? err.message : 'Failed to load admin overview.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      apiRequest<AdminUsersData>('admin/users', {
        token,
        params: { search: search.trim() || undefined, limit: 50, offset: 0 },
      })
        .then(({ data }) => {
          if (active) setUsersData(data);
        })
        .catch((err) => {
          if (!active) return;
          if (err instanceof ApiError && err.status === 401) {
            onUnauthorized();
            return;
          }
          setError(err instanceof ApiError ? err.message : 'Failed to load user directory.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [token, adminTab, search, onUnauthorized]);

  return (
    <div className="space-y-6">
      <div className="inline-flex items-center gap-1 rounded-lg bg-[#e9eeec] p-1">
        <button
          type="button"
          onClick={() => setAdminTab('overview')}
          className={`h-9 rounded-md px-4 text-xs font-medium transition-colors ${
            adminTab === 'overview'
              ? 'bg-white text-[#0f766e] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          onClick={() => setAdminTab('users')}
          className={`h-9 rounded-md px-4 text-xs font-medium transition-colors ${
            adminTab === 'users'
              ? 'bg-white text-[#0f766e] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          User Management
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {adminTab === 'overview' ? (
        loading && !overview ? (
          <LoadingSkeleton />
        ) : overview ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard label="Total users" emoji="👥" value={String(overview.total_users)} />
            <KpiCard
              label="Active users"
              emoji="✅"
              value={String(overview.active_users)}
              tone="positive"
            />
            <KpiCard label="Inactive users" value={String(overview.inactive_users)} />
            <KpiCard label="Admins" emoji="🛡️" value={String(overview.admin_users)} />
            <KpiCard
              label="Total transactions"
              emoji="🧾"
              value={overview.total_transactions.toLocaleString()}
            />
          </div>
        ) : null
      ) : (
        <section className="overflow-hidden rounded-xl border border-[#e4e7e4] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users by name or email..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder-slate-400 focus:border-[#0f766e] focus:outline-none"
              />
            </div>
            <span className="text-xs text-slate-500">
              {usersData ? `${usersData.total} accounts` : ''}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#f8faf9] text-xs font-medium text-slate-500">
                  <th className="px-6 py-3">ID</th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Currency</th>
                  <th className="px-6 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersData?.users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#f8faf9]">
                    <td className="font-numeric px-6 py-3 text-xs text-slate-500">{u.id}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{u.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{u.email}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {u.role.charAt(0).toUpperCase() + u.role.slice(1)}
                    </td>
                    <td className="font-numeric px-4 py-3 text-xs text-slate-500">
                      {u.currency || 'UNITS'}
                    </td>
                    <td className="px-6 py-3 text-xs">
                      <span
                        className={
                          u.is_active ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-600'
                        }
                      >
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
