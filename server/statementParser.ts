import { parse } from 'csv-parse/sync';
import { getDocumentProxy } from 'unpdf';
import * as XLSX from 'xlsx';
import { categorize } from './categorize.ts';

export interface ParsedTransaction {
  date: string;
  description: string;
  amount: number;
  category: string;
}

export type DetectedStatementFormat =
  | 'CSV'
  | 'TSV'
  | 'Excel (.xlsx/.xls)'
  | 'HTML Statement'
  | 'PDF';

export interface ParseStatementResult {
  records: ParsedTransaction[];
  rowsSkipped: number;
  detectedBank: string | null;
  detectedFormat: DetectedStatementFormat;
  preview?: string;
}

export class StatementValidationError extends Error {
  statusCode: number;
  code?: string;
  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const SUPPORTED_INDIAN_BANKS = [
  'State Bank of India (SBI)',
  'Bank of Baroda',
  'Punjab National Bank (PNB)',
  'Union Bank of India',
  'Canara Bank',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'IDFC FIRST Bank',
  'IndusInd Bank',
  'Bandhan Bank',
] as const;

const BANK_PATTERNS: ReadonlyArray<{ name: string; patterns: RegExp[] }> = [
  {
    name: 'State Bank of India (SBI)',
    patterns: [/\bstate\s+bank\s+of\s+india\b/i, /\bsbin0[a-z0-9]{6}\b/i, /\bonlinesbi\b/i, /\bsbi\s+(account|statement|branch|yono)\b/i],
  },
  {
    name: 'Bank of Baroda',
    patterns: [/\bbank\s+of\s+baroda\b/i, /\bbarb0[a-z0-9]{6}\b/i, /\bbobworld\b/i],
  },
  {
    name: 'Punjab National Bank (PNB)',
    patterns: [/\bpunjab\s+national\s+bank\b/i, /\bpunb0[a-z0-9]{6}\b/i, /\bpnb\s+(one|statement|branch|account)\b/i],
  },
  {
    name: 'Union Bank of India',
    patterns: [/\bunion\s+bank\s+of\s+india\b/i, /\bubin0[a-z0-9]{6}\b/i, /\bunion\s+bank\b/i],
  },
  {
    name: 'Canara Bank',
    patterns: [/\bcanara\s+bank\b/i, /\bcnrb0[a-z0-9]{6}\b/i],
  },
  {
    name: 'HDFC Bank',
    patterns: [/\bhdfc\s+bank\b/i, /\bhdfc0[a-z0-9]{6}\b/i],
  },
  {
    name: 'ICICI Bank',
    patterns: [/\bicici\s+bank\b/i, /\bicic0[a-z0-9]{6}\b/i],
  },
  {
    name: 'Axis Bank',
    patterns: [/\baxis\s+bank\b/i, /\butib0[a-z0-9]{6}\b/i],
  },
  {
    name: 'IDFC FIRST Bank',
    patterns: [/\bidfc\s+first\b/i, /\bidfb0[a-z0-9]{6}\b/i, /\bidfc\s+bank\b/i],
  },
  {
    name: 'IndusInd Bank',
    patterns: [/\bindusind\s+bank\b/i, /\bindb0[a-z0-9]{6}\b/i],
  },
  {
    name: 'Bandhan Bank',
    patterns: [/\bbandhan\s+bank\b/i, /\bbdbl0[a-z0-9]{6}\b/i],
  },
];

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const SUMMARY_OR_NON_TXN_RE =
  /^(opening\s+bal(?:ance)?|closing\s+bal(?:ance)?|brought\s+forward|carried\s+forward|bal(?:ance)?\s*(?:b\/f|c\/f|brought|carried)|total|transaction\s+total|grand\s+total|sub\s*total|statement\s+summary|page\s+total|end\s+of\s+statement|summary|dr\s+count|cr\s+count|debits|credits|\*+|-+|=+)$/i;

const CREDIT_CUE_RE =
  /\b(by\s+transfer|by\s+clearing|by\s+cash|by\s+salary|salary|upi\/cr|upi-cr|neft[\s/*-]+cr|imps[\s/*-]+cr|rtgs[\s/*-]+cr|credit\s+interest|int\.?\s*pd|interest\s+paid|interest\s+capitalised|cash\s+dep|refund|reversal|rev-|dividend|cashback|cr\s+transfer|inward)\b/i;

const DEBIT_CUE_RE =
  /\b(to\s+transfer|to\s+clearing|to\s+debit|upi\/dr|upi-dr|neft[\s/*-]+dr|imps[\s/*-]+dr|rtgs[\s/*-]+dr|atm[\s/-]|cash\s+wdl|pos[\s/-]|ecom[\s/-]|billpay|bill\s+pay|nach|ach\s+dr|ecs\s+dr|emi|charge|fee|gst|sms\s+alert|debit\s+card|withdrawal|outward)\b/i;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() + 1 === month &&
    probe.getUTCDate() === day
  );
}

function formatIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function expandTwoDigitYear(yy: number): number {
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}

export function parseFlexibleDate(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // Use UTC components when hours are near midnight UTC, else local
    const y = value.getUTCFullYear();
    const m = value.getUTCMonth() + 1;
    const d = value.getUTCDate();
    if (isValidCalendarDate(y, m, d)) {
      return formatIso(y, m, d);
    }
    return null;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    // Excel serial date (roughly years 1980..2064)
    if (value >= 29221 && value <= 60000) {
      const utcDays = Math.floor(value - 25569);
      const dt = new Date(utcDays * 86400 * 1000);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      if (isValidCalendarDate(y, m, d)) {
        return formatIso(y, m, d);
      }
    }
    return null;
  }

  let raw = String(value)
    .replace(/^\uFEFF/, '')
    .replace(/^['"`]+|['"`]+$/g, '')
    .trim();
  if (!raw) return null;

  // Strip trailing timestamp like "15-01-2025 14:32:10", "15/01/2025 02:30 PM", "2025-01-15T10:20:30Z"
  raw = raw
    .replace(/[T\s]+\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:\s*(?:AM|PM|IST|UTC|Z))?$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 1) ISO: YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (isValidCalendarDate(y, m, d)) return formatIso(y, m, d);
  }

  // 2) Day-first numeric: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(raw);
  if (match) {
    const p1 = Number(match[1]);
    const p2 = Number(match[2]);
    const rawYear = Number(match[3]);
    const y = match[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    if (isValidCalendarDate(y, p2, p1)) {
      return formatIso(y, p2, p1);
    }
    // Fallback for US MM/DD/YYYY when second number > 12
    if (p1 <= 12 && p2 > 12 && isValidCalendarDate(y, p1, p2)) {
      return formatIso(y, p1, p2);
    }
  }

  // 3) Day-MonthName-Year: "15 Jan 2025", "15-Jan-2025", "15/Jan/25", "5-Sept-2025"
  match = /^(\d{1,2})[\s./-]+([A-Za-z]{3,9})[\s.,/-]+(\d{2}|\d{4})$/.exec(raw);
  if (match) {
    const d = Number(match[1]);
    const m = MONTH_MAP[match[2].toLowerCase()];
    const rawYear = Number(match[3]);
    const y = match[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    if (m && isValidCalendarDate(y, m, d)) {
      return formatIso(y, m, d);
    }
  }

  // 4) MonthName Day, Year: "Jan 15, 2025", "January 5 2025"
  match = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2}|\d{4})$/.exec(raw);
  if (match) {
    const m = MONTH_MAP[match[1].toLowerCase()];
    const d = Number(match[2]);
    const rawYear = Number(match[3]);
    const y = match[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    if (m && isValidCalendarDate(y, m, d)) {
      return formatIso(y, m, d);
    }
  }

  return null;
}

export interface ParsedMoneyToken {
  value: number;
  direction: 'dr' | 'cr' | null;
}

export function parseMoneyToken(value: unknown): ParsedMoneyToken | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return {
      value: Math.round(value * 100) / 100,
      direction: null,
    };
  }

  let s = String(value)
    .replace(/^\uFEFF/, '')
    .trim();
  if (!s) return null;

  // Empty/placeholder markers common in Indian bank exports
  if (/^(?:-|—|--|nil|n\/a|na|null|\*+)$/i.test(s)) return null;

  let direction: 'dr' | 'cr' | null = null;
  // Detect explicit Dr/Cr markers (e.g., "1,250.00(Dr)", "1,250.00 Cr", "DR 500.00")
  if (/\(?\s*(?:dr|debit)\s*\)?\.?$/i.test(s) || /^(?:dr|debit)\b/i.test(s)) {
    direction = 'dr';
    s = s.replace(/\(?\s*(?:dr|debit)\s*\)?\.?$/i, '').replace(/^(?:dr|debit)\b/i, '').trim();
  } else if (/\(?\s*(?:cr|credit)\s*\)?\.?$/i.test(s) || /^(?:cr|credit)\b/i.test(s)) {
    direction = 'cr';
    s = s.replace(/\(?\s*(?:cr|credit)\s*\)?\.?$/i, '').replace(/^(?:cr|credit)\b/i, '').trim();
  }

  // Parentheses negative: "(1,250.00)"
  let isNegative = false;
  if (/^\(.*\)$/.test(s)) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  }

  // Strip currency codes/symbols and spaces
  s = s
    .replace(/\b(?:INR|RS\.?|USD|EUR|GBP)\b/gi, '')
    .replace(/[₹$€£,\s]/g, '');

  // Trailing minus sign (e.g. "1250.00-")
  if (s.endsWith('-')) {
    isNegative = true;
    s = s.slice(0, -1);
  } else if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  if (!s || !/^\d+(?:\.\d+)?$/.test(s)) return null;
  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  const signed = isNegative ? -num : num;
  return {
    value: Math.round(signed * 100) / 100,
    direction,
  };
}

export function parseMoney(value: unknown): number | null {
  const token = parseMoneyToken(value);
  if (!token) return null;
  if (token.direction === 'dr') return -Math.abs(token.value);
  if (token.direction === 'cr') return Math.abs(token.value);
  return token.value;
}

export function detectBankFromText(text: string): string | null {
  if (!text) return null;
  for (const bank of BANK_PATTERNS) {
    if (bank.patterns.some((re) => re.test(text))) {
      return bank.name;
    }
  }
  return null;
}

function detectBankFromHeaders(normalizedHeaders: string[]): string | null {
  const joined = normalizedHeaders.join(' | ');
  if (joined.includes('transaction remarks') && joined.includes('withdrawal amount')) {
    return 'ICICI Bank';
  }
  if (joined.includes('chq ref no') && joined.includes('value dt') && joined.includes('withdrawal amt')) {
    return 'HDFC Bank';
  }
  if (joined.includes('txn date') && joined.includes('ref no cheque no') && joined.includes('debit') && joined.includes('credit')) {
    return 'State Bank of India (SBI)';
  }
  if (joined.includes('chqno') && joined.includes('particulars') && joined.includes('sol')) {
    return 'Axis Bank';
  }
  return null;
}

function normalizeHeaderCell(cell: unknown): string {
  return String(cell ?? '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    // Strip currency/unit parentheticals like "(INR )", "(Rs.)", "(₹)", "(Dr)", "(Cr)"
    .replace(/\(\s*(?:inr|rs\.?|₹|usd|eur|gbp|dr\.?|cr\.?|debit|credit)\s*\)/gi, ' ')
    .replace(/[^a-z0-9|/+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDirectionIndicator(value: unknown): 'dr' | 'cr' | null {
  const s = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (!s) return null;
  if (s === 'dr' || s === 'debit' || s === 'd' || s === 'withdrawal' || s === 'withdraw' || s === 'w' || s === 'out') {
    return 'dr';
  }
  if (s === 'cr' || s === 'credit' || s === 'c' || s === 'deposit' || s === 'dep' || s === 'in') {
    return 'cr';
  }
  return null;
}

interface ColumnMapping {
  headerRowIdx: number;
  dateIdx: number;
  valueDateIdx: number;
  descIdx: number;
  refIdx: number;
  debitIdx: number;
  creditIdx: number;
  amountIdx: number;
  typeIdx: number;
  balanceIdx: number;
  normalizedHeaders: string[];
}

function matchColumnMapping(row: unknown[], rowIdx: number): { mapping: ColumnMapping; score: number } | null {
  const normalized = row.map(normalizeHeaderCell);
  let dateIdx = -1;
  let valueDateIdx = -1;
  let descIdx = -1;
  let refIdx = -1;
  let debitIdx = -1;
  let creditIdx = -1;
  let amountIdx = -1;
  let typeIdx = -1;
  let balanceIdx = -1;

  for (let i = 0; i < normalized.length; i++) {
    const h = normalized[i];
    if (!h) continue;

    // Date columns (prefer Transaction/Txn/Tran/Posting Date over Value Date)
    if (
      h === 'date' ||
      h === 'txn date' ||
      h === 'txndate' ||
      h === 'transaction date' ||
      h === 'tran date' ||
      h === 'trandate' ||
      h === 'trans date' ||
      h === 'posting date' ||
      h === 'post date' ||
      h === 'entry date' ||
      h === 'date of transaction' ||
      h === 'txn dt' ||
      h === 'tran dt'
    ) {
      if (dateIdx === -1) dateIdx = i;
      continue;
    }
    if (h === 'value date' || h === 'value dt' || h === 'valuedate' || h === 'val date') {
      if (valueDateIdx === -1) valueDateIdx = i;
      continue;
    }

    // Description / Narration / Particulars / Remarks
    if (
      h === 'description' ||
      h === 'narration' ||
      h === 'particulars' ||
      h === 'transaction particulars' ||
      h === 'tran particulars' ||
      h === 'transaction remarks' ||
      h === 'remarks' ||
      h === 'details' ||
      h === 'transaction details' ||
      h === 'txn description' ||
      h === 'desc' ||
      h === 'merchant' ||
      h === 'payee' ||
      h === 'cheque narration' ||
      h.includes('particular') ||
      h.includes('narration') ||
      h.includes('remark') ||
      h.includes('description')
    ) {
      if (descIdx === -1) descIdx = i;
      continue;
    }

    // Balance (must check BEFORE debit/credit/amount so "Closing Balance" doesn't get confused)
    if (
      h === 'balance' ||
      h === 'closing balance' ||
      h === 'running balance' ||
      h === 'available balance' ||
      h === 'bal' ||
      h === 'balance inr' ||
      h === 'balance rs' ||
      h.startsWith('closing bal') ||
      h.startsWith('running bal') ||
      (h.includes('balance') && !h.includes('opening'))
    ) {
      if (balanceIdx === -1) balanceIdx = i;
      continue;
    }

    // Dr/Cr Indicator / Type (check before dr/cr amounts so "dr/cr" or "dr|cr" maps to typeIdx!)
    if (
      h === 'dr/cr' ||
      h === 'dr|cr' ||
      h === 'dr cr' ||
      h === 'drcr' ||
      h === 'cr/dr' ||
      h === 'cr|dr' ||
      h === 'cr dr' ||
      h === 'debit/credit' ||
      h === 'debit credit' ||
      h === 'type' ||
      h === 'txn type' ||
      h === 'transaction type' ||
      h === 'tran type' ||
      h === 'indicator' ||
      h === 'dr/cr indicator'
    ) {
      if (typeIdx === -1) typeIdx = i;
      continue;
    }

    // Debit / Withdrawal
    if (
      h === 'debit' ||
      h === 'dr' ||
      h === 'debit amount' ||
      h === 'debit amt' ||
      h === 'dr amount' ||
      h === 'dr amt' ||
      h === 'withdrawal' ||
      h === 'withdrawals' ||
      h === 'withdrawal amt' ||
      h === 'withdrawal amount' ||
      h === 'withdrawn' ||
      h === 'paid out' ||
      h === 'debit inr' ||
      h === 'debit rs' ||
      h === 'withdrawal dr' ||
      h === 'withdraw' ||
      h.startsWith('withdrawal') ||
      h.startsWith('debit ')
    ) {
      if (debitIdx === -1) debitIdx = i;
      continue;
    }

    // Credit / Deposit
    if (
      h === 'credit' ||
      h === 'cr' ||
      h === 'credit amount' ||
      h === 'credit amt' ||
      h === 'cr amount' ||
      h === 'cr amt' ||
      h === 'deposit' ||
      h === 'deposits' ||
      h === 'deposit amt' ||
      h === 'deposit amount' ||
      h === 'paid in' ||
      h === 'credit inr' ||
      h === 'credit rs' ||
      h === 'deposit cr' ||
      h.startsWith('deposit') ||
      h.startsWith('credit ')
    ) {
      if (creditIdx === -1) creditIdx = i;
      continue;
    }

    // Single Amount column
    if (
      h === 'amount' ||
      h === 'amt' ||
      h === 'txn amount' ||
      h === 'transaction amount' ||
      h === 'tran amount' ||
      h === 'amount inr' ||
      h === 'amount rs' ||
      h === 'transaction amt' ||
      h === 'txn amt'
    ) {
      if (amountIdx === -1) amountIdx = i;
      continue;
    }

    // Reference / Cheque number (optional fallback if description is missing)
    if (
      h.includes('ref') ||
      h.includes('chq') ||
      h.includes('cheque') ||
      h === 'tran id' ||
      h === 'instrument id' ||
      h === 'utr'
    ) {
      if (refIdx === -1) refIdx = i;
      continue;
    }
  }

  const effectiveDateIdx = dateIdx !== -1 ? dateIdx : valueDateIdx;
  const hasAmountColumns = (debitIdx !== -1 && creditIdx !== -1) || amountIdx !== -1 || debitIdx !== -1 || creditIdx !== -1;

  if (effectiveDateIdx === -1 || !hasAmountColumns) return null;
  // Require either a description column OR both debit+credit+balance (some minimal statements)
  if (descIdx === -1 && refIdx === -1) return null;

  let score = 0;
  if (dateIdx !== -1) score += 3;
  else if (valueDateIdx !== -1) score += 2;
  if (descIdx !== -1) score += 3;
  if (debitIdx !== -1 && creditIdx !== -1) score += 4;
  else if (amountIdx !== -1) score += 3;
  else score += 1;
  if (balanceIdx !== -1) score += 2;
  if (typeIdx !== -1) score += 1;
  if (refIdx !== -1) score += 1;

  return {
    mapping: {
      headerRowIdx: rowIdx,
      dateIdx: effectiveDateIdx,
      valueDateIdx,
      descIdx: descIdx !== -1 ? descIdx : refIdx,
      refIdx,
      debitIdx,
      creditIdx,
      amountIdx,
      typeIdx,
      balanceIdx,
      normalizedHeaders: normalized,
    },
    score,
  };
}

function findHeaderMapping(rows: unknown[][]): ColumnMapping | null {
  const limit = Math.min(rows.length, 100);
  let best: { mapping: ColumnMapping; score: number } | null = null;

  for (let i = 0; i < limit; i++) {
    const row = rows[i];
    if (!row || row.length < 3) continue;
    const candidate = matchColumnMapping(row, i);
    if (candidate && (!best || candidate.score > best.score)) {
      best = candidate;
    }
  }
  return best?.mapping ?? null;
}

function isRepeatedHeaderRow(row: unknown[], mapping: ColumnMapping): boolean {
  const d = normalizeHeaderCell(row[mapping.dateIdx]);
  const desc = normalizeHeaderCell(row[mapping.descIdx]);
  if (
    (d === 'date' || d === 'txn date' || d === 'tran date' || d === 'transaction date' || d === 'value date') &&
    (desc === 'description' || desc === 'narration' || desc === 'particulars' || desc.includes('remark'))
  ) {
    return true;
  }
  return false;
}

function isSummaryRow(row: unknown[], description: string): boolean {
  const cleanedDesc = description.replace(/\s+/g, ' ').trim();
  if (SUMMARY_OR_NON_TXN_RE.test(cleanedDesc)) return true;
  if (/^(?:opening|closing)\s+balance\b/i.test(cleanedDesc)) return true;
  if (/^total\s*[:=-]?$/i.test(cleanedDesc)) return true;
  const firstNonEmpty = row.map((c) => String(c ?? '').trim()).find(Boolean) ?? '';
  if (SUMMARY_OR_NON_TXN_RE.test(firstNonEmpty)) return true;
  return false;
}

interface PendingRow {
  date: string;
  description: string;
  amount: number | null;
  unsignedAmount: number | null;
  balance: number | null;
}

function resolveUnsignedAmountsWithBalance(rows: PendingRow[], openingBalance: number | null): ParsedTransaction[] {
  // Determine chronological order (ascending vs descending)
  let ascCount = 0;
  let descCount = 0;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].date > rows[i - 1].date) ascCount++;
    else if (rows[i].date < rows[i - 1].date) descCount++;
  }
  const isDescending = descCount > ascCount;

  const ordered = isDescending ? [...rows].reverse() : [...rows];
  let prevBalance = openingBalance;

  for (const row of ordered) {
    if (row.amount === null && row.unsignedAmount !== null) {
      const mag = Math.abs(row.unsignedAmount);
      if (prevBalance !== null && row.balance !== null) {
        const delta = Math.round((row.balance - prevBalance) * 100) / 100;
        if (Math.abs(Math.abs(delta) - mag) <= 0.05) {
          row.amount = delta < 0 ? -mag : mag;
        }
      }
      // Fallback to narration cues
      if (row.amount === null) {
        if (CREDIT_CUE_RE.test(row.description) && !DEBIT_CUE_RE.test(row.description)) {
          row.amount = mag;
        } else {
          row.amount = -mag;
        }
      }
    }
    if (row.balance !== null) {
      prevBalance = row.balance;
    }
  }

  const finalRows = isDescending ? ordered.reverse() : ordered;
  const records: ParsedTransaction[] = [];
  for (const row of finalRows) {
    if (row.amount === null || !Number.isFinite(row.amount) || row.amount === 0) continue;
    const desc = row.description.replace(/\s+/g, ' ').trim();
    if (!desc) continue;
    records.push({
      date: row.date,
      description: desc.slice(0, 200),
      amount: Math.round(row.amount * 100) / 100,
      category: categorize(desc),
    });
  }
  return records;
}

function parseTabularRows(
  rows: unknown[][],
  maxRows: number,
  detectedFormat: DetectedStatementFormat,
): ParseStatementResult {
  if (rows.length === 0) {
    throw new StatementValidationError(400, 'Statement file is empty or could not be read.');
  }

  // Extract top metadata text for bank detection and opening balance
  const preambleLines = rows
    .slice(0, 80)
    .map((r) => r.map((c) => String(c ?? '').trim()).filter(Boolean).join(' '));
  const preambleText = preambleLines.join('\n');

  const mapping = findHeaderMapping(rows);
  if (!mapping) {
    throw new StatementValidationError(
      400,
      'Could not detect bank statement columns. Expected Date, Description/Narration/Particulars, and Debit/Credit or Amount columns.',
    );
  }

  const detectedBank = detectBankFromText(preambleText) ?? detectBankFromHeaders(mapping.normalizedHeaders);

  // Check preamble for Opening Balance
  let openingBalance: number | null = null;
  for (let i = 0; i < mapping.headerRowIdx; i++) {
    const line = rows[i].map((c) => String(c ?? '').trim()).filter(Boolean);
    const joined = line.join(' ');
    if (/opening\s+bal/i.test(joined)) {
      for (let c = line.length - 1; c >= 0; c--) {
        const bal = parseMoney(line[c]);
        if (bal !== null) {
          openingBalance = Math.abs(bal);
          break;
        }
      }
    }
  }

  const dataRows = rows.slice(mapping.headerRowIdx + 1);
  const pending: PendingRow[] = [];
  let candidateRowCount = 0;

  for (const row of dataRows) {
    if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;
    if (isRepeatedHeaderRow(row, mapping)) continue;

    const rawDateCell = row[mapping.dateIdx];
    const fallbackDateCell = mapping.valueDateIdx !== -1 ? row[mapping.valueDateIdx] : undefined;
    const parsedDate = parseFlexibleDate(rawDateCell) ?? parseFlexibleDate(fallbackDateCell);

    const rawDesc = String(row[mapping.descIdx] ?? '').replace(/\s+/g, ' ').trim();
    const rawRef = mapping.refIdx !== -1 ? String(row[mapping.refIdx] ?? '').replace(/\s+/g, ' ').trim() : '';

    // Capture Opening Balance if listed as the first ledger row
    if (/^(?:opening\s+bal|bal(?:ance)?\s*b\/f|brought\s+forward)/i.test(rawDesc)) {
      if (mapping.balanceIdx !== -1) {
        const bal = parseMoney(row[mapping.balanceIdx]);
        if (bal !== null) openingBalance = Math.abs(bal);
      }
      continue;
    }

    // Stop parsing when hitting statement footer summary sections (e.g. HDFC STATEMENT SUMMARY)
    const rowJoined = row.map((c) => String(c ?? '').trim()).filter(Boolean).join(' ');
    if (pending.length > 0 && /^(?:statement\s+summary|end\s+of\s+statement|legends\s+used)\b/i.test(rowJoined)) {
      break;
    }

    if (isSummaryRow(row, rawDesc)) {
      continue;
    }

    // Continuation row (e.g. HDFC/SBI Excel wrapped narration with blank date & no amounts)
    if (!parsedDate) {
      const hasAnyAmount =
        (mapping.debitIdx !== -1 && parseMoneyToken(row[mapping.debitIdx]) !== null) ||
        (mapping.creditIdx !== -1 && parseMoneyToken(row[mapping.creditIdx]) !== null) ||
        (mapping.amountIdx !== -1 && parseMoneyToken(row[mapping.amountIdx]) !== null);

      if (!hasAnyAmount && rawDesc && pending.length > 0 && !/^\*+$/.test(rawDesc)) {
        pending[pending.length - 1].description = `${pending[pending.length - 1].description} ${rawDesc}`
          .replace(/\s+/g, ' ')
          .trim();
      }
      continue;
    }

    candidateRowCount++;

    const description = rawDesc || (rawRef ? `Ref ${rawRef}` : '');
    if (!description) continue;

    const balanceToken = mapping.balanceIdx !== -1 ? parseMoneyToken(row[mapping.balanceIdx]) : null;
    const balance = balanceToken ? (balanceToken.direction === 'dr' ? -Math.abs(balanceToken.value) : Math.abs(balanceToken.value)) : null;

    let signedAmount: number | null = null;
    let unsignedAmount: number | null = null;

    // Strategy A: Separate Debit and Credit columns (SBI, HDFC, ICICI, Axis, BoB, PNB, UBI, Canara, IDFC FIRST, IndusInd, Bandhan)
    if (mapping.debitIdx !== -1 || mapping.creditIdx !== -1) {
      const debitTok = mapping.debitIdx !== -1 ? parseMoneyToken(row[mapping.debitIdx]) : null;
      const creditTok = mapping.creditIdx !== -1 ? parseMoneyToken(row[mapping.creditIdx]) : null;
      const debitVal = debitTok ? Math.abs(debitTok.value) : 0;
      const creditVal = creditTok ? Math.abs(creditTok.value) : 0;

      if (debitVal > 0 && creditVal === 0) {
        signedAmount = -debitVal;
      } else if (creditVal > 0 && debitVal === 0) {
        signedAmount = creditVal;
      } else if (debitVal > 0 && creditVal > 0) {
        signedAmount = Math.round((creditVal - debitVal) * 100) / 100;
      }
    }

    // Strategy B: Single Amount column (+ optional Dr/Cr Type column or inline Dr/Cr or +/- sign)
    if (signedAmount === null && mapping.amountIdx !== -1) {
      const amtTok = parseMoneyToken(row[mapping.amountIdx]);
      if (amtTok && amtTok.value !== 0) {
        const typeDir = mapping.typeIdx !== -1 ? parseDirectionIndicator(row[mapping.typeIdx]) : null;
        if (amtTok.direction === 'dr' || typeDir === 'dr') {
          signedAmount = -Math.abs(amtTok.value);
        } else if (amtTok.direction === 'cr' || typeDir === 'cr') {
          signedAmount = Math.abs(amtTok.value);
        } else {
          // If the raw cell explicitly had a minus or plus sign, trust it directly
          const rawAmtStr = String(row[mapping.amountIdx] ?? '').trim();
          const hasExplicitSign = rawAmtStr.startsWith('-') || rawAmtStr.endsWith('-') || rawAmtStr.startsWith('+') || /^\(.*\)$/.test(rawAmtStr);
          if (hasExplicitSign || mapping.balanceIdx === -1) {
            signedAmount = amtTok.value;
          } else {
            // Unsigned positive number alongside a Balance column -> resolve via running balance delta!
            unsignedAmount = Math.abs(amtTok.value);
          }
        }
      }
    }

    if (signedAmount === null && unsignedAmount === null) continue;

    pending.push({
      date: parsedDate,
      description,
      amount: signedAmount,
      unsignedAmount,
      balance,
    });
  }

  const records = resolveUnsignedAmountsWithBalance(pending, openingBalance);

  if (records.length > maxRows) {
    throw new StatementValidationError(413, `Statement exceeds the ${maxRows}-row limit`);
  }

  if (records.length === 0) {
    throw new StatementValidationError(
      422,
      'No valid transactions were found in this file. Check that it contains transaction dates, descriptions, and amounts.',
    );
  }

  return {
    records,
    rowsSkipped: Math.max(0, candidateRowCount - records.length),
    detectedBank,
    detectedFormat,
  };
}

function decodeTextBuffer(buffer: Buffer): string {
  // Handle UTF-16LE / UTF-16BE BOMs (some bank exports use UTF-16 TSV!)
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.slice(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.alloc(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) {
      swapped[i - 2] = buffer[i + 1];
      swapped[i - 1] = buffer[i];
    }
    return swapped.toString('utf16le');
  }
  return buffer.toString('utf-8').replace(/^\uFEFF/, '');
}

function detectDelimiter(text: string): string {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 80);

  const candidates = [',', '\t', ';', '|'];
  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let headerMatchBonus = 0;
    let multiColLines = 0;
    let totalCols = 0;

    for (const line of sampleLines) {
      const parts = line.split(delim);
      if (parts.length >= 3) {
        multiColLines++;
        totalCols += parts.length;
        if (matchColumnMapping(parts, 0)) {
          headerMatchBonus = 1000;
        }
      }
    }
    const score = headerMatchBonus + multiColLines * 5 + totalCols;
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  return bestDelim;
}

function parseDelimitedTextRows(text: string, delimiter: string): string[][] {
  try {
    return parse(text, {
      delimiter,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: true,
    }) as string[][];
  } catch {
    // Fallback line-by-line parser so malformed quotes inside bank narrations never fail the file
    const rows: string[][] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      if (!rawLine.trim()) continue;
      const cols: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < rawLine.length; i++) {
        const ch = rawLine[i];
        if (ch === '"') {
          if (inQuotes && rawLine[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delimiter && !inQuotes) {
          cols.push(current);
          current = '';
        } else {
          current += ch;
        }
      }
      cols.push(current);
      rows.push(cols);
    }
    return rows;
  }
}

function parseHtmlTableFallback(html: string): string[][] {
  const rows: string[][] = [];
  const rowMatches = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
  for (const tr of rowMatches) {
    const cells: string[] = [];
    const cellMatches = tr.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) ?? [];
    for (const cell of cellMatches) {
      const text = cell
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
      cells.push(text);
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

function parseExcelOrHtmlBuffer(
  buffer: Buffer,
  maxRows: number,
  isHtml: boolean,
): ParseStatementResult {
  const formatLabel: DetectedStatementFormat = isHtml ? 'HTML Statement' : 'Excel (.xlsx/.xls)';
  const fallbackHtmlBank = isHtml ? detectBankFromText(decodeTextBuffer(buffer.slice(0, 16384))) : null;
  let workbookBank: string | null = fallbackHtmlBank;
  let lastError: StatementValidationError | null = null;

  try {
    const workbook = XLSX.read(buffer, {
      type: 'buffer',
      cellDates: true,
      raw: true,
    });

    let bestResult: ParseStatementResult | null = null;
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        blankrows: false,
      });
      if (!rows || rows.length === 0) continue;

      if (!workbookBank) {
        const sheetHead = rows
          .slice(0, 30)
          .map((r) => r.map((c) => String(c ?? '').trim()).filter(Boolean).join(' '))
          .join('\n');
        workbookBank = detectBankFromText(sheetHead);
      }

      try {
        const result = parseTabularRows(rows, maxRows, formatLabel);
        if (!bestResult || result.records.length > bestResult.records.length) {
          bestResult = result;
        }
      } catch (err) {
        if (err instanceof StatementValidationError) {
          if (err.statusCode === 413) throw err;
          lastError = err;
        }
      }
    }

    if (bestResult) {
      return {
        ...bestResult,
        detectedBank: bestResult.detectedBank ?? workbookBank,
      };
    }
  } catch (err) {
    if (err instanceof StatementValidationError) {
      if (err.statusCode === 413) throw err;
      lastError = err;
    }
  }

  // Fallback for malformed HTML tables exported as .xls by bank portals
  if (isHtml) {
    const htmlRows = parseHtmlTableFallback(decodeTextBuffer(buffer));
    if (htmlRows.length > 0) {
      const parsed = parseTabularRows(htmlRows, maxRows, 'HTML Statement');
      return {
        ...parsed,
        detectedBank: parsed.detectedBank ?? workbookBank,
      };
    }
  }

  throw (
    lastError ??
    new StatementValidationError(
      400,
      'Excel/HTML bank statement could not be parsed. Ensure it contains a transaction table with Date, Description, and Debit/Credit or Amount columns.',
    )
  );
}

export function parseCsvStatement(buffer: Buffer, maxRows: number): ParseStatementResult {
  const text = decodeTextBuffer(buffer);
  if (!text.trim()) {
    throw new StatementValidationError(400, 'Statement file is empty.');
  }

  // Some Indian banks name HTML tables as .csv or .xls
  if (/<table\b/i.test(text.slice(0, 4096)) && /<tr\b/i.test(text)) {
    return parseExcelOrHtmlBuffer(buffer, maxRows, true);
  }

  const delimiter = detectDelimiter(text);
  const formatLabel: DetectedStatementFormat = delimiter === '\t' ? 'TSV' : 'CSV';
  const rawRows = parseDelimitedTextRows(text, delimiter);
  return parseTabularRows(rawRows, maxRows, formatLabel);
}

// ============================================================================
// UNIVERSAL INDIAN BANK PDF STATEMENT PARSER (X/Y Coordinate + Balance Delta)
// ============================================================================

interface PdfTextToken {
  str: string;
  x: number;
  y: number;
  width: number;
}

interface PdfVisualLine {
  y: number;
  tokens: PdfTextToken[];
  text: string;
}

interface PdfColumnLayout {
  debitX: number | null;
  creditX: number | null;
  amountX: number | null;
  typeX: number | null;
  balanceX: number | null;
  creditBeforeDebit: boolean;
}

const DATE_TOKEN_PATTERN =
  '(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.](?:\\d{4}|\\d{2})|\\d{1,2}[\\s./-]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|January|February|March|April|June|July|August|September|October|November|December)[\\s.,/-]+(?:\\d{4}|\\d{2}))';

const LINE_START_DATE_RE = new RegExp(`^(?:\\d{1,5}\\s+)?(${DATE_TOKEN_PATTERN})(?:\\s+\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*(?:AM|PM))?)?(?:\\s+|$)(.*)$`, 'i');
const LEADING_SECOND_DATE_RE = new RegExp(`^(${DATE_TOKEN_PATTERN})(?:\\s+|$)(.*)$`, 'i');
const LEGACY_PDF_LINE_RE =
  /^(\d{2}[-/]\d{2}[-/]\d{4})\s+(.+?)\s+([\d,]+(?:\.\d{1,2})?)\s*\((Dr|Cr)\)\s+[\d,]+(?:\.\d{1,2})?\s*\((Dr|Cr)\)\s*$/i;

const PDF_IGNORE_LINE_RE =
  /^(?:page\s+\d+(?:\s+of\s+\d+)?|statement\s+of\s+account|account\s+statement|generated\s+on|printed\s+on|this\s+is\s+a\s+computer\s+generated|computer\s+generated|end\s+of\s+statement|statement\s+summary|branch\s+address|customer\s+id|ifsc\s*:|micr\s*:|nominee\s*:|account\s+no|account\s+number|cif\s+no|\*+|-+|=+|legends\s+used|important\s+notice)/i;

const MONEY_TOKEN_RE =
  /^(?:₹|rs\.?|inr)?\s*[-+]?\(?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?\)?(?:\s*\(?(?:dr|cr)\)?\.?)?$|^(?:₹|rs\.?|inr)?\s*[-+]?\(?\d+\.\d{1,2}\)?(?:\s*\(?(?:dr|cr)\)?\.?)?$/i;

function isLikelyMoneyToken(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  // Must either contain a decimal point, commas, currency symbol, or explicit Dr/Cr — prevents treating cheque numbers like "0000123456" as money!
  if (!/[.,₹]|dr|cr|rs|inr/i.test(s)) return false;
  // Reject dates like "12.04.2025"
  if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(s)) return false;
  // Reject 0-padded reference IDs
  if (/^0{3,}/.test(s.replace(/[^\d]/g, '')) && !/^0\.00$/.test(s)) return false;
  return MONEY_TOKEN_RE.test(s);
}

function buildVisualLines(items: Array<{ str?: string; transform?: number[]; width?: number }>): PdfVisualLine[] {
  const tokens: PdfTextToken[] = [];
  for (const item of items) {
    const rawStr = String(item.str ?? '');
    const trimmed = rawStr.trim();
    if (!trimmed) continue;
    const transform = item.transform ?? [1, 0, 0, 1, 0, 0];
    const baseX = Number(transform[4] ?? 0);
    const y = Number(transform[5] ?? 0);
    const totalWidth = Number(item.width ?? 0);

    // If a PDF generator emits multiple words/columns in a single text run, split into word tokens with interpolated X positions
    if (/\s/.test(trimmed)) {
      const len = Math.max(1, rawStr.length);
      const wordRe = /\S+/g;
      let match: RegExpExecArray | null;
      while ((match = wordRe.exec(rawStr)) !== null) {
        const word = match[0];
        const fracStart = match.index / len;
        const fracWidth = word.length / len;
        tokens.push({
          str: word,
          x: baseX + fracStart * totalWidth,
          y,
          width: fracWidth * totalWidth,
        });
      }
    } else {
      tokens.push({
        str: trimmed,
        x: baseX,
        y,
        width: totalWidth,
      });
    }
  }

  // Sort top-to-bottom (y descending), then left-to-right (x ascending)
  tokens.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
    return a.x - b.x;
  });

  const lines: PdfVisualLine[] = [];
  for (const tok of tokens) {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(lastLine.y - tok.y) <= 3.5) {
      lastLine.tokens.push(tok);
    } else {
      lines.push({ y: tok.y, tokens: [tok], text: '' });
    }
  }

  for (const line of lines) {
    line.tokens.sort((a, b) => a.x - b.x);
    line.text = line.tokens.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim();
  }

  return lines;
}

function detectPdfHeaderLayout(line: PdfVisualLine): PdfColumnLayout | null {
  const lower = line.text.toLowerCase();
  const hasDateHeader = /\b(date|txn\s*date|tran\s*date|transaction\s*date)\b/.test(lower);
  const hasDescHeader = /\b(description|narration|particulars|remarks|details)\b/.test(lower);
  const hasMoneyHeader = /\b(debit|credit|withdrawal|deposit|amount|dr|cr|balance)\b/.test(lower);

  if (!hasDateHeader || (!hasDescHeader && !hasMoneyHeader)) return null;

  let debitX: number | null = null;
  let creditX: number | null = null;
  let amountX: number | null = null;
  let typeX: number | null = null;
  let balanceX: number | null = null;

  for (const tok of line.tokens) {
    const h = normalizeHeaderCell(tok.str);
    const cx = tok.x + tok.width / 2;
    if (!h) continue;

    if (h === 'dr/cr' || h === 'dr|cr' || h === 'drcr' || h === 'type') {
      if (typeX === null) typeX = cx;
    } else if (h === 'balance' || h === 'bal') {
      balanceX = cx;
    } else if (h === 'debit' || h === 'dr' || h.startsWith('withdrawal') || h === 'debits') {
      if (debitX === null) debitX = cx;
    } else if (h === 'credit' || h === 'cr' || h.startsWith('deposit') || h === 'credits') {
      if (creditX === null) creditX = cx;
    } else if (h === 'amount' || h === 'amt') {
      if (amountX === null) amountX = cx;
    }
  }

  if (debitX === null && creditX === null && amountX === null && balanceX === null) {
    return null;
  }

  return {
    debitX,
    creditX,
    amountX,
    typeX,
    balanceX,
    creditBeforeDebit: creditX !== null && debitX !== null && creditX < debitX,
  };
}

interface RawPdfBlock {
  date: string;
  lines: PdfVisualLine[];
  layout: PdfColumnLayout | null;
}

function parsePdfBlock(block: RawPdfBlock): PendingRow | null {
  const fullText = block.lines.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim();

  // Fast-path: legacy format "DD-MM-YYYY Description 100.00(Dr) 500.00(Cr)"
  const legacyMatch = LEGACY_PDF_LINE_RE.exec(fullText);
  if (legacyMatch) {
    const parsedDate = parseFlexibleDate(legacyMatch[1]);
    const amount = parseMoney(legacyMatch[3]);
    if (parsedDate && amount !== null) {
      const signed = legacyMatch[4].toLowerCase() === 'dr' ? -Math.abs(amount) : Math.abs(amount);
      return {
        date: parsedDate,
        description: legacyMatch[2].trim(),
        amount: Math.round(signed * 100) / 100,
        unsignedAmount: null,
        balance: null,
      };
    }
  }

  // Collect all tokens across all wrapped lines in this transaction block
  const allTokens: PdfTextToken[] = [];
  for (const line of block.lines) {
    allTokens.push(...line.tokens);
  }

  // Extract money tokens with their X coordinates (and check adjacent Dr/Cr standalone tokens!)
  const moneyEntries: Array<{
    tokenIdx: number;
    raw: string;
    value: number;
    direction: 'dr' | 'cr' | null;
    x: number;
    centerX: number;
  }> = [];
  const consumedDirTokens = new Set<number>();

  for (let i = 0; i < allTokens.length; i++) {
    const tok = allTokens[i];
    if (!isLikelyMoneyToken(tok.str)) continue;
    const parsed = parseMoneyToken(tok.str);
    if (!parsed) continue;

    let direction = parsed.direction;
    // Check if the immediately following or preceding token is a standalone Dr / Cr / (Dr) / (Cr) / Debit / Credit indicator
    const nextTok = allTokens[i + 1];
    const prevTok = allTokens[i - 1];
    if (!direction && nextTok && !consumedDirTokens.has(i + 1) && Math.abs(nextTok.y - tok.y) <= 3.5) {
      const nextDir = parseDirectionIndicator(nextTok.str);
      if (nextDir && !isLikelyMoneyToken(nextTok.str)) {
        direction = nextDir;
        consumedDirTokens.add(i + 1);
      }
    }
    if (!direction && prevTok && !consumedDirTokens.has(i - 1) && Math.abs(prevTok.y - tok.y) <= 3.5) {
      const prevDir = parseDirectionIndicator(prevTok.str);
      if (prevDir && !isLikelyMoneyToken(prevTok.str)) {
        direction = prevDir;
        consumedDirTokens.add(i - 1);
      }
    }

    moneyEntries.push({
      tokenIdx: i,
      raw: tok.str,
      value: parsed.value,
      direction,
      x: tok.x,
      centerX: tok.x + tok.width / 2,
    });
  }

  if (moneyEntries.length === 0) return null;

  // Build description text from non-money, non-date-prefix tokens
  const moneyTokenIdxSet = new Set(moneyEntries.map((m) => m.tokenIdx));
  const firstLineMatch = LINE_START_DATE_RE.exec(block.lines[0].text);
  let restFirstLine = firstLineMatch ? firstLineMatch[2].trim() : block.lines[0].text;

  // Strip optional second date (Value Date) immediately following Txn Date
  const secondDateMatch = LEADING_SECOND_DATE_RE.exec(restFirstLine);
  if (secondDateMatch && parseFlexibleDate(secondDateMatch[1])) {
    restFirstLine = secondDateMatch[2].trim();
  }

  const descParts: string[] = [];
  // Filter money strings and standalone Dr/Cr markers out of the description lines
  const moneyStringsToStrip = moneyEntries.map((m) => m.raw);
  const cleanLineText = (text: string) => {
    let cleaned = text;
    for (const ms of moneyStringsToStrip) {
      const idx = cleaned.lastIndexOf(ms);
      if (idx !== -1) {
        cleaned = `${cleaned.slice(0, idx)} ${cleaned.slice(idx + ms.length)}`;
      }
    }
    // Strip trailing standalone Dr/Cr/Debit/Credit or ref-dash placeholders
    cleaned = cleaned
      .replace(/\s+\(?(?:dr|cr)\)?\.?(?=\s|$)/gi, ' ')
      .replace(/\s+[-—]+(?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned;
  };

  const firstClean = cleanLineText(restFirstLine);
  if (firstClean) descParts.push(firstClean);
  for (let i = 1; i < block.lines.length; i++) {
    const c = cleanLineText(block.lines[i].text);
    if (c) descParts.push(c);
  }

  // Fallback description from non-money tokens if line stripping cleared too much
  let description = descParts.join(' ').replace(/\s+/g, ' ').trim();
  if (!description) {
    description = allTokens
      .filter((_, idx) => !moneyTokenIdxSet.has(idx))
      .map((t) => t.str)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!description || isSummaryRow([], description)) return null;

  // Identify Balance vs Transaction Amount(s)
  const layout = block.layout;
  let balanceEntry: (typeof moneyEntries)[number] | null = null;
  let txnMoneyEntries = [...moneyEntries];

  if (moneyEntries.length >= 2) {
    // Usually the rightmost / last monetary entry on the row is Running Balance
    balanceEntry = txnMoneyEntries.pop()!;
  } else if (
    moneyEntries.length === 1 &&
    layout?.balanceX !== null &&
    layout?.balanceX !== undefined &&
    Math.abs(moneyEntries[0].centerX - layout.balanceX) < 35 &&
    layout.debitX !== null &&
    Math.abs(moneyEntries[0].centerX - layout.debitX) > 40
  ) {
    // Single number sitting directly under Balance column with no txn amount (e.g. Opening Balance row)
    return null;
  }

  const balance = balanceEntry
    ? balanceEntry.direction === 'dr'
      ? -Math.abs(balanceEntry.value)
      : Math.abs(balanceEntry.value)
    : null;

  let signedAmount: number | null = null;
  let unsignedAmount: number | null = null;

  // Case 1: Both Debit and Credit numbers printed (e.g. "450.00  0.00" or "0.00  5,000.00")
  if (txnMoneyEntries.length >= 2) {
    // Take the last two entries before balance
    const leftEntry = txnMoneyEntries[txnMoneyEntries.length - 2];
    const rightEntry = txnMoneyEntries[txnMoneyEntries.length - 1];
    const leftVal = Math.abs(leftEntry.value);
    const rightVal = Math.abs(rightEntry.value);

    const debitVal = layout?.creditBeforeDebit ? rightVal : leftVal;
    const creditVal = layout?.creditBeforeDebit ? leftVal : rightVal;

    if (debitVal > 0 && creditVal === 0) {
      signedAmount = -debitVal;
    } else if (creditVal > 0 && debitVal === 0) {
      signedAmount = creditVal;
    } else if (debitVal > 0 && creditVal > 0) {
      signedAmount = Math.round((creditVal - debitVal) * 100) / 100;
    }
  } else if (txnMoneyEntries.length === 1) {
    const entry = txnMoneyEntries[0];
    const mag = Math.abs(entry.value);
    if (mag === 0) return null;

    // 1) Explicit Dr/Cr tag on the amount or adjacent Type token
    if (entry.direction === 'dr') {
      signedAmount = -mag;
    } else if (entry.direction === 'cr') {
      signedAmount = mag;
    } else if (entry.raw.trim().startsWith('-') || entry.raw.trim().endsWith('-') || /^\(.*\)$/.test(entry.raw.trim())) {
      signedAmount = -mag;
    } else if (
      // 2) Distinct Debit and Credit header X-positions detected on this PDF!
      layout &&
      layout.debitX !== null &&
      layout.creditX !== null &&
      Math.abs(layout.debitX - layout.creditX) > 25
    ) {
      const distDebit = Math.abs(entry.centerX - layout.debitX);
      const distCredit = Math.abs(entry.centerX - layout.creditX);
      if (Math.abs(distDebit - distCredit) > 12) {
        signedAmount = distDebit < distCredit ? -mag : mag;
      } else {
        unsignedAmount = mag;
      }
    } else {
      // 3) Resolve via running balance delta (and narration fallback)
      unsignedAmount = mag;
    }
  }

  if (signedAmount === null && unsignedAmount === null) return null;

  return {
    date: block.date,
    description,
    amount: signedAmount,
    unsignedAmount,
    balance,
  };
}

export async function parsePdfStatement(
  buffer: Buffer,
  maxRows: number,
  options?: { password?: string },
): Promise<ParseStatementResult> {
  let pdfDoc: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdfDoc = await getDocumentProxy(
      new Uint8Array(buffer),
      options?.password ? { password: options.password } : undefined,
    );
  } catch (err: unknown) {
    const e = err as { name?: string; code?: number; message?: string };
    if (e?.name === 'PasswordException' || /password/i.test(String(e?.message ?? ''))) {
      if (e?.code === 2 || options?.password) {
        throw new StatementValidationError(
          422,
          'Incorrect PDF password. Please check the password and try again.',
          'PDF_PASSWORD_INCORRECT',
        );
      }
      throw new StatementValidationError(
        422,
        'This PDF bank statement is password-protected. Enter the PDF password below and upload again.',
        'PDF_PASSWORD_REQUIRED',
      );
    }
    throw new StatementValidationError(
      422,
      'PDF could not be read. Upload a valid text-based PDF, CSV, or Excel bank statement.',
    );
  }

  const allTextLines: string[] = [];
  const blocks: RawPdfBlock[] = [];
  let activeLayout: PdfColumnLayout | null = null;
  let activeBlock: RawPdfBlock | null = null;
  let openingBalance: number | null = null;

  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const visualLines = buildVisualLines(
        textContent.items as Array<{ str?: string; transform?: number[]; width?: number }>,
      );

      for (const line of visualLines) {
        if (!line.text) continue;
        if (allTextLines.length < 80) allTextLines.push(line.text);

        // Detect Opening Balance anywhere before/in ledger
        if (/opening\s+bal|bal(?:ance)?\s*b\/f|brought\s+forward/i.test(line.text)) {
          for (let t = line.tokens.length - 1; t >= 0; t--) {
            if (isLikelyMoneyToken(line.tokens[t].str)) {
              const bal = parseMoney(line.tokens[t].str);
              if (bal !== null) {
                openingBalance = Math.abs(bal);
                break;
              }
            }
          }
          activeBlock = null;
          continue;
        }

        // Detect table header row & update X-coordinate column bands
        const detectedHeader = detectPdfHeaderLayout(line);
        if (detectedHeader) {
          activeLayout = detectedHeader;
          activeBlock = null;
          continue;
        }

        // Stop appending continuation lines when we hit page footers / summary sections
        if (PDF_IGNORE_LINE_RE.test(line.text) || SUMMARY_OR_NON_TXN_RE.test(line.text)) {
          activeBlock = null;
          continue;
        }

        // Check if this visual line starts a new transaction (begins with a valid date)
        const startMatch = LINE_START_DATE_RE.exec(line.text);
        if (startMatch) {
          const parsedDate = parseFlexibleDate(startMatch[1]);
          if (parsedDate) {
            // Skip "Statement Period: 01/04/2025 to 30/04/2025" lines that happen to start with a date
            if (/^to\s+\d{1,2}[-/]/i.test(startMatch[2].trim())) {
              activeBlock = null;
              continue;
            }
            activeBlock = {
              date: parsedDate,
              lines: [line],
              layout: activeLayout,
            };
            blocks.push(activeBlock);
            continue;
          }
        }

        // Otherwise, if we are inside a transaction block, attach wrapped narration/amount lines (cap at 5 wrapped lines)
        if (activeBlock && activeBlock.lines.length < 5) {
          activeBlock.lines.push(line);
        }
      }
    }
  } finally {
    await pdfDoc.destroy?.().catch(() => undefined);
  }

  const detectedBank = detectBankFromText(allTextLines.join('\n'));

  const pending: PendingRow[] = [];
  for (const block of blocks) {
    const parsed = parsePdfBlock(block);
    if (parsed) pending.push(parsed);
  }

  const records = resolveUnsignedAmountsWithBalance(pending, openingBalance);

  if (records.length === 0) {
    throw new StatementValidationError(
      422,
      'No transactions were found in this PDF. If it is a scanned image PDF, please download the CSV or Excel (.xls/.xlsx) statement from your bank portal instead.',
    );
  }

  if (records.length > maxRows) {
    throw new StatementValidationError(413, `PDF exceeds the ${maxRows}-transaction limit`);
  }

  return {
    records,
    rowsSkipped: Math.max(0, blocks.length - records.length),
    detectedBank,
    detectedFormat: 'PDF',
    preview: allTextLines.length > 0 ? 'text extracted' : '',
  };
}

// ============================================================================
// UNIFIED ENTRY POINT (Sniffs real content regardless of misleading bank file extension!)
// ============================================================================

export async function parseStatementFile(
  buffer: Buffer,
  filename: string,
  maxRows: number,
  options?: { password?: string },
): Promise<ParseStatementResult> {
  const lowerName = filename.toLowerCase();
  const headerAscii = buffer.slice(0, 1024).toString('latin1');

  // 1) PDF (by magic bytes %PDF- or .pdf extension)
  if (headerAscii.includes('%PDF-') || lowerName.endsWith('.pdf')) {
    return parsePdfStatement(buffer, maxRows, options);
  }

  // 2) Binary Excel (.xlsx ZIP magic PK\x03\x04 or legacy BIFF .xls OLE2 magic D0 CF 11 E0)
  const isZipXlsx = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  const isOleXls = buffer.length >= 4 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  if (isZipXlsx || isOleXls) {
    return parseExcelOrHtmlBuffer(buffer, maxRows, false);
  }

  // 3) HTML table disguised as .xls / .csv (very common in HDFC, ICICI, PNB, Canara, Union Bank portals!)
  const headText = decodeTextBuffer(buffer.slice(0, 8192)).trimStart();
  if (/^<(?:!doctype|html|head|body|table|meta|style)/i.test(headText) || (/<table\b/i.test(headText) && /<tr\b/i.test(headText))) {
    return parseExcelOrHtmlBuffer(buffer, maxRows, true);
  }

  // 4) Delimited text: .csv, .tsv, .txt, or tab-separated text saved with .xls extension (SBI!)
  if (
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.tsv') ||
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.xls') ||
    lowerName.endsWith('.xlsx')
  ) {
    return parseCsvStatement(buffer, maxRows);
  }

  throw new StatementValidationError(
    400,
    'Unsupported file type. Upload a CSV, Excel (.xls, .xlsx), TSV/TXT, or PDF bank statement.',
  );
}
