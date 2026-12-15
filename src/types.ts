export type PeriodRange = 'all' | '30d' | '90d' | 'ytd';
export type CurrencyCode = 'UNITS' | 'INR' | 'USD' | 'EUR' | 'GBP';

export type WorkspacePage =
  | 'Overview'
  | 'Transactions'
  | 'Budgets & Recurring'
  | 'Forecast & Alerts'
  | 'Import Statements'
  | 'Settings'
  | 'Admin Portal';

export interface UserProfile {
  id: number;
  name: string;
  email: string;
  role: 'user' | 'admin';
  is_active: boolean;
  currency: CurrencyCode;
}

export interface TransactionRow {
  id: number;
  date: string;
  description: string;
  amount: number;
  category: string;
}

export interface CategoryTotal {
  category: string;
  total: number;
}

export interface TrendPoint {
  month: string;
  total: number;
  income: number;
  expenses: number;
}

export interface SummaryData {
  total: number;
  total_expense: number;
  total_income: number;
  savings_percent: number;
}

export interface SpendingSplitData {
  weekday_expense: number;
  weekend_expense: number;
  weekend_percent: number;
}

export interface BudgetItem {
  category: string;
  limit: number;
  spent: number;
  remaining: number;
  percent_used: number;
  over_budget: boolean;
}

export interface BudgetSummaryData {
  active_month: string;
  items: BudgetItem[];
}

export interface RecurringExpenseItem {
  description: string;
  category: string;
  typical_amount: number;
  months_seen: number;
  last_date: string;
  cadence: 'Monthly' | 'Periodic';
}

export interface RecurringExpensesData {
  items: RecurringExpenseItem[];
  estimated_monthly_total: number;
}

export interface ForecastHistoricalPoint {
  month: string;
  total: number;
  transactions: number;
}

export interface ForecastEvaluation {
  available: boolean;
  periods: number;
  minimum_periods: number;
  method: string;
  mae: number | null;
  rmse: number | null;
  baseline_mae: number | null;
  baseline_rmse: number | null;
  reason: string | null;
}

export interface ForecastData {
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

export interface AnomalyData {
  flags: AnomalyFlag[];
  minimum_history: number;
  label: string;
  sparse_history_message: string;
}

export interface MulticlassMethodMetrics {
  sample_count: number;
  accuracy: number | null;
  precision_macro: number | null;
  recall_macro: number | null;
  f1_macro: number | null;
}

export interface ResearchEvaluationData {
  categorization: {
    data_origin: string;
    evaluation_label: string;
    methodology: string;
    dataset_size: number;
    training_size: number;
    evaluation_size: number;
    methods: Record<string, MulticlassMethodMetrics>;
    independent_synthetic_holdout: {
      evaluation_size: number;
      methodology: string;
      methods: Record<string, MulticlassMethodMetrics>;
      limitations: string;
    };
    limitations: string;
  };
  anomaly_detection: {
    methodology: string;
    evaluation_size: number;
    accuracy: number | null;
    precision: number | null;
    recall: number | null;
    f1: number | null;
    confusion_matrix: {
      true_negative: number;
      false_positive: number;
      false_negative: number;
      true_positive: number;
    };
    cases: Array<{
      date: string;
      description: string;
      category: string;
      amount: number;
      expected_anomaly: boolean;
      label_rationale: string;
      predicted_anomaly: boolean | null;
      assessment: string;
      historical_sample_size: number;
      explanation: string | null;
      historical_median: number | null;
      historical_mad: number | null;
      threshold_amount: number | null;
    }>;
    limitations: string;
  };
  data_scope: string;
}

export interface DashboardOverviewData {
  currency: CurrencyCode;
  summary: SummaryData;
  spending_split: SpendingSplitData;
  categories: CategoryTotal[];
  trend: TrendPoint[];
  insights: { insights: string[] };
  transactions: TransactionRow[];
  transactions_total: number;
  uncategorized_count: number;
  available_categories: string[];
  all_categories: string[];
  forecast: ForecastData;
  anomalies: AnomalyData;
  budgets: BudgetSummaryData;
  recurring_expenses: RecurringExpensesData;
  research_evaluation: ResearchEvaluationData;
}

export interface AdminOverviewData {
  total_users: number;
  active_users: number;
  inactive_users: number;
  admin_users: number;
  total_transactions: number;
}

export interface AdminUserRow extends UserProfile {
  transaction_count?: number;
}

export interface AdminUsersData {
  users: AdminUserRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface UploadResult {
  status: string;
  mode?: 'append' | 'replace';
  rows_loaded?: number;
  rows_skipped?: number;
  duplicates_skipped?: number;
  uncategorized_count?: number;
  total_transactions?: number;
  detected_bank?: string | null;
  detected_format?: string;
  preview?: string;
}
