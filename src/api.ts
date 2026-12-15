import type { CurrencyCode } from './types';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function parseErrorDetail(
  response: Response,
  fallback: string,
): Promise<{ detail: string; code?: string }> {
  try {
    const data = (await response.json()) as { detail?: string; message?: string; code?: string };
    return { detail: data.detail || data.message || fallback, code: data.code };
  } catch {
    return { detail: fallback };
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    formData?: FormData;
    params?: Record<string, string | number | undefined | null>;
  } = {},
): Promise<{ data: T; headers: Headers }> {
  const url = new URL(`/api/${path.replace(/^\/+/, '')}`, window.location.origin);
  if (options.params) {
    for (const [key, value] of Object.entries(options.params)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const response = await fetch(url.toString(), {
    method: options.method || 'GET',
    headers,
    body,
  });

  if (!response.ok) {
    const { detail, code } = await parseErrorDetail(response, `Request failed (${response.status})`);
    throw new ApiError(response.status, detail, code);
  }

  const data = (await response.json()) as T;
  return { data, headers: response.headers };
}

export const CURRENCY_OPTIONS: ReadonlyArray<{
  code: CurrencyCode;
  label: string;
  symbol: string;
}> = [
  { code: 'INR', label: 'Indian Rupee (₹)', symbol: '₹' },
  { code: 'USD', label: 'US Dollar ($)', symbol: '$' },
  { code: 'EUR', label: 'Euro (€)', symbol: '€' },
  { code: 'GBP', label: 'British Pound (£)', symbol: '£' },
  { code: 'UNITS', label: 'Imported units (unspecified)', symbol: 'units' },
];

export function currencyLabel(currency: CurrencyCode): string {
  switch (currency) {
    case 'INR':
      return 'INR (₹)';
    case 'USD':
      return 'USD ($)';
    case 'EUR':
      return 'EUR (€)';
    case 'GBP':
      return 'GBP (£)';
    default:
      return 'imported units';
  }
}

const CATEGORY_EMOJI_MAP: Record<string, string> = {
  Income: '💼',
  Rent: '🏠',
  Food: '🍽️',
  Groceries: '🛒',
  Transport: '🚗',
  Fuel: '⛽',
  Utilities: '⚡',
  Healthcare: '🏥',
  Insurance: '🛡️',
  Investments: '📈',
  Subscriptions: '🔁',
  Shopping: '🛍️',
  'EMI & Loans': '🏦',
  'Credit Card Payment': '💳',
  'Cash Withdrawal': '💵',
  Vehicle: '🚘',
  Transfers: '🔄',
  'Bank Charges': '🏛️',
  Others: '📦',
};

export function categoryEmoji(category: string): string {
  return CATEGORY_EMOJI_MAP[category] ?? '🏷️';
}

export function formatAmount(
  value: number | null | undefined,
  currency: CurrencyCode = 'INR',
): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const absFormatted = Math.abs(safe).toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sign = safe < 0 ? '-' : '';

  switch (currency) {
    case 'INR':
      return `${sign}₹${absFormatted}`;
    case 'USD':
      return `${sign}$${absFormatted}`;
    case 'EUR':
      return `${sign}€${absFormatted}`;
    case 'GBP':
      return `${sign}£${absFormatted}`;
    default:
      return `${sign}${absFormatted} units`;
  }
}

export function formatSignedAmount(
  value: number | null | undefined,
  currency: CurrencyCode = 'INR',
): { text: string; isPositive: boolean } {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = formatAmount(Math.abs(safe), currency);
  if (safe > 0) return { text: `+${formatted}`, isPositive: true };
  if (safe < 0) return { text: `-${formatted}`, isPositive: false };
  return { text: formatted, isPositive: false };
}

export function rowsToCsv(
  rows: Array<Record<string, unknown>>,
  columns: Array<{ key: string; label: string }>,
): string {
  const escapeCell = (val: unknown) => {
    const text = String(val ?? '');
    if (/[",\r\n]/.test(text)) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  };
  const headerLine = columns.map((c) => escapeCell(c.label)).join(',');
  const dataLines = rows.map((row) => columns.map((c) => escapeCell(row[c.key])).join(','));
  return [headerLine, ...dataLines].join('\n');
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
