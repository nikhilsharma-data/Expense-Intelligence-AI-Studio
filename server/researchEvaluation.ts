/**
 * Reproducible synthetic evaluations for the platform's analytics methods.
 * Faithful TypeScript port of research_evaluation.py.
 */
import { detectUnusualSpending } from './analytics.ts';

export const CATEGORIES = [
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
] as const;

const CATEGORIZATION_DATA: ReadonlyArray<readonly [string, string, 'train' | 'evaluation']> = [
  ['SALARY CREDIT ACME PAYROLL', 'Income', 'train'],
  ['MONTHLY SALARY DEPOSIT', 'Income', 'evaluation'],
  ['NEFT CR EMPLOYER', 'Income', 'evaluation'],
  ['HOUSE RENT TRANSFER', 'Rent', 'train'],
  ['LANDLORD RENT PAYMENT', 'Rent', 'evaluation'],
  ['MONTHLY HOUSE RENT', 'Rent', 'evaluation'],
  ['SWIGGY FOOD ORDER', 'Food', 'train'],
  ['ZOMATO DINNER ORDER', 'Food', 'evaluation'],
  ['CAFE LUNCH', 'Food', 'evaluation'],
  ['DMART GROCERY PURCHASE', 'Groceries', 'train'],
  ['SUPERMARKET GROCERIES', 'Groceries', 'evaluation'],
  ['RELIANCE FRESH SHOPPING', 'Groceries', 'evaluation'],
  ['UBER RIDE FARE', 'Transport', 'train'],
  ['METRO CARD RECHARGE', 'Transport', 'evaluation'],
  ['RAILWAY TICKET', 'Transport', 'evaluation'],
  ['PETROL PUMP FUEL', 'Fuel', 'train'],
  ['DIESEL STATION PAYMENT', 'Fuel', 'evaluation'],
  ['IOCL PETROL', 'Fuel', 'evaluation'],
  ['ELECTRICITY BILL', 'Utilities', 'train'],
  ['BROADBAND INTERNET BILL', 'Utilities', 'evaluation'],
  ['AIRTEL MOBILE BILL', 'Utilities', 'evaluation'],
  ['PHARMACY MEDICINE', 'Healthcare', 'train'],
  ['CLINIC DOCTOR VISIT', 'Healthcare', 'evaluation'],
  ['HOSPITAL LAB TEST', 'Healthcare', 'evaluation'],
  ['HOMEINSURE PREMIUM', 'Insurance', 'train'],
  ['ZENITHINSURE POLICY', 'Insurance', 'evaluation'],
  ['LIFE INSURANCE PREMIUM', 'Insurance', 'evaluation'],
  ['MUTUAL FUND SIP', 'Investments', 'train'],
  ['ZERODHA EQUITY INVESTMENT', 'Investments', 'evaluation'],
  ['NPS CONTRIBUTION', 'Investments', 'evaluation'],
  ['NETFLIX SUBSCRIPTION', 'Subscriptions', 'train'],
  ['SPOTIFY PREMIUM', 'Subscriptions', 'evaluation'],
  ['YOUTUBE STREAMING', 'Subscriptions', 'evaluation'],
  ['AMAZON ORDER', 'Shopping', 'train'],
  ['FLIPKART PURCHASE', 'Shopping', 'evaluation'],
  ['MYNTRA RETAIL', 'Shopping', 'evaluation'],
  ['HOME LOAN EMI', 'EMI & Loans', 'train'],
  ['PERSONAL LOAN PAYMENT', 'EMI & Loans', 'evaluation'],
  ['VEHICLELOAN INSTALLMENT', 'EMI & Loans', 'evaluation'],
  ['CREDIT CARD PAYMENT', 'Credit Card Payment', 'train'],
  ['CC9876 SETTLEMENT', 'Credit Card Payment', 'evaluation'],
  ['MOPSOTHDRCARD BILL', 'Credit Card Payment', 'evaluation'],
  ['ATM CASH WDL', 'Cash Withdrawal', 'train'],
  ['CASH WITHDRAWAL', 'Cash Withdrawal', 'evaluation'],
  ['ATL/ BRANCH WITHDRAWAL', 'Cash Withdrawal', 'evaluation'],
  ['APEX MOTORS SERVICE', 'Vehicle', 'train'],
  ['GARAGE REPAIR', 'Vehicle', 'evaluation'],
  ['VEHICLE MAINTENANCE', 'Vehicle', 'evaluation'],
  ['UPI TRANSFER FRIEND', 'Transfers', 'train'],
  ['PAYTM WALLET TRANSFER', 'Transfers', 'evaluation'],
  ['NEFT DR TRANSFER', 'Transfers', 'evaluation'],
  ['SMS ALERT FEE', 'Bank Charges', 'train'],
  ['MIN BAL CHARGE', 'Bank Charges', 'evaluation'],
  ['SERVICE CHARGE PENALTY', 'Bank Charges', 'evaluation'],
  ['UNKNOWN MERCHANT 42', 'Others', 'train'],
  ['COMMUNITY DONATION', 'Others', 'evaluation'],
  ['CITY LIBRARY CONTRIBUTION', 'Others', 'evaluation'],
];

const CATEGORIZATION_INDEPENDENT_DATA: ReadonlyArray<readonly [string, string]> = [
  ['ACME PAYROLL REF 7841', 'Income'],
  ['EMPLOYER CREDIT MONTHLY 2640', 'Income'],
  ['LEASE 12B MAY 2026', 'Rent'],
  ['RESIDENCE OCCUPANCY 8F', 'Rent'],
  ['KHANA JUNCTION POS 9482', 'Food'],
  ['URBAN TANDOOR CARD 1138', 'Food'],
  ['FRESHCART ORDER 491', 'Groceries'],
  ['GREENBASKET WEEKLY 72', 'Groceries'],
  ['CITYRIDE TRIP 8841', 'Transport'],
  ['COMMUTER PASS REF 1120', 'Transport'],
  ['SHELL V-POWER STATION 388', 'Fuel'],
  ['FORECOURT RECEIPT PUMP 0261', 'Fuel'],
  ['AQUAGRID ACCT 5503', 'Utilities'],
  ['NORTHLINE POWER ACCT 3382', 'Utilities'],
  ['APOLLO RX ORDER 075', 'Healthcare'],
  ['CITYCARE OUTPATIENT REF 2516', 'Healthcare'],
  ['TATA AIG POLICY 0309', 'Insurance'],
  ['LIFE COVER REF 6017', 'Insurance'],
  ['NIFTY50 AUTO-DEBIT 918', 'Investments'],
  ['BSE ETF ALLOTMENT 317', 'Investments'],
  ['CLOUDBOX RECURRING PLAN 492', 'Subscriptions'],
  ['VIMEO CREATOR PLAN 217', 'Subscriptions'],
  ['DECATHLON ORDER 7735', 'Shopping'],
  ['UNIQLO POS 0832', 'Shopping'],
  ['HOMEFINANCE INSTALMENT 12 OF 36', 'EMI & Loans'],
  ['AUTO FINANCE REPAYMENT 5042', 'EMI & Loans'],
  ['VISA AUTOPAY STATEMENT 83', 'Credit Card Payment'],
  ['AMEX BALANCE SETTLEMENT 2801', 'Credit Card Payment'],
  ['BRANCH COUNTER PAYOUT 024', 'Cash Withdrawal'],
  ['CASH DISPENSER TXN 883', 'Cash Withdrawal'],
  ['TIRE ALIGNMENT INVOICE 440', 'Vehicle'],
  ['AUTOCARE REPAIR 6192', 'Vehicle'],
  ['BENEFICIARY SWEEP TO A KUMAR', 'Transfers'],
  ['BENEFICIARY PAYOUT BANK REF 31', 'Transfers'],
  ['LEDGER MAINTENANCE DEBIT 240', 'Bank Charges'],
  ['ACCOUNT UPKEEP MONTHLY 18', 'Bank Charges'],
  ['CITY MUSEUM ENTRY 02', 'Others'],
  ['COMMUNITY THEATER TICKET 61', 'Others'],
];

const ANOMALY_REFERENCES: ReadonlyArray<readonly [string, string, string, number]> = [
  ['2026-01-01', 'food-reference-1', 'Food', -10],
  ['2026-01-02', 'food-reference-2', 'Food', -10],
  ['2026-01-03', 'food-reference-3', 'Food', -10],
  ['2026-01-01', 'ride-reference-1', 'Transport', -35],
  ['2026-01-02', 'ride-reference-2', 'Transport', -50],
  ['2026-01-03', 'ride-reference-3', 'Transport', -65],
  ['2026-01-01', 'market-reference-1', 'Groceries', -30],
  ['2026-01-02', 'market-reference-2', 'Groceries', -35],
  ['2026-01-03', 'market-reference-3', 'Groceries', -40],
  ['2026-01-01', 'shop-reference-1', 'Shopping', -100],
  ['2026-01-02', 'shop-reference-2', 'Shopping', -120],
  ['2026-01-03', 'shop-reference-3', 'Shopping', -140],
  ['2026-01-01', 'utility-reference-1', 'Utilities', -20],
  ['2026-01-02', 'utility-reference-2', 'Utilities', -35],
  ['2026-01-01', 'insurance-reference-1', 'Insurance', -25],
];

const ANOMALY_TARGETS: ReadonlyArray<readonly [string, string, string, number, boolean, string]> = [
  ['2026-01-04', 'food-ordinary-meal', 'Food', -18, false, 'Routine meal'],
  ['2026-01-05', 'food-disputed-group-charge', 'Food', -95, true, 'Manually labeled disputed charge'],
  ['2026-01-06', 'food-catering-order', 'Food', -180, true, 'Manually labeled unusual catering order'],
  ['2026-01-04', 'ride-ordinary-fare', 'Transport', -70, false, 'Routine fare'],
  ['2026-01-05', 'ride-disputed-fare', 'Transport', -115, true, 'Manually labeled disputed fare'],
  ['2026-01-06', 'ride-rare-route-fare', 'Transport', -180, true, 'Manually labeled unusual route fare'],
  ['2026-01-04', 'market-legitimate-stock-up', 'Groceries', -95, false, 'Legitimate household stock-up'],
  ['2026-01-04', 'shop-planned-appliance', 'Shopping', -220, false, 'Planned household purchase'],
  ['2026-01-03', 'utility-unexpected-debit', 'Utilities', -500, true, 'Manually labeled unexpected debit'],
  ['2026-01-02', 'insurance-unexpected-debit', 'Insurance', -500, true, 'Manually labeled unexpected debit'],
];

const ANOMALY_FUTURE_CONTEXT: ReadonlyArray<readonly [string, string, string, number]> = [
  ['2026-01-07', 'food-future-context', 'Food', -10000],
];

function round4(val: number): number {
  return Math.round((val + Number.EPSILON) * 10000) / 10000;
}

function tokenize(text: string): string[] {
  return String(text).toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

class MultinomialNaiveBayes {
  private documentCounts = new Map<string, number>();
  private tokenCounts = new Map<string, Map<string, number>>();
  private totalTokens = new Map<string, number>();
  private vocabulary = new Set<string>();
  private labels: string[] = [];
  private totalDocuments = 0;

  fit(rows: ReadonlyArray<readonly [string, string]>): this {
    for (const [text, label] of rows) {
      const tokens = tokenize(text);
      this.documentCounts.set(label, (this.documentCounts.get(label) ?? 0) + 1);
      let labelTokens = this.tokenCounts.get(label);
      if (!labelTokens) {
        labelTokens = new Map<string, number>();
        this.tokenCounts.set(label, labelTokens);
      }
      for (const token of tokens) {
        labelTokens.set(token, (labelTokens.get(token) ?? 0) + 1);
        this.vocabulary.add(token);
      }
      this.totalTokens.set(label, (this.totalTokens.get(label) ?? 0) + tokens.length);
    }
    this.labels = Array.from(this.documentCounts.keys()).sort();
    this.totalDocuments = Array.from(this.documentCounts.values()).reduce((a, b) => a + b, 0);
    return this;
  }

  predict(text: string): string {
    const tokens = tokenize(text);
    const vocabSize = Math.max(1, this.vocabulary.size);
    let bestLabel = this.labels[0];
    let bestScore = -Infinity;

    for (const label of this.labels) {
      const denominator = (this.totalTokens.get(label) ?? 0) + vocabSize;
      let score = Math.log((this.documentCounts.get(label) ?? 0) / this.totalDocuments);
      const labelTokens = this.tokenCounts.get(label);
      for (const token of tokens) {
        const count = labelTokens?.get(token) ?? 0;
        score += Math.log((count + 1) / denominator);
      }
      if (score > bestScore) {
        bestScore = score;
        bestLabel = label;
      }
    }
    return bestLabel;
  }
}

function multiclassMetrics(actual: string[], predicted: string[], labels: readonly string[]) {
  const matrix: Record<string, Record<string, number>> = {};
  for (const label of labels) {
    matrix[label] = {};
    for (const guess of labels) {
      matrix[label][guess] = 0;
    }
  }
  for (let i = 0; i < actual.length; i += 1) {
    matrix[actual[i]][predicted[i]] += 1;
  }

  const perClass: Record<string, { precision: number; recall: number; f1: number; support: number }> = {};
  for (const label of labels) {
    const tp = matrix[label][label];
    let fp = 0;
    let fn = 0;
    let support = 0;
    for (const other of labels) {
      support += matrix[label][other];
      if (other !== label) {
        fp += matrix[other][label];
        fn += matrix[label][other];
      }
    }
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    perClass[label] = {
      precision: round4(precision),
      recall: round4(recall),
      f1: round4(f1),
      support,
    };
  }

  const count = actual.length;
  const correct = actual.reduce((acc, a, i) => acc + (a === predicted[i] ? 1 : 0), 0);
  const perClassValues = Object.values(perClass);

  return {
    sample_count: count,
    accuracy: count > 0 ? round4(correct / count) : null,
    precision_macro:
      labels.length > 0
        ? round4(perClassValues.reduce((a, r) => a + r.precision, 0) / labels.length)
        : null,
    recall_macro:
      labels.length > 0
        ? round4(perClassValues.reduce((a, r) => a + r.recall, 0) / labels.length)
        : null,
    f1_macro:
      labels.length > 0
        ? round4(perClassValues.reduce((a, r) => a + r.f1, 0) / labels.length)
        : null,
    per_class: perClass,
    confusion_matrix: matrix,
  };
}

export function evaluateCategorization(ruleCategorizer: (desc: string) => string) {
  const training = CATEGORIZATION_DATA.filter(([, , split]) => split === 'train').map(
    ([text, label]) => [text, label] as const,
  );
  const holdout = CATEGORIZATION_DATA.filter(([, , split]) => split === 'evaluation').map(
    ([text, label]) => [text, label] as const,
  );

  const labels = [...CATEGORIES];
  const actual = holdout.map(([, label]) => label);
  const rulePredictions = holdout.map(([text]) => ruleCategorizer(text));
  const nb = new MultinomialNaiveBayes().fit(training);
  const nbPredictions = holdout.map(([text]) => nb.predict(text));

  const distribution: Record<string, number> = {};
  for (const [, label] of CATEGORIZATION_DATA) {
    distribution[label] = (distribution[label] ?? 0) + 1;
  }

  const independentActual = CATEGORIZATION_INDEPENDENT_DATA.map(([, label]) => label);
  const independentDist: Record<string, number> = {};
  for (const [, label] of CATEGORIZATION_INDEPENDENT_DATA) {
    independentDist[label] = (independentDist[label] ?? 0) + 1;
  }

  return {
    data_origin: 'Synthetic, manually labelled examples; not real bank data.',
    evaluation_label: 'Rule-vocabulary coverage check; not an independent generalization estimate.',
    methodology:
      'Fixed category-stratified holdout: one synthetic training description and two evaluation descriptions per category. The naive Bayes vocabulary and token counts are learned from training descriptions only. No random split is used.',
    dataset_size: CATEGORIZATION_DATA.length,
    training_size: training.length,
    evaluation_size: holdout.length,
    category_distribution: distribution,
    methods: {
      keyword_rules_baseline: multiclassMetrics(actual, rulePredictions, labels),
      multinomial_naive_bayes: multiclassMetrics(actual, nbPredictions, labels),
    },
    independent_synthetic_holdout: {
      data_origin:
        'Separately authored synthetic transaction descriptions with manually assigned intended categories.',
      methodology:
        "Fixed 38-description challenge holdout, two examples per supported category. Labels were assigned from the intended transaction context before scoring; descriptions avoid the current keyword rules' explicit terms. The naive Bayes model uses the same 19 training examples as the coverage check.",
      dataset_size: CATEGORIZATION_INDEPENDENT_DATA.length,
      evaluation_size: CATEGORIZATION_INDEPENDENT_DATA.length,
      category_distribution: independentDist,
      methods: {
        keyword_rules_baseline: multiclassMetrics(
          independentActual,
          CATEGORIZATION_INDEPENDENT_DATA.map(([text]) => ruleCategorizer(text)),
          labels,
        ),
        multinomial_naive_bayes: multiclassMetrics(
          independentActual,
          CATEGORIZATION_INDEPENDENT_DATA.map(([text]) => nb.predict(text)),
          labels,
        ),
      },
      limitations:
        'This small synthetic challenge set is deliberately outside the current rule vocabulary. It probes vocabulary dependence but does not establish performance on real statements, new banks, or population data.',
    },
    limitations:
      'This small synthetic set exercises known rule vocabulary and does not estimate performance on real statements, unseen banks, or changing merchant names.',
  };
}

export function evaluateAnomalyDetection() {
  const targetRows = ANOMALY_TARGETS.map(
    ([d, desc, cat, amt]) => [d, desc, cat, amt] as [string, string, string, number],
  );
  const rows: Array<[string, string, string, number]> = [
    ...ANOMALY_REFERENCES.map(([d, desc, cat, amt]) => [d, desc, cat, amt] as [string, string, string, number]),
    ...targetRows,
    ...ANOMALY_FUTURE_CONTEXT.map(([d, desc, cat, amt]) => [d, desc, cat, amt] as [string, string, string, number]),
  ];

  const result = detectUnusualSpending(rows);
  const flagKey = (d: string, desc: string, cat: string, amt: number) =>
    `${d}|${desc}|${cat}|${Math.round(amt * 100)}`;

  const flagMap = new Map(
    result.flags.map((item) => [flagKey(item.date, item.description, item.category, item.amount), item]),
  );

  const expected: boolean[] = [];
  const predicted: boolean[] = [];
  const cases = [];

  for (const [txnDate, description, category, signedAmount, label, rationale] of ANOMALY_TARGETS) {
    const key = flagKey(txnDate, description, category, Math.abs(signedAmount));
    const historyCount = rows.filter(
      ([priorDate, , priorCategory, priorAmount]) =>
        priorCategory === category && priorDate < txnDate && priorAmount < 0,
    ).length;
    const assessment = historyCount >= 3 ? 'scored' : 'insufficient_history';
    const flag = flagMap.get(key) ?? null;
    const prediction = assessment === 'scored' ? flag !== null : null;

    if (assessment === 'scored' && prediction !== null) {
      expected.push(label);
      predicted.push(prediction);
    }

    cases.push({
      date: txnDate,
      description,
      category,
      amount: Math.abs(signedAmount),
      expected_anomaly: label,
      label_rationale: rationale,
      predicted_anomaly: prediction,
      assessment,
      historical_sample_size: flag ? flag.historical_sample_size : historyCount,
      explanation: flag ? flag.reason : null,
      historical_median: flag ? flag.historical_median : null,
      historical_mad: flag ? flag.historical_mad : null,
      threshold_amount: flag ? flag.threshold_amount : null,
    });
  }

  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < expected.length; i += 1) {
    if (expected[i] && predicted[i]) tp += 1;
    else if (!expected[i] && !predicted[i]) tn += 1;
    else if (!expected[i] && predicted[i]) fp += 1;
    else fn += 1;
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const count = expected.length;

  const categoryDist: Record<string, number> = {};
  for (const [, , cat] of ANOMALY_TARGETS) {
    categoryDist[cat] = (categoryDist[cat] ?? 0) + 1;
  }

  return {
    data_origin: 'Synthetic labelled transactions; not real user or bank data.',
    methodology:
      "Fixed scenarios have explicit context labels assigned independently of the detector. They include zero and nonzero MAD histories, borderline and moderate amounts, an expected false alarm, and two expected anomalies with insufficient history. Insufficient-history targets are reported but excluded from precision/recall/F1; only prior same-category transactions can contribute to a target's history.",
    dataset_size: rows.length,
    labelled_target_count: ANOMALY_TARGETS.length,
    evaluation_size: count,
    unscored_insufficient_history: ANOMALY_TARGETS.length - count,
    coverage: ANOMALY_TARGETS.length > 0 ? round4(count / ANOMALY_TARGETS.length) : null,
    category_distribution: categoryDist,
    cases,
    accuracy: count > 0 ? round4((tp + tn) / count) : null,
    precision: round4(precision),
    recall: round4(recall),
    f1: round4(f1),
    confusion_matrix: {
      true_negative: tn,
      false_positive: fp,
      false_negative: fn,
      true_positive: tp,
    },
    limitations:
      'Synthetic cases use deliberately separated normal and unusual amounts and do not estimate real-world detection performance or false-alarm rates.',
  };
}
