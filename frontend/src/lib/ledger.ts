import type {
  Account,
  CurrencyCode,
  LedgerState,
  MonthlySummary,
  RecurringItem,
  Transaction,
  TransactionDraft,
  TransactionType,
  ValidationResult,
} from '../types/ledger';

export const CURRENCY_CONFIG: Record<
  CurrencyCode,
  { symbol: string; locale: string; label: string }
> = {
  USD: { symbol: '$', locale: 'en-US', label: 'USD ($)' },
  EUR: { symbol: '€', locale: 'de-DE', label: 'EUR (€)' },
  GBP: { symbol: '£', locale: 'en-GB', label: 'GBP (£)' },
  CAD: { symbol: 'CA$', locale: 'en-CA', label: 'CAD (CA$)' },
  AUD: { symbol: 'A$', locale: 'en-AU', label: 'AUD (A$)' },
};

export const INCOME_CATEGORIES = [
  'Customer Payments',
  'Stripe Payouts',
  'Subscriptions',
  'Consulting',
  'Refunds Received',
  'Owner Deposit',
  'Other Income',
];

export const EXPENSE_CATEGORIES = [
  'Servers & Hosting',
  'Network & Bandwidth',
  'Domains & DNS',
  'Software & APIs',
  'Hardware',
  'Contractors & Payroll',
  'Taxes & Fees',
  'Office & Admin',
  'Other Expense',
];

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(
  amount: number,
  currency: CurrencyCode = 'USD',
  options?: { showSign?: boolean }
): string {
  const safeAmount = Number.isFinite(amount) ? roundMoney(amount) : 0;
  const absFormatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safeAmount));

  const symbol = CURRENCY_CONFIG[currency]?.symbol ?? '$';
  if (safeAmount < 0) {
    return `-${symbol}${absFormatted}`;
  }
  if (options?.showSign && safeAmount > 0) {
    return `+${symbol}${absFormatted}`;
  }
  return `${symbol}${absFormatted}`;
}

export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes exact balance for every account by applying opening balances
 * plus all income, expenses, and inter-account transfers.
 */
export function computeAccountBalances(
  accounts: Account[],
  transactions: Transaction[]
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const acc of accounts) {
    balances[acc.id] = roundMoney(acc.openingBalance);
  }

  for (const tx of transactions) {
    const amt = roundMoney(tx.amount);
    if (tx.type === 'in') {
      if (tx.accountId in balances) {
        balances[tx.accountId] = roundMoney(balances[tx.accountId] + amt);
      }
    } else if (tx.type === 'out') {
      if (tx.accountId in balances) {
        balances[tx.accountId] = roundMoney(balances[tx.accountId] - amt);
      }
    } else if (tx.type === 'transfer') {
      if (tx.accountId in balances) {
        balances[tx.accountId] = roundMoney(balances[tx.accountId] - amt);
      }
      if (tx.toAccountId && tx.toAccountId in balances) {
        balances[tx.toAccountId] = roundMoney(balances[tx.toAccountId] + amt);
      }
    }
  }

  return balances;
}

/**
 * Computes top-level summary metrics for a target month (YYYY-MM).
 */
export function computeMonthlySummary(
  accounts: Account[],
  transactions: Transaction[],
  recurring: RecurringItem[],
  monthKey: string
): MonthlySummary {
  const balances = computeAccountBalances(accounts, transactions);
  const totalCash = roundMoney(
    Object.values(balances).reduce((sum, val) => sum + val, 0)
  );

  let monthIn = 0;
  let monthOut = 0;

  for (const tx of transactions) {
    if (getMonthKey(tx.date) !== monthKey) continue;
    if (tx.type === 'in') {
      monthIn = roundMoney(monthIn + tx.amount);
    } else if (tx.type === 'out') {
      monthOut = roundMoney(monthOut + tx.amount);
    }
  }

  const monthNet = roundMoney(monthIn - monthOut);

  let recurringMonthlyIn = 0;
  let recurringMonthlyOut = 0;
  for (const item of recurring) {
    if (item.type === 'in') {
      recurringMonthlyIn = roundMoney(recurringMonthlyIn + item.amount);
    } else {
      recurringMonthlyOut = roundMoney(recurringMonthlyOut + item.amount);
    }
  }
  const recurringMonthlyNet = roundMoney(
    recurringMonthlyIn - recurringMonthlyOut
  );

  // Runway calculation:
  // If this month is net-negative, use current monthly burn.
  // Otherwise if recurring net is negative, use recurring burn.
  // If both are non-negative, company is cashflow-positive (runwayMonths = null).
  let runwayMonths: number | null = null;
  const monthlyBurn =
    monthNet < 0
      ? Math.abs(monthNet)
      : recurringMonthlyNet < 0
        ? Math.abs(recurringMonthlyNet)
        : 0;

  if (monthlyBurn > 0) {
    runwayMonths = totalCash <= 0 ? 0 : roundMoney(totalCash / monthlyBurn);
  }

  return {
    totalCash,
    monthIn,
    monthOut,
    monthNet,
    runwayMonths,
    recurringMonthlyIn,
    recurringMonthlyOut,
    recurringMonthlyNet,
  };
}

export interface TransactionWithBalance {
  transaction: Transaction;
  runningBalance: number;
}

/**
 * Sorts transactions newest-first (date desc, createdAt desc) while calculating
 * the chronological running balance (either total cash across all accounts,
 * or specific account balance when accountFilterId is provided).
 */
export function computeRunningBalances(
  accounts: Account[],
  transactions: Transaction[],
  accountFilterId: string | null = null
): TransactionWithBalance[] {
  // Sort oldest-first to compute cumulative balances accurately
  const chronological = [...transactions].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.createdAt.localeCompare(b.createdAt);
  });

  let running = 0;
  if (accountFilterId) {
    const acc = accounts.find((a) => a.id === accountFilterId);
    running = acc ? roundMoney(acc.openingBalance) : 0;
  } else {
    running = roundMoney(
      accounts.reduce((sum, acc) => sum + acc.openingBalance, 0)
    );
  }

  const withBalance: TransactionWithBalance[] = [];

  for (const tx of chronological) {
    if (accountFilterId) {
      const touchesAccount =
        tx.accountId === accountFilterId || tx.toAccountId === accountFilterId;
      if (!touchesAccount) continue;

      if (tx.type === 'in' && tx.accountId === accountFilterId) {
        running = roundMoney(running + tx.amount);
      } else if (tx.type === 'out' && tx.accountId === accountFilterId) {
        running = roundMoney(running - tx.amount);
      } else if (tx.type === 'transfer') {
        if (tx.accountId === accountFilterId) {
          running = roundMoney(running - tx.amount);
        }
        if (tx.toAccountId === accountFilterId) {
          running = roundMoney(running + tx.amount);
        }
      }
    } else {
      if (tx.type === 'in') {
        running = roundMoney(running + tx.amount);
      } else if (tx.type === 'out') {
        running = roundMoney(running - tx.amount);
      }
      // Transfers don't change total cash across all accounts
    }

    withBalance.push({
      transaction: tx,
      runningBalance: running,
    });
  }

  // Return newest first for display
  return withBalance.reverse();
}

export interface LedgerFilterOptions {
  search: string;
  type: 'all' | TransactionType;
  category: string;
}

export function filterTransactionsWithBalance(
  rows: TransactionWithBalance[],
  filters: LedgerFilterOptions,
  accountNames: Record<string, string>
): TransactionWithBalance[] {
  const q = filters.search.trim().toLowerCase();

  return rows.filter(({ transaction }) => {
    if (filters.type !== 'all' && transaction.type !== filters.type) {
      return false;
    }
    if (
      filters.category &&
      filters.category !== 'all' &&
      transaction.category !== filters.category
    ) {
      return false;
    }
    if (q) {
      const fromName = (accountNames[transaction.accountId] ?? '').toLowerCase();
      const toName = transaction.toAccountId
        ? (accountNames[transaction.toAccountId] ?? '').toLowerCase()
        : '';
      const haystack = [
        transaction.description,
        transaction.category,
        transaction.note,
        transaction.date,
        fromName,
        toName,
        String(transaction.amount),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function validateTransactionDraft(
  draft: TransactionDraft,
  accounts: Account[]
): ValidationResult {
  const errors: Record<string, string> = {};
  const accountIds = new Set(accounts.map((a) => a.id));

  const parsedAmount = Number(draft.amount);
  if (!draft.amount.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    errors.amount = 'Enter an amount greater than 0.';
  } else if (parsedAmount > 1_000_000_000) {
    errors.amount = 'Amount is too large.';
  }

  if (!draft.description.trim()) {
    errors.description = 'Enter a short description.';
  } else if (draft.description.trim().length > 140) {
    errors.description = 'Keep descriptions under 140 characters.';
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
    errors.date = 'Choose a valid date (YYYY-MM-DD).';
  }

  if (!draft.accountId || !accountIds.has(draft.accountId)) {
    errors.accountId = 'Select an account.';
  }

  if (draft.type === 'transfer') {
    if (!draft.toAccountId || !accountIds.has(draft.toAccountId)) {
      errors.toAccountId = 'Select a destination account.';
    } else if (draft.toAccountId === draft.accountId) {
      errors.toAccountId = 'Destination must be a different account.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateAccountDraft(
  name: string,
  openingBalanceStr: string,
  existingAccounts: Account[],
  editingId?: string
): ValidationResult {
  const errors: Record<string, string> = {};
  const trimmed = name.trim();
  if (!trimmed) {
    errors.name = 'Enter an account name.';
  } else if (trimmed.length > 60) {
    errors.name = 'Keep names under 60 characters.';
  } else {
    const duplicate = existingAccounts.some(
      (a) =>
        a.id !== editingId && a.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      errors.name = 'An account with this name already exists.';
    }
  }

  const parsed = Number(openingBalanceStr === '' ? '0' : openingBalanceStr);
  if (!Number.isFinite(parsed)) {
    errors.openingBalance = 'Enter a valid starting number.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportTransactionsToCsv(
  rows: TransactionWithBalance[],
  accountNames: Record<string, string>,
  currency: CurrencyCode
): string {
  const headers = [
    'Date',
    'Type',
    'Description',
    'Category',
    'Account',
    'To Account',
    `Amount (${currency})`,
    `Running Balance (${currency})`,
    'Note',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const { transaction: tx, runningBalance } of rows) {
    const signedAmount =
      tx.type === 'out' ? -roundMoney(tx.amount) : roundMoney(tx.amount);
    const typeLabel =
      tx.type === 'in'
        ? 'Money In'
        : tx.type === 'out'
          ? 'Money Out'
          : 'Transfer';

    const row = [
      tx.date,
      typeLabel,
      tx.description,
      tx.category,
      accountNames[tx.accountId] ?? tx.accountId,
      tx.toAccountId ? (accountNames[tx.toAccountId] ?? tx.toAccountId) : '',
      signedAmount.toFixed(2),
      runningBalance.toFixed(2),
      tx.note,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\n');
}

export function parseImportedBackup(
  rawJson: string
): { ok: true; state: LedgerState } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson) as Partial<LedgerState>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup file must be a JSON object.' };
    }
    if (!Array.isArray(parsed.accounts) || !Array.isArray(parsed.transactions)) {
      return {
        ok: false,
        error: 'Backup file is missing accounts or transactions.',
      };
    }

    const currency =
      parsed.settings?.currency && parsed.settings.currency in CURRENCY_CONFIG
        ? parsed.settings.currency
        : 'USD';

    const workspaceName =
      typeof parsed.settings?.workspaceName === 'string' &&
      parsed.settings.workspaceName.trim()
        ? parsed.settings.workspaceName.trim().slice(0, 80)
        : 'FlatLedger';

    const accounts: Account[] = [];
    for (const acc of parsed.accounts) {
      if (
        !acc ||
        typeof acc.id !== 'string' ||
        typeof acc.name !== 'string' ||
        typeof acc.openingBalance !== 'number' ||
        !Number.isFinite(acc.openingBalance)
      ) {
        return { ok: false, error: 'One or more accounts in backup are invalid.' };
      }
      accounts.push({
        id: acc.id,
        name: acc.name.trim().slice(0, 60) || 'Unnamed Account',
        note: typeof acc.note === 'string' ? acc.note.slice(0, 120) : '',
        openingBalance: roundMoney(acc.openingBalance),
        createdAt:
          typeof acc.createdAt === 'string'
            ? acc.createdAt
            : new Date().toISOString(),
      });
    }

    const transactions: Transaction[] = [];
    for (const tx of parsed.transactions) {
      if (
        !tx ||
        typeof tx.id !== 'string' ||
        typeof tx.date !== 'string' ||
        (tx.type !== 'in' && tx.type !== 'out' && tx.type !== 'transfer') ||
        typeof tx.amount !== 'number' ||
        !Number.isFinite(tx.amount) ||
        tx.amount <= 0 ||
        typeof tx.description !== 'string' ||
        typeof tx.accountId !== 'string'
      ) {
        return {
          ok: false,
          error: 'One or more transactions in backup are invalid.',
        };
      }
      transactions.push({
        id: tx.id,
        date: tx.date,
        type: tx.type,
        amount: roundMoney(tx.amount),
        description: tx.description.trim().slice(0, 140),
        category:
          typeof tx.category === 'string' && tx.category.trim()
            ? tx.category.trim().slice(0, 60)
            : tx.type === 'transfer'
              ? 'Transfer'
              : 'General',
        accountId: tx.accountId,
        toAccountId: typeof tx.toAccountId === 'string' ? tx.toAccountId : undefined,
        note: typeof tx.note === 'string' ? tx.note.slice(0, 200) : '',
        createdAt:
          typeof tx.createdAt === 'string'
            ? tx.createdAt
            : new Date().toISOString(),
      });
    }

    const recurring: RecurringItem[] = Array.isArray(parsed.recurring)
      ? parsed.recurring
          .filter(
            (r): r is RecurringItem =>
              Boolean(r) &&
              typeof r.id === 'string' &&
              (r.type === 'in' || r.type === 'out') &&
              typeof r.amount === 'number' &&
              Number.isFinite(r.amount) &&
              r.amount > 0 &&
              typeof r.description === 'string' &&
              typeof r.accountId === 'string'
          )
          .map((r) => ({
            id: r.id,
            type: r.type,
            amount: roundMoney(r.amount),
            description: r.description.trim().slice(0, 140),
            category: typeof r.category === 'string' ? r.category : 'General',
            accountId: r.accountId,
            dayOfMonth:
              typeof r.dayOfMonth === 'number'
                ? Math.min(28, Math.max(1, Math.round(r.dayOfMonth)))
                : 1,
            lastLoggedMonth:
              typeof r.lastLoggedMonth === 'string'
                ? r.lastLoggedMonth
                : undefined,
          }))
      : [];

    return {
      ok: true,
      state: {
        version: 1,
        settings: {
          workspaceName,
          currency,
        },
        accounts,
        transactions,
        recurring,
        updatedAt: new Date().toISOString(),
      },
    };
  } catch {
    return { ok: false, error: 'Could not read JSON file. Check file syntax.' };
  }
}
