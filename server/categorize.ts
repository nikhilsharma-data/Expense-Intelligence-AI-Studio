const CATEGORY_RULES: ReadonlyArray<readonly [string, readonly string[]]> = [
  [
    'Income',
    [
      'SALARY',
      'NEFT CR',
      'IMPS FROM',
      'CASH DEP',
      'CREDIT INTEREST',
      'INTEREST CAPITALISED',
      'FREELANCE PAYMENT',
      'REFUND',
      'REV-',
      'REVERSAL',
      'INT.PD',
      'INTEREST PAID',
      'DIVIDEND',
      'CASHBACK',
      'BY SALARY',
    ],
  ],
  ['Rent', ['RENT', 'HOUSE RENT', 'LANDLORD']],
  [
    'Food',
    [
      'SWIGGY',
      'ZOMATO',
      'FOOD',
      'FOODHUB',
      'RESTAURANT',
      'CAFE',
      'DINING',
      'EATERY',
      'PIZZA',
      'DOMINOS',
      'MCDONALD',
      'KFC',
    ],
  ],
  [
    'Groceries',
    [
      'GROCER',
      'GROCERMART',
      'MILK',
      'BIG BAZAAR',
      'DMART',
      'D MART',
      'SUPERMARKET',
      'HYPERMARKET',
      'RELIANCE FRESH',
      'JIOMART',
      'BLINKIT',
      'ZEPTO',
      'BIGBASKET',
      'INSTAMART',
    ],
  ],
  [
    'Transport',
    [
      'UBER',
      'OLA',
      'RAPIDO',
      'METRO',
      'RAILWAY',
      'IRCTC',
      'BUS',
      'TAXI',
      'CAB',
      'FASTAG',
      'TOLL',
    ],
  ],
  [
    'Fuel',
    [
      'FUEL',
      'PETROL',
      'DIESEL',
      'FUELSTATION',
      'HPCL',
      'BPCL',
      'IOCL',
      'INDIAN OIL',
      'PETROL PUMP',
    ],
  ],
  [
    'Utilities',
    [
      'ELECTRIC',
      'ELECTRICBOARD',
      'BILLPAY',
      'BILL PAY',
      'WATER',
      'GAS',
      'LPG',
      'BROADBAND',
      'INTERNET',
      'MOBILEOPERATOR',
      'RELIANCEJIO',
      'JIO',
      'AIRTEL',
      'VODAFONE',
      'VI ',
      'POSTPAID',
      'PREPAID',
      'BESCOM',
      'MSEDCL',
      'TATA POWER',
      'ADANI ELECTRICITY',
      'BSNL',
      'ACT FIBERNET',
    ],
  ],
  [
    'Healthcare',
    [
      'PHARMACY',
      'MEDICAL',
      'MEDICINE',
      'HOSPITAL',
      'CLINIC',
      'DOCTOR',
      'LAB',
      'DIAGNOSTIC',
      'HEALTH',
    ],
  ],
  [
    'Insurance',
    ['INSURE', 'INSURANCE', 'HOMEINSURE', 'ZENITHINSURE', 'LIC ', 'SBI LIFE', 'HDFC LIFE', 'ICICI PRU', 'STAR HEALTH'],
  ],
  [
    'Investments',
    [
      'SIP',
      'MUTUAL FUND',
      'MF ',
      'ZERODHA',
      'GROWW',
      'UPSTOX',
      'INVEST',
      'NPS',
      'PPF',
      'FD ',
      'FIXED DEPOSIT',
    ],
  ],
  [
    'Subscriptions',
    [
      'STREAMING',
      'NETFLIX',
      'SUBSCRIPTION',
      'SPOTIFY',
      'HOTSTAR',
      'PRIME',
      'YOUTUBE',
      'APPLE.COM',
      'GOOGLE PLAY',
    ],
  ],
  [
    'Shopping',
    [
      'AMAZON',
      'FLIPKART',
      'MYNTRA',
      'SHOP',
      'SHOPMART',
      'MART',
      'MALL',
      'RETAIL',
      'STORE',
      'BAZAAR',
    ],
  ],
  [
    'EMI & Loans',
    ['EMI', 'LOAN', 'VEHICLELOAN', 'HOME LOAN', 'HL ', 'PERSONAL LOAN'],
  ],
  [
    'Credit Card Payment',
    ['CREDITCARD', 'CREDIT CARD', 'CC9876', 'MOPSOTHDRCARD', 'CRED ', 'CC BILL'],
  ],
  ['Cash Withdrawal', ['ATM', 'ATL/', 'CASH WDL', 'CASH WITHDRAW']],
  [
    'Vehicle',
    ['MOTOR', 'VEHICLE', 'APEX MOTORS', 'SERVICE CENTER', 'GARAGE'],
  ],
  [
    'Transfers',
    [
      'UPI',
      'PAYTM',
      'PHONEPE',
      'GPAY',
      'GOOGLEPAY',
      'IMPS',
      'NEFT DR',
      'RTGS',
      'MB:',
    ],
  ],
  [
    'Bank Charges',
    ['CHARGE', 'FEE', 'PENALTY', 'MIN BAL', 'SMS ALERT', 'AMC ', 'CHQ RETURN'],
  ],
];

function hasKeyword(desc: string, keywords: readonly string[]): boolean {
  return keywords.some((keyword) => desc.includes(keyword));
}

export function categorize(description: string | null | undefined): string {
  const desc = String(description ?? '')
    .toUpperCase()
    .trim()
    .split(/\s+/)
    .join(' ');

  for (const [category, keywords] of CATEGORY_RULES) {
    if (hasKeyword(desc, keywords)) {
      return category;
    }
  }
  return 'Others';
}
