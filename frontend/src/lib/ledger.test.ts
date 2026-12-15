import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccountBalances,
  computeMonthlySummary,
  computeRunningBalances,
  exportTransactionsToCsv,
  filterTransactionsWithBalance,
  formatMoney,
  parseImportedBackup,
  validateAccountDraft,
  validateTransactionDraft,
} from './ledger';
import type { Account, RecurringItem, Transaction } from '../types/ledger';

const accounts: Account[] = [
  {
    id: 'acc-main',
    name: 'Main Checking',
    note: 'Primary bank',
    openingBalance: 1000,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'acc-tax',
    name: 'Tax Stash',
    note: '25% set aside',
    openingBalance: 500,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const transactions: Transaction[] = [
  {
    id: 'tx-1',
    date: '2026-12-01',
    type: 'in',
    amount: 2400,
    description: 'Stripe Hosting Payout',
    category: 'Stripe Payouts',
    accountId: 'acc-main',
    note: 'Batch #401',
    createdAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 'tx-2',
    date: '2026-12-03',
    type: 'out',
    amount: 650.5,
    description: 'Dedicated Servers',
    category: 'Servers & Hosting',
    accountId: 'acc-main',
    note: 'EU racks',
    createdAt: '2026-12-03T10:00:00Z',
  },
  {
    id: 'tx-3',
    date: '2026-12-05',
    type: 'transfer',
    amount: 400,
    description: 'Move tax reserve',
    category: 'Transfer',
    accountId: 'acc-main',
    toAccountId: 'acc-tax',
    note: '',
    createdAt: '2026-12-05T11:00:00Z',
  },
];

const recurring: RecurringItem[] = [
  {
    id: 'rec-1',
    type: 'out',
    amount: 1200,
    description: 'Colocation Rack',
    category: 'Servers & Hosting',
    accountId: 'acc-main',
    dayOfMonth: 1,
  },
  {
    id: 'rec-2',
    type: 'in',
    amount: 3000,
    description: 'Hosting MRR',
    category: 'Subscriptions',
    accountId: 'acc-main',
    dayOfMonth: 2,
  },
];

test('computeAccountBalances applies income, expenses, and transfers cleanly', () => {
  const balances = computeAccountBalances(accounts, transactions);
  // Main: 1000 + 2400 - 650.50 - 400 = 2349.50
  assert.equal(balances['acc-main'], 2349.5);
  // Tax: 500 + 400 = 900
  assert.equal(balances['acc-tax'], 900);
});

test('computeMonthlySummary excludes transfers from income/expense and calculates runway', () => {
  const profitable = computeMonthlySummary(
    accounts,
    transactions,
    recurring,
    '2026-12'
  );
  assert.equal(profitable.totalCash, 3249.5);
  assert.equal(profitable.monthIn, 2400);
  assert.equal(profitable.monthOut, 650.5);
  assert.equal(profitable.monthNet, 1749.5);
  assert.equal(profitable.runwayMonths, null);

  // Add a large expense to trigger negative monthly net and verify runway
  const burningTx: Transaction[] = [
    ...transactions,
    {
      id: 'tx-4',
      date: '2026-12-10',
      type: 'out',
      amount: 2749.5,
      description: 'New Switch Hardware',
      category: 'Hardware',
      accountId: 'acc-main',
      note: '',
      createdAt: '2026-12-10T10:00:00Z',
    },
  ];
  const burning = computeMonthlySummary(accounts, burningTx, recurring, '2026-12');
  // Total cash: 3249.5 - 2749.5 = 500
  // Month out: 650.5 + 2749.5 = 3400, monthIn = 2400 -> monthNet = -1000
  // Runway: 500 / 1000 = 0.5 months
  assert.equal(burning.totalCash, 500);
  assert.equal(burning.monthNet, -1000);
  assert.equal(burning.runwayMonths, 0.5);
});

test('computeRunningBalances tracks global cash and single-account cash', () => {
  const globalRows = computeRunningBalances(accounts, transactions, null);
  assert.equal(globalRows.length, 3);
  // Newest first: tx-3 (transfer keeps global cash at 3249.5), tx-2 (3249.5), tx-1 (3900)
  assert.equal(globalRows[0].transaction.id, 'tx-3');
  assert.equal(globalRows[0].runningBalance, 3249.5);
  assert.equal(globalRows[1].runningBalance, 3249.5);
  assert.equal(globalRows[2].runningBalance, 3900);

  const taxRows = computeRunningBalances(accounts, transactions, 'acc-tax');
  assert.equal(taxRows.length, 1);
  assert.equal(taxRows[0].transaction.id, 'tx-3');
  assert.equal(taxRows[0].runningBalance, 900);
});

test('validateTransactionDraft enforces required inputs and transfer account rules', () => {
  const emptyCheck = validateTransactionDraft(
    {
      date: '2026-12-15',
      type: 'out',
      amount: '',
      description: '   ',
      category: 'Hardware',
      accountId: 'acc-main',
      note: '',
    },
    accounts
  );
  assert.equal(emptyCheck.valid, false);
  assert.ok(emptyCheck.errors.amount);
  assert.ok(emptyCheck.errors.description);

  const sameAccountTransfer = validateTransactionDraft(
    {
      date: '2026-12-15',
      type: 'transfer',
      amount: '100',
      description: 'Move',
      category: 'Transfer',
      accountId: 'acc-main',
      toAccountId: 'acc-main',
      note: '',
    },
    accounts
  );
  assert.equal(sameAccountTransfer.valid, false);
  assert.ok(sameAccountTransfer.errors.toAccountId);

  const validTransfer = validateTransactionDraft(
    {
      date: '2026-12-15',
      type: 'transfer',
      amount: '100',
      description: 'Move to tax',
      category: 'Transfer',
      accountId: 'acc-main',
      toAccountId: 'acc-tax',
      note: '',
    },
    accounts
  );
  assert.equal(validTransfer.valid, true);
});

test('validateAccountDraft catches duplicate names', () => {
  const dup = validateAccountDraft('main checking', '0', accounts);
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.name);

  const ok = validateAccountDraft('Stripe Balance', '250.25', accounts);
  assert.equal(ok.valid, true);
});

test('filterTransactionsWithBalance and CSV export work cleanly', () => {
  const rows = computeRunningBalances(accounts, transactions, null);
  const accountNames = { 'acc-main': 'Main Checking', 'acc-tax': 'Tax Stash' };

  const filtered = filterTransactionsWithBalance(
    rows,
    { search: 'servers', type: 'all', category: 'all' },
    accountNames
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].transaction.id, 'tx-2');

  const csv = exportTransactionsToCsv(rows, accountNames, 'USD');
  assert.ok(csv.includes('Date,Type,Description,Category,Account,To Account,Amount (USD),Running Balance (USD),Note'));
  assert.ok(csv.includes('-650.50'));
  assert.ok(formatMoney(-650.5, 'USD') === '-$650.50');
  assert.ok(formatMoney(120, 'USD', { showSign: true }) === '+$120.00');
});

test('parseImportedBackup validates and rejects malformed backups', () => {
  const bad = parseImportedBackup('{not-json');
  assert.equal(bad.ok, false);

  const goodJson = JSON.stringify({
    version: 1,
    settings: { workspaceName: 'Northnode', currency: 'EUR' },
    accounts,
    transactions,
    recurring,
  });
  const good = parseImportedBackup(goodJson);
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.state.settings.currency, 'EUR');
    assert.equal(good.state.accounts.length, 2);
    assert.equal(good.state.transactions.length, 3);
  }
});
