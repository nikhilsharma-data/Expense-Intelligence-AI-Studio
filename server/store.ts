import fs from 'node:fs';
import path from 'node:path';

/**
 * Local persistent JSON-backed store for AI Studio Web runtime.
 * Holds users, transactions, budgets, and password reset tokens across restarts.
 */

export type CurrencyCode = 'UNITS' | 'INR' | 'USD' | 'EUR' | 'GBP';

export const ALLOWED_CURRENCIES: ReadonlySet<CurrencyCode> = new Set([
  'UNITS',
  'INR',
  'USD',
  'EUR',
  'GBP',
]);

export interface UserRecord {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: 'user' | 'admin';
  is_active: boolean;
  token_version: number;
  currency: CurrencyCode;
}

export interface TransactionRecord {
  id: number;
  user_id: number;
  date: string; // YYYY-MM-DD
  description: string;
  category: string;
  amount: number;
}

export interface PasswordResetTokenRecord {
  id: number;
  user_id: number;
  token_hash: string;
  expires_at: number; // epoch ms
  used_at: number | null;
  created_at: number; // epoch ms
}

interface SerializedStore {
  nextUserId: number;
  nextTransactionId: number;
  nextResetTokenId: number;
  users: UserRecord[];
  transactionsByUser: Record<string, TransactionRecord[]>;
  budgetsByUser: Record<string, Record<string, number>>;
  merchantRulesByUser?: Record<string, Record<string, string>>;
  passwordResetTokens: PasswordResetTokenRecord[];
}

const DATA_FILE_PATH = path.resolve(process.cwd(), '.data', 'store.json');

function normalizeMerchantKey(description: string): string {
  return description.trim().toLowerCase().replace(/\s+/g, ' ');
}

function transactionDuplicateKey(txn: {
  date: string;
  description: string;
  amount: number;
}): string {
  const desc = normalizeMerchantKey(txn.description);
  const cents = Math.round(txn.amount * 100);
  return `${txn.date}|${desc}|${cents}`;
}

class MemoryStore {
  private nextUserId = 1;
  private nextTransactionId = 1;
  private nextResetTokenId = 1;

  readonly users = new Map<number, UserRecord>();
  readonly usersByEmail = new Map<string, number>();
  readonly transactionsByUser = new Map<number, TransactionRecord[]>();
  readonly budgetsByUser = new Map<number, Map<string, number>>();
  readonly merchantRulesByUser = new Map<number, Map<string, string>>();
  readonly passwordResetTokens: PasswordResetTokenRecord[] = [];

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(DATA_FILE_PATH)) return;
      const raw = fs.readFileSync(DATA_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SerializedStore>;

      this.nextUserId = Number(parsed.nextUserId) || 1;
      this.nextTransactionId = Number(parsed.nextTransactionId) || 1;
      this.nextResetTokenId = Number(parsed.nextResetTokenId) || 1;

      for (const user of parsed.users ?? []) {
        const normalized: UserRecord = {
          ...user,
          currency: ALLOWED_CURRENCIES.has(user.currency) ? user.currency : 'INR',
        };
        this.users.set(normalized.id, normalized);
        this.usersByEmail.set(normalized.email, normalized.id);
        this.transactionsByUser.set(normalized.id, []);
        this.budgetsByUser.set(normalized.id, new Map());
        this.merchantRulesByUser.set(normalized.id, new Map());
      }

      if (parsed.transactionsByUser) {
        for (const [uidStr, txns] of Object.entries(parsed.transactionsByUser)) {
          const uid = Number(uidStr);
          if (this.users.has(uid) && Array.isArray(txns)) {
            this.transactionsByUser.set(uid, txns);
          }
        }
      }

      if (parsed.budgetsByUser) {
        for (const [uidStr, entries] of Object.entries(parsed.budgetsByUser)) {
          const uid = Number(uidStr);
          if (this.users.has(uid) && entries && typeof entries === 'object') {
            const map = new Map<string, number>();
            for (const [cat, limit] of Object.entries(entries)) {
              const num = Number(limit);
              if (Number.isFinite(num) && num > 0) map.set(cat, num);
            }
            this.budgetsByUser.set(uid, map);
          }
        }
      }

      if (parsed.merchantRulesByUser) {
        for (const [uidStr, entries] of Object.entries(parsed.merchantRulesByUser)) {
          const uid = Number(uidStr);
          if (this.users.has(uid) && entries && typeof entries === 'object') {
            const map = new Map<string, string>();
            for (const [merchantKey, cat] of Object.entries(entries)) {
              if (typeof cat === 'string' && cat.trim()) {
                map.set(merchantKey, cat.trim());
              }
            }
            this.merchantRulesByUser.set(uid, map);
          }
        }
      }

      if (Array.isArray(parsed.passwordResetTokens)) {
        this.passwordResetTokens.push(...parsed.passwordResetTokens);
      }
    } catch {
      // Ignore corrupt/missing local cache file and start clean
    }
  }

  save(): void {
    try {
      const dir = path.dirname(DATA_FILE_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const transactionsObj: Record<string, TransactionRecord[]> = {};
      for (const [uid, txns] of this.transactionsByUser.entries()) {
        transactionsObj[String(uid)] = txns;
      }
      const budgetsObj: Record<string, Record<string, number>> = {};
      for (const [uid, map] of this.budgetsByUser.entries()) {
        budgetsObj[String(uid)] = Object.fromEntries(map.entries());
      }
      const merchantRulesObj: Record<string, Record<string, string>> = {};
      for (const [uid, map] of this.merchantRulesByUser.entries()) {
        merchantRulesObj[String(uid)] = Object.fromEntries(map.entries());
      }
      const payload: SerializedStore = {
        nextUserId: this.nextUserId,
        nextTransactionId: this.nextTransactionId,
        nextResetTokenId: this.nextResetTokenId,
        users: Array.from(this.users.values()),
        transactionsByUser: transactionsObj,
        budgetsByUser: budgetsObj,
        merchantRulesByUser: merchantRulesObj,
        passwordResetTokens: this.passwordResetTokens,
      };
      const tmpPath = `${DATA_FILE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmpPath, DATA_FILE_PATH);
    } catch {
      // Keep running in-memory if disk write fails
    }
  }

  createUser(
    name: string,
    email: string,
    passwordHash: string,
    role: 'user' | 'admin' = 'user',
  ): UserRecord {
    const id = this.nextUserId++;
    const user: UserRecord = {
      id,
      name,
      email,
      password_hash: passwordHash,
      role,
      is_active: true,
      token_version: 0,
      currency: 'INR',
    };
    this.users.set(id, user);
    this.usersByEmail.set(email, id);
    this.transactionsByUser.set(id, []);
    this.budgetsByUser.set(id, new Map());
    this.merchantRulesByUser.set(id, new Map());
    this.save();
    return user;
  }

  findUserByEmail(email: string): UserRecord | undefined {
    const id = this.usersByEmail.get(email);
    return id !== undefined ? this.users.get(id) : undefined;
  }

  findUserById(id: number): UserRecord | undefined {
    return this.users.get(id);
  }

  replaceUserTransactions(
    userId: number,
    records: Array<{ date: string; description: string; amount: number; category: string }>,
  ): TransactionRecord[] {
    const stored: TransactionRecord[] = records.map((r) => ({
      id: this.nextTransactionId++,
      user_id: userId,
      date: r.date,
      description: r.description,
      amount: r.amount,
      category: r.category,
    }));
    this.transactionsByUser.set(userId, stored);
    this.save();
    return stored;
  }

  appendUserTransactions(
    userId: number,
    records: Array<{ date: string; description: string; amount: number; category: string }>,
  ): { added: TransactionRecord[]; duplicatesSkipped: number } {
    const existing = this.transactionsByUser.get(userId) ?? [];
    const existingCounts = new Map<string, number>();
    for (const txn of existing) {
      const key = transactionDuplicateKey(txn);
      existingCounts.set(key, (existingCounts.get(key) ?? 0) + 1);
    }

    const added: TransactionRecord[] = [];
    let duplicatesSkipped = 0;

    for (const r of records) {
      const key = transactionDuplicateKey(r);
      const remaining = existingCounts.get(key) ?? 0;
      if (remaining > 0) {
        existingCounts.set(key, remaining - 1);
        duplicatesSkipped += 1;
        continue;
      }
      const created: TransactionRecord = {
        id: this.nextTransactionId++,
        user_id: userId,
        date: r.date,
        description: r.description,
        amount: r.amount,
        category: r.category,
      };
      existing.push(created);
      added.push(created);
    }

    this.transactionsByUser.set(userId, existing);
    this.save();
    return { added, duplicatesSkipped };
  }

  addSingleTransaction(
    userId: number,
    record: { date: string; description: string; amount: number; category: string },
  ): TransactionRecord {
    const existing = this.transactionsByUser.get(userId) ?? [];
    const created: TransactionRecord = {
      id: this.nextTransactionId++,
      user_id: userId,
      date: record.date,
      description: record.description,
      amount: record.amount,
      category: record.category,
    };
    existing.push(created);
    this.transactionsByUser.set(userId, existing);
    this.save();
    return created;
  }

  getLearnedCategory(userId: number, description: string): string | null {
    const rules = this.merchantRulesByUser.get(userId);
    if (!rules) return null;
    return rules.get(normalizeMerchantKey(description)) ?? null;
  }

  updateTransactionCategory(
    userId: number,
    transactionId: number,
    category: string,
  ): { transaction: TransactionRecord; updatedCount: number; learnedMerchant: boolean } | null {
    const existing = this.transactionsByUser.get(userId) ?? [];
    const target = existing.find((t) => t.id === transactionId && t.user_id === userId);
    if (!target) return null;

    const merchantKey = normalizeMerchantKey(target.description);
    target.category = category;
    let updatedCount = 1;
    let learnedMerchant = false;

    if (category !== 'Others') {
      let rules = this.merchantRulesByUser.get(userId);
      if (!rules) {
        rules = new Map();
        this.merchantRulesByUser.set(userId, rules);
      }
      rules.set(merchantKey, category);
      learnedMerchant = true;

      for (const row of existing) {
        if (
          row.id !== target.id &&
          row.category === 'Others' &&
          normalizeMerchantKey(row.description) === merchantKey
        ) {
          row.category = category;
          updatedCount += 1;
        }
      }
    }

    this.save();
    return { transaction: target, updatedCount, learnedMerchant };
  }

  deleteSingleTransaction(userId: number, transactionId: number): boolean {
    const existing = this.transactionsByUser.get(userId) ?? [];
    const index = existing.findIndex((t) => t.id === transactionId && t.user_id === userId);
    if (index === -1) return false;
    existing.splice(index, 1);
    this.transactionsByUser.set(userId, existing);
    this.save();
    return true;
  }

  getUserTransactions(userId: number): TransactionRecord[] {
    return this.transactionsByUser.get(userId) ?? [];
  }

  deleteUserTransactions(userId: number): void {
    this.transactionsByUser.set(userId, []);
    this.save();
  }

  getUserBudgets(userId: number): Map<string, number> {
    let map = this.budgetsByUser.get(userId);
    if (!map) {
      map = new Map();
      this.budgetsByUser.set(userId, map);
    }
    return map;
  }

  setUserBudget(userId: number, category: string, limit: number | null): void {
    const map = this.getUserBudgets(userId);
    if (limit === null || limit <= 0) {
      map.delete(category);
    } else {
      map.set(category, Math.round(limit * 100) / 100);
    }
    this.save();
  }

  deleteUser(userId: number): void {
    const user = this.users.get(userId);
    if (user) {
      this.usersByEmail.delete(user.email);
      this.users.delete(userId);
    }
    this.transactionsByUser.delete(userId);
    this.budgetsByUser.delete(userId);
    this.merchantRulesByUser.delete(userId);
    for (let i = this.passwordResetTokens.length - 1; i >= 0; i -= 1) {
      if (this.passwordResetTokens[i].user_id === userId) {
        this.passwordResetTokens.splice(i, 1);
      }
    }
    this.save();
  }

  getTotalTransactionsCount(): number {
    let total = 0;
    for (const txns of this.transactionsByUser.values()) {
      total += txns.length;
    }
    return total;
  }

  createResetToken(
    userId: number,
    tokenHash: string,
    expiresAtMs: number,
  ): PasswordResetTokenRecord {
    const record: PasswordResetTokenRecord = {
      id: this.nextResetTokenId++,
      user_id: userId,
      token_hash: tokenHash,
      expires_at: expiresAtMs,
      used_at: null,
      created_at: Date.now(),
    };
    this.passwordResetTokens.push(record);
    this.save();
    return record;
  }
}

export const store = new MemoryStore();
