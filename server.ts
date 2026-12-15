import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import bcrypt from 'bcryptjs';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import multer from 'multer';

import {
  detectRecurringExpenses,
  detectUnusualSpending,
  monthlySpendingForecast,
} from './server/analytics.ts';
import { categorize } from './server/categorize.ts';
import {
  CATEGORIES,
  evaluateAnomalyDetection,
  evaluateCategorization,
} from './server/researchEvaluation.ts';
import {
  parseStatementFile,
  StatementValidationError,
} from './server/statementParser.ts';
import { ALLOWED_CURRENCIES, store } from './server/store.ts';
import type { CurrencyCode, TransactionRecord, UserRecord } from './server/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// -------------------------------
// Configuration
// -------------------------------
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

const MAX_UPLOAD_SIZE_MB = Math.max(
  1,
  Number.parseInt(process.env.MAX_UPLOAD_SIZE_MB || '10', 10) || 10,
);
const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;
const MAX_UPLOAD_ROWS = Math.max(
  1,
  Number.parseInt(process.env.MAX_UPLOAD_ROWS || '5000', 10) || 5000,
);

const JWT_SECRET_KEY =
  process.env.JWT_SECRET_KEY?.trim() || crypto.randomBytes(32).toString('hex');
const JWT_ALGORITHM = (process.env.JWT_ALGORITHM || 'HS256') as jwt.Algorithm;
const JWT_EXPIRATION_MINUTES = Math.max(
  1,
  Number.parseInt(process.env.JWT_EXPIRATION_MINUTES || '60', 10) || 60,
);

const RESEND_API_KEY = process.env.RESEND_API_KEY?.trim() || '';
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL?.trim() || '';
const PASSWORD_RESET_URL = process.env.PASSWORD_RESET_URL?.trim() || '';

const PASSWORD_RESET_GENERIC_MESSAGE =
  'If an account exists for this email, a password reset link has been sent.';
const PASSWORD_RESET_COOLDOWN_MS = 15 * 60 * 1000;

const ALLOWED_RANGES = new Set(['all', '30d', '90d', 'ytd']);
const ALLOWED_CATEGORIES = new Set<string>(CATEGORIES);
const STRICT_ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Login brute-force protection (M-10): 10 failed attempts per 15-minute sliding window
const LOGIN_RATE_LIMIT_MAX = 10;
const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const failedLoginAttempts = new Map<string, number[]>();

interface AuthenticatedRequest extends Request {
  principal?: UserRecord;
}

// -------------------------------
// Helpers
// -------------------------------
function safeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function normalizeEmail(email: unknown): string | null {
  const normalized = String(email ?? '').trim().toLowerCase();
  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0) return null;
  const domain = normalized.slice(atIndex + 1);
  if (!domain.includes('.')) return null;
  return normalized;
}

function isValidIsoDate(value: string): boolean {
  const match = STRICT_ISO_DATE_RE.exec(value);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() + 1 === m &&
    probe.getUTCDate() === d
  );
}

function formatIsoDate(d: Date): string {
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseValidatedRange(raw: unknown): string | null {
  const value = raw === undefined || raw === null || raw === '' ? 'all' : String(raw).trim();
  return ALLOWED_RANGES.has(value) ? value : null;
}

function getDateFilter(rangeValue: string): string | null {
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  if (rangeValue === '30d') {
    todayUtc.setUTCDate(todayUtc.getUTCDate() - 30);
    return formatIsoDate(todayUtc);
  }
  if (rangeValue === '90d') {
    todayUtc.setUTCDate(todayUtc.getUTCDate() - 90);
    return formatIsoDate(todayUtc);
  }
  if (rangeValue === 'ytd') {
    return `${now.getUTCFullYear()}-01-01`;
  }
  return null;
}

function formatMonthLabel(yearMonth: string): string {
  const [yearStr, monthStr] = yearMonth.split('-');
  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const monthIndex = Number(monthStr) - 1;
  const shortYear = yearStr.slice(-2);
  return `${monthNames[monthIndex] ?? monthStr}-${shortYear}`;
}

function isWeekendIsoDate(isoDate: string): boolean {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

function formatWholeCurrency(value: number, currency: CurrencyCode): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const rounded = Math.round(value).toLocaleString(locale);
  switch (currency) {
    case 'INR':
      return `₹${rounded}`;
    case 'USD':
      return `$${rounded}`;
    case 'EUR':
      return `€${rounded}`;
    case 'GBP':
      return `£${rounded}`;
    default:
      return `${rounded} amount units`;
  }
}

function getClientKey(req: Request, email: string): string {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.ip || 'unknown';
  return `${ip}|${email}`;
}

function checkLoginRateLimit(key: string): { blocked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const recent = (failedLoginAttempts.get(key) ?? []).filter(
    (ts) => now - ts < LOGIN_RATE_LIMIT_WINDOW_MS,
  );
  if (recent.length === 0) {
    failedLoginAttempts.delete(key);
    return { blocked: false, retryAfterSec: 0 };
  }
  failedLoginAttempts.set(key, recent);
  if (recent.length >= LOGIN_RATE_LIMIT_MAX) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((LOGIN_RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    return { blocked: true, retryAfterSec };
  }
  return { blocked: false, retryAfterSec: 0 };
}

function recordFailedLogin(key: string): void {
  const now = Date.now();
  const recent = (failedLoginAttempts.get(key) ?? []).filter(
    (ts) => now - ts < LOGIN_RATE_LIMIT_WINDOW_MS,
  );
  recent.push(now);
  failedLoginAttempts.set(key, recent);
}

function clearFailedLogins(key: string): void {
  failedLoginAttempts.delete(key);
}

function createAccessToken(user: UserRecord): string {
  return jwt.sign(
    {
      sub: String(user.id),
      token_version: user.token_version,
    },
    JWT_SECRET_KEY,
    {
      algorithm: JWT_ALGORITHM,
      expiresIn: `${JWT_EXPIRATION_MINUTES}m`,
    },
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPasswordResetUrl(rawToken: string): string {
  const url = new URL(PASSWORD_RESET_URL);
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  const isSecure =
    url.protocol === 'https:' || (url.protocol === 'http:' && localHosts.has(url.hostname));
  if (!isSecure || !url.host || url.username || url.password) {
    throw new Error('PASSWORD_RESET_URL must be HTTPS, except for local development');
  }
  url.searchParams.set('reset_token', rawToken);
  return url.toString();
}

function markResetTokenUnusedAttemptFailed(tokenHash: string): void {
  const now = Date.now();
  for (const token of store.passwordResetTokens) {
    if (token.token_hash === tokenHash && token.used_at === null) {
      token.used_at = now;
    }
  }
}

async function deliverPasswordResetEmail(
  recipient: string,
  rawToken: string,
  userId: number,
  tokenHash: string,
): Promise<void> {
  if (!RESEND_API_KEY || !RESEND_FROM_EMAIL || !PASSWORD_RESET_URL) {
    markResetTokenUnusedAttemptFailed(tokenHash);
    return;
  }

  try {
    const resetUrl = buildPasswordResetUrl(rawToken);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: RESEND_FROM_EMAIL,
        to: [recipient],
        subject: 'Reset your Expense Intelligence password',
        html:
          '<p>We received a request to reset your password.</p>' +
          `<p><a href="${escapeHtml(resetUrl)}">Reset your password</a></p>` +
          '<p>This link expires in 15 minutes. If you did not request it, you can ignore this email.</p>',
        text:
          'We received a request to reset your password.\n\n' +
          `Reset your password: ${resetUrl}\n\n` +
          'This link expires in 15 minutes. If you did not request it, you can ignore this email.',
      }),
    });
    if (!response.ok) {
      markResetTokenUnusedAttemptFailed(tokenHash);
      return;
    }
    const now = Date.now();
    for (const token of store.passwordResetTokens) {
      if (token.user_id === userId && token.token_hash !== tokenHash && token.used_at === null) {
        token.used_at = now;
      }
    }
  } catch {
    markResetTokenUnusedAttemptFailed(tokenHash);
  }
}

let cachedResearchEvaluation: ReturnType<typeof computeResearchEvaluation> | null = null;
function computeResearchEvaluation() {
  return {
    categorization: evaluateCategorization(categorize),
    anomaly_detection: evaluateAnomalyDetection(),
    data_scope: 'Synthetic evaluation examples only; no user transactions are scored.',
  };
}
function getResearchEvaluationPayload() {
  if (!cachedResearchEvaluation) {
    cachedResearchEvaluation = computeResearchEvaluation();
  }
  return cachedResearchEvaluation;
}

function buildInsights(filteredRows: TransactionRecord[], currency: CurrencyCode): string[] {
  let totalIncome = 0;
  let totalExpense = 0;
  const categoryTotals = new Map<string, number>();
  const descriptionTotals = new Map<string, number>();
  const monthlyExpenses = new Map<string, number>();
  let weekendExpense = 0;
  let largest: TransactionRecord | null = null;

  for (const row of filteredRows) {
    const amount = safeNumber(row.amount);
    if (amount > 0) {
      totalIncome += amount;
    } else if (amount < 0) {
      const expense = Math.abs(amount);
      totalExpense += expense;
      categoryTotals.set(row.category, (categoryTotals.get(row.category) ?? 0) + expense);
      descriptionTotals.set(row.description, (descriptionTotals.get(row.description) ?? 0) + expense);
      const ym = row.date.slice(0, 7);
      monthlyExpenses.set(ym, (monthlyExpenses.get(ym) ?? 0) + expense);
      if (isWeekendIsoDate(row.date)) {
        weekendExpense += expense;
      }
      if (!largest || expense > Math.abs(largest.amount)) {
        largest = row;
      }
    }
  }

  const insights: string[] = [];
  if (totalIncome > 0) {
    const savings = totalIncome - totalExpense;
    const ratio = (savings / totalIncome) * 100;
    if (savings >= 0) {
      insights.push(
        `You saved ${formatWholeCurrency(savings, currency)} this period (${ratio.toFixed(1)}% of income)`,
      );
    } else {
      insights.push(
        `Warning: Overspent by ${formatWholeCurrency(Math.abs(savings), currency)}`,
      );
    }
    if ((totalExpense / totalIncome) * 100 > 80) {
      insights.push('Warning: You are spending more than 80% of income');
    }
  }

  if (categoryTotals.size > 0) {
    const [topCat, topAmount] = Array.from(categoryTotals.entries()).sort((a, b) => b[1] - a[1])[0];
    insights.push(
      `Highest expense category is ${topCat} (${formatWholeCurrency(topAmount, currency)})`,
    );
  }

  if (descriptionTotals.size > 0) {
    const topMerchants = Array.from(descriptionTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);
    insights.push(`Top spending merchants: ${topMerchants.join(', ')}`);
  }

  if (largest) {
    insights.push(
      `Largest single expense: ${largest.description} (${formatWholeCurrency(Math.abs(largest.amount), currency)})`,
    );
  }

  if (totalExpense > 0 && (weekendExpense / totalExpense) * 100 > 35) {
    insights.push(
      `Weekend spending is high (${((weekendExpense / totalExpense) * 100).toFixed(1)}% of expenses)`,
    );
  }

  if (monthlyExpenses.size > 0) {
    const sumMonths = Array.from(monthlyExpenses.values()).reduce((a, b) => a + b, 0);
    const avgMonth = sumMonths / monthlyExpenses.size;
    if (avgMonth > 0) {
      insights.push(`Average monthly spend: ${formatWholeCurrency(avgMonth, currency)}`);
    }
  }

  if (insights.length === 0) {
    insights.push('No insights available for selected period');
  }

  return insights;
}

function buildBudgetSummary(userId: number, allRows: TransactionRecord[]) {
  const budgetsMap = store.getUserBudgets(userId);
  // Measure budgets against the latest active month present in the ledger (or current UTC month if empty)
  const now = new Date();
  const fallbackMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  let activeMonth = fallbackMonth;
  for (const row of allRows) {
    const ym = row.date.slice(0, 7);
    if (ym > activeMonth || activeMonth === fallbackMonth) {
      if (allRows.length > 0 && activeMonth === fallbackMonth) {
        activeMonth = ym;
      } else if (ym > activeMonth) {
        activeMonth = ym;
      }
    }
  }

  const spentByCategory = new Map<string, number>();
  for (const row of allRows) {
    if (row.amount < 0 && row.date.slice(0, 7) === activeMonth) {
      spentByCategory.set(
        row.category,
        (spentByCategory.get(row.category) ?? 0) + Math.abs(row.amount),
      );
    }
  }

  const items = Array.from(budgetsMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([category, limit]) => {
      const spent = Math.round((spentByCategory.get(category) ?? 0) * 100) / 100;
      const percent = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0;
      return {
        category,
        limit,
        spent,
        remaining: Math.round((limit - spent) * 100) / 100,
        percent_used: percent,
        over_budget: spent > limit,
      };
    });

  return {
    active_month: activeMonth,
    items,
  };
}

function buildDashboardOverview(
  user: UserRecord,
  allRows: TransactionRecord[],
  rangeValue: string,
) {
  const sortedRows = [...allRows].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : b.id - a.id;
  });

  const startDate = getDateFilter(rangeValue);
  const filteredRows = startDate
    ? sortedRows.filter((row) => row.date >= startDate)
    : sortedRows;

  let total = 0;
  let totalExpense = 0;
  let totalIncome = 0;
  let weekdayExpense = 0;
  let weekendExpense = 0;

  const categoryTotals = new Map<string, number>();
  const monthlyTotals = new Map<string, number>();
  const monthlyIncome = new Map<string, number>();
  const monthlyExpenses = new Map<string, number>();

  for (const row of filteredRows) {
    const amount = safeNumber(row.amount);
    total += amount;
    const ym = row.date.slice(0, 7);
    monthlyTotals.set(ym, (monthlyTotals.get(ym) ?? 0) + amount);

    if (amount > 0) {
      totalIncome += amount;
      monthlyIncome.set(ym, (monthlyIncome.get(ym) ?? 0) + amount);
    } else if (amount < 0) {
      const expense = Math.abs(amount);
      totalExpense += expense;
      categoryTotals.set(row.category, (categoryTotals.get(row.category) ?? 0) + expense);
      monthlyExpenses.set(ym, (monthlyExpenses.get(ym) ?? 0) + expense);
      if (isWeekendIsoDate(row.date)) {
        weekendExpense += expense;
      } else {
        weekdayExpense += expense;
      }
    }
  }

  const summary = {
    total,
    total_expense: totalExpense,
    total_income: totalIncome,
    savings_percent: totalIncome > 0 ? Math.round((total / totalIncome) * 1000) / 10 : 0,
  };

  const categories = Array.from(categoryTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount]) => ({ category, total: amount }));

  const trend = Array.from(monthlyTotals.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ym, amount]) => ({
      month: formatMonthLabel(ym),
      total: amount,
      income: monthlyIncome.get(ym) ?? 0,
      expenses: monthlyExpenses.get(ym) ?? 0,
    }));

  const insights = buildInsights(filteredRows, user.currency);

  const transactionRows = sortedRows.map((row) => ({
    id: row.id,
    date: row.date,
    description: row.description,
    amount: safeNumber(row.amount),
    category: row.category,
  }));

  const availableCategories = Array.from(
    new Set(sortedRows.map((row) => row.category || 'Others')),
  ).sort();

  const expenseRowsForForecast = sortedRows
    .filter((row) => row.amount < 0)
    .map((row) => [row.date, row.amount] as [string, number]);

  const expenseRowsFull = sortedRows
    .filter((row) => row.amount < 0)
    .map((row) => [row.date, row.description, row.category, row.amount] as [string, string, string, number]);

  const forecast = monthlySpendingForecast(expenseRowsForForecast);
  const anomalies = detectUnusualSpending(expenseRowsFull);
  const recurringExpenses = detectRecurringExpenses(expenseRowsFull);
  const budgets = buildBudgetSummary(user.id, sortedRows);

  return {
    currency: user.currency,
    summary,
    spending_split: {
      weekday_expense: Math.round(weekdayExpense * 100) / 100,
      weekend_expense: Math.round(weekendExpense * 100) / 100,
      weekend_percent:
        totalExpense > 0 ? Math.round((weekendExpense / totalExpense) * 1000) / 10 : 0,
    },
    categories,
    trend,
    insights: { insights },
    transactions: transactionRows.slice(0, 10),
    transactions_total: transactionRows.length,
    uncategorized_count: sortedRows.filter((row) => row.category === 'Others').length,
    available_categories: availableCategories,
    all_categories: [...CATEGORIES],
    forecast,
    anomalies,
    budgets,
    recurring_expenses: recurringExpenses,
    research_evaluation: getResearchEvaluationPayload(),
  };
}

// -------------------------------
// Auth Middleware
// -------------------------------
function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.toLowerCase().startsWith('bearer ')) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    res.status(401).json({ detail: 'Bearer authentication is required' });
    return;
  }

  const token = header.slice(7).trim();
  try {
    const decoded = jwt.verify(token, JWT_SECRET_KEY, {
      algorithms: [JWT_ALGORITHM],
    }) as jwt.JwtPayload;

    const sub = decoded.sub;
    const tokenVersion = decoded.token_version;

    if (
      typeof sub !== 'string' ||
      !/^\d+$/.test(sub) ||
      typeof tokenVersion !== 'number' ||
      !Number.isInteger(tokenVersion) ||
      tokenVersion < 0
    ) {
      res.status(401).json({ detail: 'Invalid authentication token' });
      return;
    }

    const user = store.findUserById(Number(sub));
    if (!user) {
      res.status(401).json({ detail: 'Invalid authentication token' });
      return;
    }
    if (tokenVersion !== user.token_version) {
      res.status(401).json({ detail: 'Authentication token has been invalidated' });
      return;
    }
    if (!user.is_active) {
      res.status(401).json({ detail: 'Account is inactive' });
      return;
    }
    if (user.role !== 'user' && user.role !== 'admin') {
      res.status(401).json({ detail: 'Account role is invalid' });
      return;
    }

    req.principal = user;
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      res.status(401).json({ detail: 'Authentication token has expired' });
      return;
    }
    res.status(401).json({ detail: 'Invalid authentication token' });
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.principal || req.principal.role !== 'admin') {
    res.status(403).json({ detail: 'Administrator access is required' });
    return;
  }
  next();
}

// -------------------------------
// Express App & API Router
// -------------------------------
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES + 1024 },
});

const api = express.Router();

api.get('/health', (_req, res) => {
  res.json({
    status: 'Expense Intelligence API Running',
    limits: {
      max_upload_size_mb: MAX_UPLOAD_SIZE_MB,
      max_upload_rows: MAX_UPLOAD_ROWS,
    },
  });
});

// Auth Endpoints
api.post('/signup', async (req, res) => {
  const body = req.body ?? {};
  const allowedKeys = new Set(['name', 'email', 'password']);
  const extraKeys = Object.keys(body).filter((k) => !allowedKeys.has(k));
  if (extraKeys.length > 0) {
    res.status(422).json({ detail: `Unexpected field(s): ${extraKeys.join(', ')}` });
    return;
  }

  const name = String(body.name ?? '').trim();
  const email = normalizeEmail(body.email);
  const password = String(body.password ?? '');

  if (!email) {
    res.status(400).json({ detail: 'A valid email address is required' });
    return;
  }
  if (name.length < 2) {
    res.status(400).json({ detail: 'Name must be at least 2 character(s)' });
    return;
  }
  if (password.trim().length < 6) {
    res.status(400).json({ detail: 'Password must be at least 6 character(s)' });
    return;
  }

  if (store.findUserByEmail(email)) {
    res.status(409).json({ detail: 'Email already registered' });
    return;
  }

  const hashed = await bcrypt.hash(password, 10);
  const user = store.createUser(name, email, hashed, 'user');
  res.json({ status: 'success', user_id: user.id });
});

api.post('/login', async (req, res) => {
  const body = req.body ?? {};
  const email = normalizeEmail(body.email);
  const password = String(body.password ?? '');

  if (!email) {
    res.status(400).json({ detail: 'A valid email address is required' });
    return;
  }
  if (!password.trim()) {
    res.status(400).json({ detail: 'Password must be at least 1 character(s)' });
    return;
  }

  const rateKey = getClientKey(req, email);
  const limitStatus = checkLoginRateLimit(rateKey);
  if (limitStatus.blocked) {
    res.setHeader('Retry-After', String(limitStatus.retryAfterSec));
    res.status(429).json({
      detail: `Too many failed sign-in attempts. Please wait ${limitStatus.retryAfterSec} seconds and try again.`,
    });
    return;
  }

  const user = store.findUserByEmail(email);
  if (!user || !user.is_active) {
    recordFailedLogin(rateKey);
    res.status(401).json({ detail: 'Invalid email or password' });
    return;
  }

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    recordFailedLogin(rateKey);
    res.status(401).json({ detail: 'Invalid email or password' });
    return;
  }

  clearFailedLogins(rateKey);
  const accessToken = createAccessToken(user);
  res.json({
    status: 'success',
    user_id: user.id,
    name: user.name,
    currency: user.currency,
    access_token: accessToken,
  });
});

api.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.principal!;
  user.token_version += 1;
  store.save();
  res.json({ message: 'Logged out; server-side sessions have been revoked.' });
});

api.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.principal!;
  res.json({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    is_active: user.is_active,
    currency: user.currency,
  });
});

api.patch('/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
  const rawCurrency = String(req.body?.currency ?? '').trim().toUpperCase() as CurrencyCode;
  if (!ALLOWED_CURRENCIES.has(rawCurrency)) {
    res.status(400).json({
      detail: `Unsupported currency. Choose one of: ${Array.from(ALLOWED_CURRENCIES).join(', ')}.`,
    });
    return;
  }
  const user = req.principal!;
  user.currency = rawCurrency;
  store.save();
  res.json({
    status: 'success',
    currency: user.currency,
  });
});

// Password Reset
api.post('/forgot-password', (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) {
    res.status(400).json({ detail: 'A valid email address is required' });
    return;
  }

  const user = store.findUserByEmail(email);
  if (!user) {
    res.json({ message: PASSWORD_RESET_GENERIC_MESSAGE });
    return;
  }

  const now = Date.now();
  const hasRecent = store.passwordResetTokens.some(
    (t) =>
      t.user_id === user.id &&
      (t.created_at > now - PASSWORD_RESET_COOLDOWN_MS ||
        (t.used_at === null && t.expires_at > now)),
  );
  if (hasRecent) {
    res.json({ message: PASSWORD_RESET_GENERIC_MESSAGE });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf-8').digest('hex');
  store.createResetToken(user.id, tokenHash, now + 15 * 60 * 1000);

  void deliverPasswordResetEmail(email, rawToken, user.id, tokenHash);
  res.json({ message: PASSWORD_RESET_GENERIC_MESSAGE });
});

api.post('/reset-password', async (req, res) => {
  const rawToken = String(req.body?.token ?? '').trim();
  const newPassword = String(req.body?.new_password ?? '');

  if (!rawToken) {
    res.status(400).json({ detail: 'Reset token must be at least 1 character(s)' });
    return;
  }
  if (newPassword.trim().length < 8) {
    res.status(400).json({ detail: 'Password must be at least 8 character(s)' });
    return;
  }

  const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf-8').digest('hex');
  const now = Date.now();
  const tokenRecord = store.passwordResetTokens.find(
    (t) => t.token_hash === tokenHash && t.used_at === null && t.expires_at > now,
  );
  if (!tokenRecord) {
    res.status(400).json({ detail: 'Invalid or expired password reset token' });
    return;
  }

  const user = store.findUserById(tokenRecord.user_id);
  if (!user) {
    res.status(400).json({ detail: 'Invalid or expired password reset token' });
    return;
  }

  tokenRecord.used_at = now;
  user.password_hash = await bcrypt.hash(newPassword, 10);
  user.token_version += 1;
  store.save();

  res.json({ message: 'Password has been reset successfully.' });
});

// Admin Portal Endpoints
api.get('/admin/overview', requireAuth, requireAdmin, (_req, res) => {
  let totalUsers = 0;
  let activeUsers = 0;
  let inactiveUsers = 0;
  let adminUsers = 0;

  for (const user of store.users.values()) {
    totalUsers += 1;
    if (user.is_active) activeUsers += 1;
    else inactiveUsers += 1;
    if (user.role === 'admin') adminUsers += 1;
  }

  res.json({
    total_users: totalUsers,
    active_users: activeUsers,
    inactive_users: inactiveUsers,
    admin_users: adminUsers,
    total_transactions: store.getTotalTransactionsCount(),
  });
});

api.get('/admin/users', requireAuth, requireAdmin, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const rawLimit = Number.parseInt(String(req.query.limit ?? '50'), 10);
  const rawOffset = Number.parseInt(String(req.query.offset ?? '0'), 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

  let users = Array.from(store.users.values()).sort((a, b) => a.id - b.id);
  if (search) {
    users = users.filter(
      (u) => u.name.toLowerCase().includes(search) || u.email.toLowerCase().includes(search),
    );
  }
  const total = users.length;
  const page = users.slice(offset, offset + limit).map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    is_active: u.is_active,
    currency: u.currency,
    transaction_count: store.getUserTransactions(u.id).length,
  }));

  res.json({ users: page, total, limit, offset });
});

api.patch('/admin/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const rawIdParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!rawIdParam || !/^\d+$/.test(rawIdParam)) {
    res.status(400).json({ detail: 'Invalid user id' });
    return;
  }
  const targetId = Number(rawIdParam);
  const target = store.findUserById(targetId);
  if (!target) {
    res.status(404).json({ detail: 'User not found' });
    return;
  }

  if (target.id === req.principal!.id) {
    res.status(400).json({ detail: 'You cannot change your own admin role or deactivate your own account.' });
    return;
  }

  const nextRole = req.body?.role;
  const nextActive = req.body?.is_active;

  if (nextRole !== undefined && nextRole !== 'user' && nextRole !== 'admin') {
    res.status(400).json({ detail: 'Role must be "user" or "admin".' });
    return;
  }
  if (nextActive !== undefined && typeof nextActive !== 'boolean') {
    res.status(400).json({ detail: 'is_active must be a boolean.' });
    return;
  }
  if (nextRole === undefined && nextActive === undefined) {
    res.status(400).json({ detail: 'Provide role or is_active to update.' });
    return;
  }

  if (nextRole === 'user' || nextRole === 'admin') {
    target.role = nextRole;
  }
  if (typeof nextActive === 'boolean') {
    if (target.is_active && !nextActive) {
      target.token_version += 1;
    }
    target.is_active = nextActive;
  }

  store.save();
  res.json({
    id: target.id,
    name: target.name,
    email: target.email,
    role: target.role,
    is_active: target.is_active,
    currency: target.currency,
    transaction_count: store.getUserTransactions(target.id).length,
  });
});

// Statement Upload (Append with Duplicate Detection or Replace All)
api.post('/upload', requireAuth, (req: AuthenticatedRequest, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ detail: 'File exceeds the configured upload size limit' });
        return;
      }
      res.status(400).json({ detail: 'File upload failed' });
      return;
    }

    const rawMode = String(req.body?.mode ?? req.query.mode ?? 'replace').trim().toLowerCase();
    if (rawMode !== 'replace' && rawMode !== 'append') {
      res.status(400).json({ detail: 'Invalid import mode. Use "append" or "replace".' });
      return;
    }

    const file = req.file;
    if (!file || !file.originalname) {
      res.status(400).json({ detail: 'Uploaded file must have a name' });
      return;
    }
    if (file.buffer.length > MAX_UPLOAD_SIZE_BYTES) {
      res.status(413).json({ detail: 'File exceeds the configured upload size limit' });
      return;
    }

    const userId = req.principal!.id;
    const pdfPassword = typeof req.body?.password === 'string' && req.body.password.trim()
      ? req.body.password.trim()
      : undefined;

    try {
      const parsed = await parseStatementFile(file.buffer, file.originalname, MAX_UPLOAD_ROWS, {
        password: pdfPassword,
      });
      let parsedRecords = parsed.records;
      const rowsSkipped = parsed.rowsSkipped;
      const preview = parsed.preview;

      // Apply any merchant categories this user previously taught the app
      parsedRecords = parsedRecords.map((record) => {
        if (record.category === 'Others') {
          const learned = store.getLearnedCategory(userId, record.description);
          if (learned && ALLOWED_CATEGORIES.has(learned)) {
            return { ...record, category: learned };
          }
        }
        return record;
      });

      if (rawMode === 'append') {
        const { added, duplicatesSkipped } = store.appendUserTransactions(userId, parsedRecords);
        const uncategorizedCount = added.filter((r) => r.category === 'Others').length;
        res.json({
          status: 'success',
          mode: 'append',
          rows_loaded: added.length,
          rows_skipped: rowsSkipped,
          duplicates_skipped: duplicatesSkipped,
          uncategorized_count: uncategorizedCount,
          total_transactions: store.getUserTransactions(userId).length,
          detected_bank: parsed.detectedBank,
          detected_format: parsed.detectedFormat,
          preview,
        });
        return;
      }

      store.replaceUserTransactions(userId, parsedRecords);
      const uncategorizedCount = parsedRecords.filter((r) => r.category === 'Others').length;
      res.json({
        status: 'success',
        mode: 'replace',
        rows_loaded: parsedRecords.length,
        rows_skipped: rowsSkipped,
        duplicates_skipped: 0,
        uncategorized_count: uncategorizedCount,
        total_transactions: parsedRecords.length,
        detected_bank: parsed.detectedBank,
        detected_format: parsed.detectedFormat,
        preview,
      });
    } catch (err) {
      if (err instanceof StatementValidationError) {
        res.status(err.statusCode).json({ detail: err.message, code: err.code });
        return;
      }
      res.status(500).json({ detail: 'Internal server error' });
    }
  });
});

// Single-transaction CRUD (Manual entry, Inline category override, Delete single)
api.post('/transactions', requireAuth, (req: AuthenticatedRequest, res) => {
  const dateStr = String(req.body?.date ?? '').trim();
  const description = String(req.body?.description ?? '').trim();
  const rawAmount = Number(req.body?.amount);
  const rawCategory = req.body?.category ? String(req.body.category).trim() : '';

  if (!isValidIsoDate(dateStr)) {
    res.status(400).json({ detail: 'A valid date (YYYY-MM-DD) is required' });
    return;
  }
  if (!description || description.length > 200) {
    res.status(400).json({ detail: 'Description must be between 1 and 200 characters' });
    return;
  }
  if (!Number.isFinite(rawAmount) || rawAmount === 0) {
    res.status(400).json({ detail: 'A non-zero numeric amount is required' });
    return;
  }
  if (rawCategory && !ALLOWED_CATEGORIES.has(rawCategory)) {
    res.status(400).json({ detail: 'Selected category is not supported' });
    return;
  }

  const category = rawCategory || categorize(description);
  const created = store.addSingleTransaction(req.principal!.id, {
    date: dateStr,
    description,
    amount: Math.round(rawAmount * 100) / 100,
    category,
  });

  res.status(201).json({
    id: created.id,
    date: created.date,
    description: created.description,
    amount: created.amount,
    category: created.category,
  });
});

api.patch('/transactions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!rawId || !/^\d+$/.test(rawId)) {
    res.status(400).json({ detail: 'Invalid transaction ID' });
    return;
  }
  const transactionId = Number.parseInt(rawId, 10);
  if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
    res.status(400).json({ detail: 'Invalid transaction ID' });
    return;
  }

  const category = String(req.body?.category ?? '').trim();
  if (!ALLOWED_CATEGORIES.has(category)) {
    res.status(400).json({ detail: 'Selected category is not supported' });
    return;
  }

  const result = store.updateTransactionCategory(req.principal!.id, transactionId, category);
  if (!result) {
    res.status(404).json({ detail: 'Transaction not found' });
    return;
  }

  res.json({
    id: result.transaction.id,
    date: result.transaction.date,
    description: result.transaction.description,
    amount: result.transaction.amount,
    category: result.transaction.category,
    updated_count: result.updatedCount,
    learned_merchant: result.learnedMerchant,
  });
});

api.delete('/transactions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!rawId || !/^\d+$/.test(rawId)) {
    res.status(400).json({ detail: 'Invalid transaction ID' });
    return;
  }
  const transactionId = Number.parseInt(rawId, 10);
  if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
    res.status(400).json({ detail: 'Invalid transaction ID' });
    return;
  }

  const removed = store.deleteSingleTransaction(req.principal!.id, transactionId);
  if (!removed) {
    res.status(404).json({ detail: 'Transaction not found' });
    return;
  }

  res.json({ message: 'Transaction deleted' });
});

// Budgets Endpoints
api.get('/budgets', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.principal!;
  res.json(buildBudgetSummary(user.id, store.getUserTransactions(user.id)));
});

api.put('/budgets', requireAuth, (req: AuthenticatedRequest, res) => {
  const category = String(req.body?.category ?? '').trim();
  if (!ALLOWED_CATEGORIES.has(category) || category === 'Income') {
    res.status(400).json({ detail: 'Choose a valid expense category for a budget' });
    return;
  }

  const rawLimit = req.body?.limit;
  if (rawLimit === null || rawLimit === '' || rawLimit === 0) {
    store.setUserBudget(req.principal!.id, category, null);
  } else {
    const num = Number(rawLimit);
    if (!Number.isFinite(num) || num < 0) {
      res.status(400).json({ detail: 'Budget limit must be a positive number' });
      return;
    }
    store.setUserBudget(req.principal!.id, category, num);
  }

  res.json(buildBudgetSummary(req.principal!.id, store.getUserTransactions(req.principal!.id)));
});

// Data Management (H-1: Password confirmation required for account deletion)
api.delete('/delete-transactions', requireAuth, (req: AuthenticatedRequest, res) => {
  store.deleteUserTransactions(req.principal!.id);
  res.json({ message: 'Transactions deleted successfully' });
});

api.delete('/delete-account', requireAuth, async (req: AuthenticatedRequest, res) => {
  const password = String(req.body?.password ?? '');
  if (!password.trim()) {
    res.status(400).json({ detail: 'Current password is required to permanently delete your account' });
    return;
  }

  const user = req.principal!;
  const matches = await bcrypt.compare(password, user.password_hash);
  if (!matches) {
    res.status(401).json({ detail: 'Incorrect password; account was not deleted' });
    return;
  }

  store.deleteUser(user.id);
  res.json({ message: 'Account deleted successfully' });
});

// Analytics & Dashboard Endpoints (M-2: Strict range validation)
api.get('/summary', requireAuth, (req: AuthenticatedRequest, res) => {
  const range = parseValidatedRange(req.query.range);
  if (!range) {
    res.status(400).json({ detail: 'Invalid range. Must be one of: all, 30d, 90d, ytd.' });
    return;
  }
  const overview = buildDashboardOverview(
    req.principal!,
    store.getUserTransactions(req.principal!.id),
    range,
  );
  res.json(overview.summary);
});

api.get('/transactions', requireAuth, (req: AuthenticatedRequest, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const dateFrom = typeof req.query.date_from === 'string' ? req.query.date_from.trim() : '';
  const dateTo = typeof req.query.date_to === 'string' ? req.query.date_to.trim() : '';

  if (dateFrom && !isValidIsoDate(dateFrom)) {
    res.status(400).json({ detail: 'Invalid date_from format; expected YYYY-MM-DD' });
    return;
  }
  if (dateTo && !isValidIsoDate(dateTo)) {
    res.status(400).json({ detail: 'Invalid date_to format; expected YYYY-MM-DD' });
    return;
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    res.status(400).json({ detail: 'Start date must be on or before end date' });
    return;
  }

  let rows = [...store.getUserTransactions(req.principal!.id)];
  if (search) {
    rows = rows.filter((r) => r.description.toLowerCase().includes(search));
  }
  if (category) {
    rows = rows.filter((r) => r.category === category);
  }
  if (dateFrom) {
    rows = rows.filter((r) => r.date >= dateFrom);
  }
  if (dateTo) {
    rows = rows.filter((r) => r.date <= dateTo);
  }

  rows.sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : b.id - a.id;
  });

  const limitParam =
    req.query.limit !== undefined ? Number.parseInt(String(req.query.limit), 10) : null;
  const offsetParam =
    req.query.offset !== undefined ? Number.parseInt(String(req.query.offset), 10) : 0;
  const offset = Number.isFinite(offsetParam) && offsetParam >= 0 ? offsetParam : 0;

  let resultRows = rows;
  if (limitParam !== null && Number.isFinite(limitParam) && limitParam >= 1) {
    const limit = Math.min(1000, limitParam);
    const sliced = rows.slice(offset, offset + limit + 1);
    const hasMore = sliced.length > limit;
    resultRows = sliced.slice(0, limit);
    res.setHeader('X-Has-More', hasMore ? 'true' : 'false');
  }

  res.json(
    resultRows.map((r) => ({
      id: r.id,
      date: r.date,
      description: r.description,
      amount: r.amount,
      category: r.category,
    })),
  );
});

api.get('/category-breakdown', requireAuth, (req: AuthenticatedRequest, res) => {
  const range = parseValidatedRange(req.query.range);
  if (!range) {
    res.status(400).json({ detail: 'Invalid range. Must be one of: all, 30d, 90d, ytd.' });
    return;
  }
  const overview = buildDashboardOverview(
    req.principal!,
    store.getUserTransactions(req.principal!.id),
    range,
  );
  res.json(overview.categories);
});

api.get('/monthly-trend', requireAuth, (req: AuthenticatedRequest, res) => {
  const range = parseValidatedRange(req.query.range);
  if (!range) {
    res.status(400).json({ detail: 'Invalid range. Must be one of: all, 30d, 90d, ytd.' });
    return;
  }
  const overview = buildDashboardOverview(
    req.principal!,
    store.getUserTransactions(req.principal!.id),
    range,
  );
  res.json(overview.trend.map((t) => ({ month: t.month, total: t.total })));
});

api.get('/insights', requireAuth, (req: AuthenticatedRequest, res) => {
  const range = parseValidatedRange(req.query.range);
  if (!range) {
    res.status(400).json({ detail: 'Invalid range. Must be one of: all, 30d, 90d, ytd.' });
    return;
  }
  const overview = buildDashboardOverview(
    req.principal!,
    store.getUserTransactions(req.principal!.id),
    range,
  );
  res.json(overview.insights);
});

api.get('/dashboard-overview', requireAuth, (req: AuthenticatedRequest, res) => {
  const range = parseValidatedRange(req.query.range);
  if (!range) {
    res.status(400).json({ detail: 'Invalid range. Must be one of: all, 30d, 90d, ytd.' });
    return;
  }
  const overview = buildDashboardOverview(
    req.principal!,
    store.getUserTransactions(req.principal!.id),
    range,
  );
  res.json(overview);
});

api.get('/forecast', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = store
    .getUserTransactions(req.principal!.id)
    .filter((r) => r.amount < 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => [r.date, r.amount] as [string, number]);
  res.json(monthlySpendingForecast(rows));
});

api.get('/anomalies', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = store
    .getUserTransactions(req.principal!.id)
    .filter((r) => r.amount < 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => [r.date, r.description, r.category, r.amount] as [string, string, string, number]);
  res.json(detectUnusualSpending(rows));
});

api.get('/research-evaluation', requireAuth, (_req, res) => {
  res.json(getResearchEvaluationPayload());
});

app.use('/api', api);

async function ensureDemoUserSeeded() {
  const demoEmail = 'alex.demo@example.com';
  if (store.findUserByEmail(demoEmail)) return;

  const passwordHash = await bcrypt.hash('DemoPass123!', 10);
  const user = store.createUser('Alex Morgan', demoEmail, passwordHash, 'user');
  user.currency = 'INR';

  const rawRows: Array<[string, string, number]> = [
    ['2025-01-01', 'Monthly Salary Deposit', 5200.0],
    ['2025-01-03', 'City Rent Payment', -1450.0],
    ['2025-01-05', 'Freshmart Grocery Store', -142.3],
    ['2025-01-07', 'Netflix Subscription', -15.99],
    ['2025-01-10', 'Spotify Subscription', -10.99],
    ['2025-01-12', 'Metro Electric Utility', -92.4],
    ['2025-01-18', 'Downtown Coffee Bistro', -28.5],
    ['2025-01-24', 'Uber City Ride', -31.2],
    ['2025-02-01', 'Monthly Salary Deposit', 5200.0],
    ['2025-02-03', 'City Rent Payment', -1450.0],
    ['2025-02-06', 'Freshmart Grocery Store', -158.8],
    ['2025-02-07', 'Netflix Subscription', -15.99],
    ['2025-02-10', 'Spotify Subscription', -10.99],
    ['2025-02-12', 'Metro Electric Utility', -88.1],
    ['2025-02-15', 'Harbor Sushi Dinner', -64.0],
    ['2025-02-21', 'Uber Airport Ride', -42.5],
    ['2025-03-01', 'Monthly Salary Deposit', 5200.0],
    ['2025-03-03', 'City Rent Payment', -1450.0],
    ['2025-03-05', 'Freshmart Grocery Store', -135.4],
    ['2025-03-07', 'Netflix Subscription', -15.99],
    ['2025-03-10', 'Spotify Subscription', -10.99],
    ['2025-03-12', 'Metro Electric Utility', -95.0],
    ['2025-03-16', 'Freshmart Grocery Store', -149.2],
    ['2025-03-22', 'Downtown Coffee Bistro', -34.8],
    ['2025-04-01', 'Monthly Salary Deposit', 5200.0],
    ['2025-04-03', 'City Rent Payment', -1450.0],
    ['2025-04-05', 'Freshmart Grocery Store', -148.9],
    ['2025-04-07', 'Netflix Subscription', -15.99],
    ['2025-04-10', 'Spotify Subscription', -10.99],
    ['2025-04-12', 'Metro Electric Utility', -90.75],
    ['2025-04-19', 'Freshmart Grocery Store', -161.1],
    ['2025-04-26', 'Weekend Cinema Tickets', -44.0],
    ['2025-05-01', 'Monthly Salary Deposit', 5200.0],
    ['2025-05-03', 'City Rent Payment', -1450.0],
    ['2025-05-05', 'Freshmart Grocery Store', -152.6],
    ['2025-05-07', 'Netflix Subscription', -15.99],
    ['2025-05-10', 'Spotify Subscription', -10.99],
    ['2025-05-12', 'Metro Electric Utility', -91.2],
    ['2025-05-17', 'Freshmart Grocery Store', -590.0],
    ['2025-05-24', 'Harbor Sushi Dinner', -78.5],
  ];

  store.replaceUserTransactions(
    user.id,
    rawRows.map(([date, description, amount]) => ({
      date,
      description,
      amount,
      category: categorize(description),
    })),
  );
  store.setUserBudget(user.id, 'Groceries', 600);
  store.setUserBudget(user.id, 'Food', 150);
  store.setUserBudget(user.id, 'Utilities', 120);
  store.save();
}

async function ensureAdminUserSeeded() {
  const adminEmail = 'admin@example.com';
  if (store.findUserByEmail(adminEmail)) return;

  const passwordHash = await bcrypt.hash('AdminPass123!', 10);
  const admin = store.createUser('Platform Admin', adminEmail, passwordHash, 'admin');
  admin.currency = 'INR';
  store.save();
}

// -------------------------------
// Frontend Serving (Vite Dev Middleware or Static Dist)
// -------------------------------
async function startServer() {
  await ensureDemoUserSeeded();
  await ensureAdminUserSeeded();

  const distPath = path.resolve(__dirname, 'dist');
  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProduction) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Expense Intelligence Platform listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
