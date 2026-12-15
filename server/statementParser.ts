import { parse } from 'csv-parse/sync';
import { extractText } from 'unpdf';
import { categorize } from './categorize.ts';

export interface ParsedTransaction {
  date: string;
  description: string;
  amount: number;
  category: string;
}

export class StatementValidationError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const PDF_LINE_TRANSACTION_RE =
  /^(\d{2}[-/]\d{2}[-/]\d{4})\s+(.+?)\s+([\d,]+(?:\.\d{1,2})?)\((Dr|Cr)\)\s+[\d,]+(?:\.\d{1,2})?\((Dr|Cr)\)\s*$/i;

const STRICT_ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_FIRST_DATE_RE = /^(\d{2})[-/](\d{2})[-/](\d{4})$/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() + 1 === month &&
    probe.getUTCDate() === day
  );
}

function parseStrictIsoDate(value: string): string | null {
  const trimmed = String(value ?? '').trim();
  const match = STRICT_ISO_DATE_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseDayFirstDate(value: string): string | null {
  const trimmed = String(value ?? '').trim();
  const iso = parseStrictIsoDate(trimmed);
  if (iso) return iso;
  const match = DAY_FIRST_DATE_RE.exec(trimmed);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function parseMoney(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const cleaned = String(value)
    .replace(/,/g, '')
    .replace(/INR/g, '')
    .replace(/Rs\./g, '')
    .replace(/₹/g, '')
    .trim();
  if (!cleaned) return null;
  const amount = Number(cleaned);
  return Number.isFinite(amount) ? amount : null;
}

export function parseCsvStatement(buffer: Buffer, maxRows: number): {
  records: ParsedTransaction[];
  rowsSkipped: number;
} {
  let rawRows: string[][];
  try {
    rawRows = parse(buffer.toString('utf-8'), {
      skip_empty_lines: true,
      relax_column_count: true,
    }) as string[][];
  } catch {
    throw new StatementValidationError(400, 'CSV could not be read; check its format and encoding');
  }

  if (rawRows.length === 0) {
    throw new StatementValidationError(400, 'CSV could not be read; check its format and encoding');
  }

  const headers = rawRows[0].map((col) => String(col ?? '').replace(/^\uFEFF/, '').trim().toLowerCase());
  const seen = new Set<string>();
  for (const col of headers) {
    if (seen.has(col)) {
      throw new StatementValidationError(
        400,
        'CSV contains duplicate column names after trimming spaces and ignoring case.',
      );
    }
    seen.add(col);
  }

  for (const required of ['date', 'description', 'amount']) {
    if (!seen.has(required)) {
      throw new StatementValidationError(400, `Missing column: ${required}`);
    }
  }

  const dataRows = rawRows.slice(1);
  if (dataRows.length > maxRows) {
    throw new StatementValidationError(413, `CSV exceeds the ${maxRows}-row limit`);
  }

  const dateIdx = headers.indexOf('date');
  const descIdx = headers.indexOf('description');
  const amountIdx = headers.indexOf('amount');

  const records: ParsedTransaction[] = [];
  for (const row of dataRows) {
    const parsedDate = parseStrictIsoDate(row[dateIdx] ?? '');
    const description = String(row[descIdx] ?? '').trim();
    const rawAmount = String(row[amountIdx] ?? '').trim();
    const amount = rawAmount === '' ? Number.NaN : Number(rawAmount);

    if (!parsedDate || !description || !Number.isFinite(amount)) {
      continue;
    }

    records.push({
      date: parsedDate,
      description,
      amount,
      category: categorize(description),
    });
  }

  const rowsSkipped = dataRows.length - records.length;
  if (records.length === 0) {
    throw new StatementValidationError(422, 'No valid transactions were found in this CSV');
  }

  return { records, rowsSkipped };
}

export async function parsePdfStatement(buffer: Buffer, maxRows: number): Promise<{
  records: ParsedTransaction[];
  rowsSkipped: number;
  preview: string;
}> {
  let extractedText = '';
  try {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    extractedText = Array.isArray(result.text) ? result.text.join('\n') : String(result.text ?? '');
  } catch {
    throw new StatementValidationError(
      422,
      'PDF could not be read. Upload a valid text-based statement or CSV file.',
    );
  }

  const rawTransactions: Array<{ date: string; description: string; amount: number }> = [];
  for (const line of extractedText.split(/\r?\n/)) {
    const normalized = line.trim().replace(/\s+/g, ' ');
    const match = PDF_LINE_TRANSACTION_RE.exec(normalized);
    if (!match) continue;
    const [, dateStr, description, amountText, amountType] = match;
    const parsedAmount = parseMoney(amountText);
    if (parsedAmount === null) continue;
    const signedAmount = amountType.toLowerCase() === 'dr' ? -parsedAmount : parsedAmount;
    rawTransactions.push({
      date: dateStr.trim(),
      description: description.trim(),
      amount: Math.round(signedAmount * 100) / 100,
    });
  }

  if (rawTransactions.length === 0) {
    throw new StatementValidationError(
      422,
      'No transactions were found in this PDF. Please upload a text-based statement or CSV file.',
    );
  }

  const records: ParsedTransaction[] = [];
  for (const txn of rawTransactions) {
    const parsedDate = parseDayFirstDate(txn.date);
    const description = txn.description.trim();
    if (!parsedDate || !description) continue;
    records.push({
      date: parsedDate,
      description,
      amount: txn.amount,
      category: categorize(description),
    });
  }

  const rowsSkipped = rawTransactions.length - records.length;
  if (records.length === 0) {
    throw new StatementValidationError(
      422,
      'No transactions with valid dates and descriptions were found in this PDF',
    );
  }

  if (records.length > maxRows) {
    throw new StatementValidationError(413, `PDF exceeds the ${maxRows}-transaction limit`);
  }

  return {
    records,
    rowsSkipped,
    preview: extractedText.trim() ? 'text extracted' : '',
  };
}
