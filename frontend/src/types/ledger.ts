export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD';

export type TransactionType = 'in' | 'out' | 'transfer';

export interface Account {
  id: string;
  name: string;
  note: string;
  openingBalance: number;
  createdAt: string;
}

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: TransactionType;
  amount: number; // Always positive number in currency units
  description: string;
  category: string;
  accountId: string; // Primary account (or source account for transfer)
  toAccountId?: string; // Destination account for transfer
  note: string;
  createdAt: string;
}

export interface RecurringItem {
  id: string;
  type: 'in' | 'out';
  amount: number;
  description: string;
  category: string;
  accountId: string;
  dayOfMonth: number; // 1 - 28
  lastLoggedMonth?: string; // YYYY-MM
}

export interface WorkspaceSettings {
  workspaceName: string;
  currency: CurrencyCode;
}

export interface LedgerState {
  version: number;
  settings: WorkspaceSettings;
  accounts: Account[];
  transactions: Transaction[];
  recurring: RecurringItem[];
  updatedAt: string;
}

export interface TransactionDraft {
  id?: string;
  date: string;
  type: TransactionType;
  amount: string;
  description: string;
  category: string;
  accountId: string;
  toAccountId?: string;
  note: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export interface MonthlySummary {
  totalCash: number;
  monthIn: number;
  monthOut: number;
  monthNet: number;
  runwayMonths: number | null; // null means profitable or zero burn
  recurringMonthlyIn: number;
  recurringMonthlyOut: number;
  recurringMonthlyNet: number;
}
