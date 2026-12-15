/**
 * Deterministic forecasting and unusual-spending explanations.
 * Faithful TypeScript port of analytics.py.
 */

export interface ForecastHistoricalPoint {
  month: string;
  total: number;
  transactions: number;
}

export interface ForecastEvaluationSplit {
  train_through: string;
  test_month: string;
  forecast: number;
  baseline_forecast: number;
  actual: number;
}

export interface ForecastEvaluation {
  available: boolean;
  periods: number;
  minimum_periods: number;
  method: string;
  splits: ForecastEvaluationSplit[];
  mae: number | null;
  rmse: number | null;
  baseline_mae: number | null;
  baseline_rmse: number | null;
  reason: string | null;
}

export interface ForecastResult {
  horizon_months: number;
  history_months: number;
  history_transactions: number;
  historical_actuals: ForecastHistoricalPoint[];
  currency: string;
  evaluation: ForecastEvaluation;
  available: boolean;
  reason: string | null;
  method: string;
  forecast_month: string | null;
  forecast_amount: number | null;
  baseline_amount: number | null;
  limitations?: string;
}

export interface AnomalyFlag {
  date: string;
  description: string;
  category: string;
  amount: number;
  possible_anomaly: boolean;
  historical_sample_size: number;
  historical_median: number;
  historical_mad: number;
  threshold_amount: number;
  robust_deviation: number | null;
  reason: string;
}

export interface AnomalyResult {
  flags: AnomalyFlag[];
  minimum_history: number;
  label: string;
  sparse_history_message: string;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function parseIsoDateParts(value: string | Date): { year: number; month: number; day: number; iso: string } | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = value.getUTCMonth() + 1;
    const day = value.getUTCDate();
    return {
      year,
      month,
      day,
      iso: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }
  if (typeof value === 'string') {
    const match = ISO_DATE_RE.exec(value.slice(0, 10));
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
      probe.getUTCFullYear() !== year ||
      probe.getUTCMonth() + 1 !== month ||
      probe.getUTCDate() !== day
    ) {
      return null;
    }
    return { year, month, day, iso: `${match[1]}-${match[2]}-${match[3]}` };
  }
  return null;
}

function monthlySeries(rows: Array<[string | Date, number]>): {
  points: ForecastHistoricalPoint[];
  amounts: number[];
  transactionCount: number;
} {
  const totals = new Map<string, number>();
  const transactionCounts = new Map<string, number>();
  let minYear = Infinity;
  let minMonth = Infinity;
  let maxYear = -Infinity;
  let maxMonth = -Infinity;

  for (const [rawDate, rawAmount] of rows) {
    const parsed = parseIsoDateParts(rawDate);
    const amount = Number(rawAmount);
    if (!parsed || !Number.isFinite(amount) || amount >= 0) {
      continue;
    }
    const key = `${parsed.year}-${parsed.month}`;
    totals.set(key, (totals.get(key) ?? 0) + Math.abs(amount));
    transactionCounts.set(key, (transactionCounts.get(key) ?? 0) + 1);

    if (parsed.year < minYear || (parsed.year === minYear && parsed.month < minMonth)) {
      minYear = parsed.year;
      minMonth = parsed.month;
    }
    if (parsed.year > maxYear || (parsed.year === maxYear && parsed.month > maxMonth)) {
      maxYear = parsed.year;
      maxMonth = parsed.month;
    }
  }

  if (totals.size === 0) {
    return { points: [], amounts: [], transactionCount: 0 };
  }

  const points: ForecastHistoricalPoint[] = [];
  const amounts: number[] = [];
  let totalTransactions = 0;
  let year = minYear;
  let month = minMonth;

  while (year < maxYear || (year === maxYear && month <= maxMonth)) {
    const key = `${year}-${month}`;
    const total = totals.get(key) ?? 0;
    const count = transactionCounts.get(key) ?? 0;
    points.push({
      month: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`,
      total: roundTo(total, 2),
      transactions: count,
    });
    amounts.push(total);
    totalTransactions += count;

    if (month === 12) {
      year += 1;
      month = 1;
    } else {
      month += 1;
    }
  }

  return { points, amounts, transactionCount: totalTransactions };
}

export function evaluateMonthlyForecast(
  months: string[],
  values: number[],
  window = 3,
  minimumPeriods = 2,
): ForecastEvaluation {
  const predictions: number[] = [];
  const baselinePredictions: number[] = [];
  const actuals: number[] = [];
  const splits: ForecastEvaluationSplit[] = [];

  for (let targetIndex = 2; targetIndex < values.length; targetIndex += 1) {
    const trainStart = Math.max(0, targetIndex - window);
    const trainValues = values.slice(trainStart, targetIndex);
    if (trainValues.length === 0) continue;

    const predicted = trainValues.reduce((acc, v) => acc + v, 0) / trainValues.length;
    const baseline = values[targetIndex - 1];
    const actual = values[targetIndex];

    predictions.push(predicted);
    baselinePredictions.push(baseline);
    actuals.push(actual);
    splits.push({
      train_through: months[targetIndex - 1],
      test_month: months[targetIndex],
      forecast: roundTo(predicted, 2),
      baseline_forecast: roundTo(baseline, 2),
      actual: roundTo(actual, 2),
    });
  }

  const available = actuals.length >= minimumPeriods;
  const result: ForecastEvaluation = {
    available,
    periods: actuals.length,
    minimum_periods: minimumPeriods,
    method: 'Chronological expanding-origin evaluation; each target uses earlier months only.',
    splits,
    mae: null,
    rmse: null,
    baseline_mae: null,
    baseline_rmse: null,
    reason: null,
  };

  if (!available) {
    result.reason = `At least ${minimumPeriods} held-out months are required to report metrics; ${actuals.length} available.`;
    return result;
  }

  const computeErrors = (predicted: number[]): [number, number] => {
    const residuals = actuals.map((actual, i) => actual - predicted[i]);
    const mae = residuals.reduce((acc, v) => acc + Math.abs(v), 0) / residuals.length;
    const rmse = Math.sqrt(residuals.reduce((acc, v) => acc + v * v, 0) / residuals.length);
    return [roundTo(mae, 2), roundTo(rmse, 2)];
  };

  const [mae, rmse] = computeErrors(predictions);
  const [baselineMae, baselineRmse] = computeErrors(baselinePredictions);
  result.mae = mae;
  result.rmse = rmse;
  result.baseline_mae = baselineMae;
  result.baseline_rmse = baselineRmse;
  return result;
}

export function monthlySpendingForecast(
  rows: Array<[string | Date, number]>,
  minimumHistory = 3,
  window = 3,
  minimumEvaluationPeriods = 2,
): ForecastResult {
  const { points: history, amounts: values, transactionCount } = monthlySeries(rows);
  const evaluation = evaluateMonthlyForecast(
    history.map((item) => item.month),
    values,
    window,
    minimumEvaluationPeriods,
  );

  if (values.length < minimumHistory) {
    return {
      horizon_months: 1,
      history_months: history.length,
      history_transactions: transactionCount,
      historical_actuals: history,
      currency: 'Unknown; amounts are shown in imported units.',
      evaluation,
      available: false,
      reason: `A forecast needs at least ${minimumHistory} calendar months of expense history; ${values.length} available. Missing months between transactions count as zero.`,
      method: `A one-month forecast uses the arithmetic mean of up to the latest ${window} calendar months.`,
      forecast_month: null,
      forecast_amount: null,
      baseline_amount: null,
    };
  }

  const recent = values.slice(-window);
  const [lastYearStr, lastMonthStr] = history[history.length - 1].month.split('-');
  const lastYear = Number(lastYearStr);
  const lastMonth = Number(lastMonthStr);
  const nextYear = lastMonth === 12 ? lastYear + 1 : lastYear;
  const nextMonthNum = lastMonth === 12 ? 1 : lastMonth + 1;
  const nextMonth = `${String(nextYear).padStart(4, '0')}-${String(nextMonthNum).padStart(2, '0')}`;
  const meanRecent = recent.reduce((acc, v) => acc + v, 0) / recent.length;

  return {
    horizon_months: 1,
    history_months: history.length,
    history_transactions: transactionCount,
    historical_actuals: history,
    currency: 'Unknown; amounts are shown in imported units.',
    evaluation,
    available: true,
    reason: null,
    forecast_month: nextMonth,
    forecast_amount: roundTo(meanRecent, 2),
    baseline_amount: roundTo(values[values.length - 1], 2),
    method: `One month ahead: arithmetic mean of the latest ${recent.length} calendar months of expenses, including zero-spend months. The baseline uses the last observed month.`,
    limitations: 'Small-sample historical estimate. It has no confidence interval or accuracy guarantee.',
  };
}

function medianSorted(values: number[]): number {
  const middle = Math.floor(values.length / 2);
  if (values.length % 2 === 1) {
    return values[middle];
  }
  return (values[middle - 1] + values[middle]) / 2;
}

function medianAbsoluteDeviation(values: number[], center: number): number {
  const deviations = values.map((v) => Math.abs(v - center)).sort((a, b) => a - b);
  return medianSorted(deviations);
}

function insort(arr: number[], value: number): void {
  let low = 0;
  let high = arr.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (arr[mid] <= value) low = mid + 1;
    else high = mid;
  }
  arr.splice(low, 0, value);
}

export function detectUnusualSpending(
  rows: Array<[string | Date, string, string, number]>,
  minimumHistory = 3,
  threshold = 3.5,
): AnomalyResult {
  const transactions: Array<{
    date: string;
    description: string;
    category: string;
    amount: number;
  }> = [];

  for (const [rawDate, rawDescription, rawCategory, rawAmount] of rows) {
    const parsed = parseIsoDateParts(rawDate);
    const amount = Number(rawAmount);
    if (!parsed || !Number.isFinite(amount) || amount >= 0) {
      continue;
    }
    transactions.push({
      date: parsed.iso,
      description: String(rawDescription ?? ''),
      category: String(rawCategory || 'Others'),
      amount: Math.abs(amount),
    });
  }

  transactions.sort((a, b) => a.date.localeCompare(b.date));

  const flags: AnomalyFlag[] = [];
  const histories = new Map<string, number[]>();
  const pending: Array<[string, number]> = [];
  let activeDate: string | null = null;

  const addPendingToHistory = () => {
    for (const [category, amount] of pending) {
      let arr = histories.get(category);
      if (!arr) {
        arr = [];
        histories.set(category, arr);
      }
      insort(arr, amount);
    }
    pending.length = 0;
  };

  for (const txn of transactions) {
    if (activeDate !== null && txn.date !== activeDate) {
      addPendingToHistory();
    }
    activeDate = txn.date;

    const history = histories.get(txn.category) ?? [];
    if (history.length < minimumHistory) {
      pending.push([txn.category, txn.amount]);
      continue;
    }

    const center = medianSorted(history);
    const mad = medianAbsoluteDeviation(history, center);
    const scale = 1.4826 * mad;

    let thresholdAmount: number;
    let score: number | null;
    let unusual: boolean;
    let thresholdReason: string;

    if (scale === 0) {
      thresholdAmount = Math.max(center * 2, center + 100);
      score = null;
      unusual = txn.amount > thresholdAmount;
      thresholdReason = `amount above ${thresholdAmount.toFixed(2)} (zero historical MAD rule)`;
    } else {
      thresholdAmount = center + threshold * scale;
      score = (txn.amount - center) / scale;
      unusual = score >= threshold;
      thresholdReason = `robust deviation at least ${threshold.toFixed(1)}`;
    }

    if (unusual) {
      flags.push({
        ...txn,
        possible_anomaly: true,
        historical_sample_size: history.length,
        historical_median: roundTo(center, 2),
        historical_mad: roundTo(mad, 2),
        threshold_amount: roundTo(thresholdAmount, 2),
        robust_deviation: score === null ? null : roundTo(score, 2),
        reason: `${txn.category} amount ${txn.amount.toFixed(2)} exceeds the ${thresholdReason}; reference: ${history.length} earlier same-category transactions, median ${center.toFixed(2)}, MAD ${mad.toFixed(2)}. This is a possible unusual expense, not confirmed fraud.`,
      });
    }

    pending.push([txn.category, txn.amount]);
  }

  addPendingToHistory();

  return {
    flags,
    minimum_history: minimumHistory,
    label: 'Possible unusual spending only; flags are not confirmed fraud.',
    sparse_history_message: `At least ${minimumHistory} earlier same-category transactions are required before a flag can be considered.`,
  };
}

export interface RecurringExpenseItem {
  description: string;
  category: string;
  typical_amount: number;
  months_seen: number;
  last_date: string;
  cadence: 'Monthly' | 'Periodic';
}

export interface RecurringExpensesResult {
  items: RecurringExpenseItem[];
  estimated_monthly_total: number;
}

const KNOWN_RECURRING_CATEGORIES = new Set([
  'Rent',
  'Subscriptions',
  'EMI & Loans',
  'Insurance',
  'Utilities',
  'Investments',
]);

export function detectRecurringExpenses(
  rows: Array<[string, string, string, number]>,
): RecurringExpensesResult {
  interface GroupBucket {
    displayDescription: string;
    category: string;
    months: Set<string>;
    amounts: number[];
    lastDate: string;
  }

  const buckets = new Map<string, GroupBucket>();

  for (const [rawDate, rawDesc, rawCat, rawAmount] of rows) {
    const parsed = parseIsoDateParts(rawDate);
    const amount = Number(rawAmount);
    if (!parsed || !Number.isFinite(amount) || amount >= 0) continue;

    const cleanDesc = String(rawDesc ?? '').trim();
    if (!cleanDesc) continue;
    const normKey = cleanDesc.toUpperCase().replace(/\d{3,}/g, '#').replace(/\s+/g, ' ');
    const ym = parsed.iso.slice(0, 7);
    const absAmount = Math.abs(amount);

    let bucket = buckets.get(normKey);
    if (!bucket) {
      bucket = {
        displayDescription: cleanDesc,
        category: String(rawCat || 'Others'),
        months: new Set(),
        amounts: [],
        lastDate: parsed.iso,
      };
      buckets.set(normKey, bucket);
    }
    bucket.months.add(ym);
    bucket.amounts.push(absAmount);
    if (parsed.iso > bucket.lastDate) {
      bucket.lastDate = parsed.iso;
      bucket.displayDescription = cleanDesc;
      bucket.category = String(rawCat || 'Others');
    }
  }

  const items: RecurringExpenseItem[] = [];
  for (const bucket of buckets.values()) {
    const monthsSeen = bucket.months.size;
    if (monthsSeen < 2) continue;

    const sortedAmounts = [...bucket.amounts].sort((a, b) => a - b);
    const medianAmount = medianSorted(sortedAmounts);
    const maxDeviation = sortedAmounts.reduce(
      (max, val) => Math.max(max, Math.abs(val - medianAmount) / Math.max(1, medianAmount)),
      0,
    );

    const isConsistentAmount = maxDeviation <= 0.25;
    const isRecurringCategory = KNOWN_RECURRING_CATEGORIES.has(bucket.category);
    if (!isConsistentAmount && !isRecurringCategory) continue;

    // Check if the distinct months are mostly consecutive
    const sortedMonths = Array.from(bucket.months).sort();
    let consecutiveGaps = 0;
    for (let i = 1; i < sortedMonths.length; i += 1) {
      const [y1, m1] = sortedMonths[i - 1].split('-').map(Number);
      const [y2, m2] = sortedMonths[i].split('-').map(Number);
      const diff = (y2 - y1) * 12 + (m2 - m1);
      if (diff === 1) consecutiveGaps += 1;
    }
    const cadence: 'Monthly' | 'Periodic' =
      consecutiveGaps >= Math.max(1, sortedMonths.length - 2) ? 'Monthly' : 'Periodic';

    items.push({
      description: bucket.displayDescription,
      category: bucket.category,
      typical_amount: roundTo(medianAmount, 2),
      months_seen: monthsSeen,
      last_date: bucket.lastDate,
      cadence,
    });
  }

  items.sort((a, b) => b.typical_amount - a.typical_amount);
  const estimatedMonthlyTotal = roundTo(
    items
      .filter((item) => item.cadence === 'Monthly')
      .reduce((sum, item) => sum + item.typical_amount, 0),
    2,
  );

  return {
    items,
    estimated_monthly_total: estimatedMonthlyTotal,
  };
}
