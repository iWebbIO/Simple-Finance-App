import type { LedgerState } from '../types/ledger';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getMonthDates(): { currentMonth: string; prevMonth: string; todayDay: number } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const currentMonth = `${y}-${pad2(m)}`;

  const prevDate = new Date(y, now.getMonth() - 1, 1);
  const prevMonth = `${prevDate.getFullYear()}-${pad2(prevDate.getMonth() + 1)}`;
  const todayDay = Math.min(28, now.getDate());

  return { currentMonth, prevMonth, todayDay };
}

function clampDay(day: number, maxDay: number): string {
  return pad2(Math.max(1, Math.min(day, maxDay)));
}

export function createSeedState(): LedgerState {
  const { currentMonth, prevMonth, todayDay } = getMonthDates();
  const d1 = `${currentMonth}-${clampDay(1, todayDay)}`;
  const d2 = `${currentMonth}-${clampDay(3, todayDay)}`;
  const d3 = `${currentMonth}-${clampDay(5, todayDay)}`;
  const d4 = `${currentMonth}-${clampDay(8, todayDay)}`;
  const d5 = `${currentMonth}-${clampDay(11, todayDay)}`;
  const d6 = `${currentMonth}-${clampDay(14, todayDay)}`;

  return {
    version: 1,
    settings: {
      workspaceName: 'Northnode Hosting',
      currency: 'USD',
    },
    accounts: [
      {
        id: 'acc-checking',
        name: 'Main Checking',
        note: 'Operating bank account',
        openingBalance: 12450.0,
        createdAt: `${prevMonth}-01T08:00:00.000Z`,
      },
      {
        id: 'acc-stripe',
        name: 'Stripe Balance',
        note: 'Pending customer payouts',
        openingBalance: 1840.0,
        createdAt: `${prevMonth}-01T08:01:00.000Z`,
      },
      {
        id: 'acc-hardware',
        name: 'Hardware Reserve',
        note: 'Drives, switches, spare nodes',
        openingBalance: 4200.0,
        createdAt: `${prevMonth}-01T08:02:00.000Z`,
      },
      {
        id: 'acc-tax',
        name: 'Tax Stash',
        note: 'Quarterly set-aside',
        openingBalance: 5600.0,
        createdAt: `${prevMonth}-01T08:03:00.000Z`,
      },
    ],
    transactions: [
      {
        id: 'tx-seed-1',
        date: `${prevMonth}-24`,
        type: 'in',
        amount: 3920.0,
        description: 'Monthly VPS & Dedicated Plans',
        category: 'Customer Payments',
        accountId: 'acc-checking',
        note: 'End-of-month renewal cycle',
        createdAt: `${prevMonth}-24T10:00:00.000Z`,
      },
      {
        id: 'tx-seed-2',
        date: `${prevMonth}-27`,
        type: 'out',
        amount: 1480.0,
        description: 'Frankfurt Colocation Rack B4',
        category: 'Servers & Hosting',
        accountId: 'acc-checking',
        note: 'Power + 10Gbps uplink',
        createdAt: `${prevMonth}-27T14:20:00.000Z`,
      },
      {
        id: 'tx-seed-3',
        date: d1,
        type: 'in',
        amount: 2840.0,
        description: 'Stripe Payout — Weekly Hosting Batch',
        category: 'Stripe Payouts',
        accountId: 'acc-checking',
        note: '114 active accounts',
        createdAt: `${d1}T09:15:00.000Z`,
      },
      {
        id: 'tx-seed-4',
        date: d2,
        type: 'out',
        amount: 1120.0,
        description: 'Hetzner Bare-Metal Fleet (6 nodes)',
        category: 'Servers & Hosting',
        accountId: 'acc-checking',
        note: 'EU-Central cluster',
        createdAt: `${d2}T11:30:00.000Z`,
      },
      {
        id: 'tx-seed-5',
        date: d3,
        type: 'out',
        amount: 215.5,
        description: 'Cloudflare Pro + DNS & DDoS Mitigation',
        category: 'Network & Bandwidth',
        accountId: 'acc-checking',
        note: 'Edge protection',
        createdAt: `${d3}T13:00:00.000Z`,
      },
      {
        id: 'tx-seed-6',
        date: d4,
        type: 'transfer',
        amount: 750.0,
        description: 'Monthly tax set-aside',
        category: 'Transfer',
        accountId: 'acc-checking',
        toAccountId: 'acc-tax',
        note: '25% reserve rule',
        createdAt: `${d4}T15:45:00.000Z`,
      },
      {
        id: 'tx-seed-7',
        date: d5,
        type: 'in',
        amount: 1690.0,
        description: 'Enterprise Managed Cluster Invoice #1042',
        category: 'Customer Payments',
        accountId: 'acc-stripe',
        note: 'Wire / card settled',
        createdAt: `${d5}T16:10:00.000Z`,
      },
      {
        id: 'tx-seed-8',
        date: d6,
        type: 'out',
        amount: 342.8,
        description: 'IPv4 /24 Subnet Lease & Domain Renewals',
        category: 'Domains & DNS',
        accountId: 'acc-checking',
        note: 'RIPE allocation + 12 domains',
        createdAt: `${d6}T17:05:00.000Z`,
      },
    ],
    recurring: [
      {
        id: 'rec-rack',
        type: 'out',
        amount: 1480.0,
        description: 'Frankfurt Colocation Rack B4',
        category: 'Servers & Hosting',
        accountId: 'acc-checking',
        dayOfMonth: 1,
      },
      {
        id: 'rec-nodes',
        type: 'out',
        amount: 1120.0,
        description: 'Bare-Metal Fleet (6 nodes)',
        category: 'Servers & Hosting',
        accountId: 'acc-checking',
        dayOfMonth: 3,
      },
      {
        id: 'rec-cf',
        type: 'out',
        amount: 215.5,
        description: 'Cloudflare Pro + DDoS Mitigation',
        category: 'Network & Bandwidth',
        accountId: 'acc-checking',
        dayOfMonth: 5,
      },
      {
        id: 'rec-mrr',
        type: 'in',
        amount: 5400.0,
        description: 'Recurring Hosting Subscriptions',
        category: 'Subscriptions',
        accountId: 'acc-checking',
        dayOfMonth: 1,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptyState(workspaceName = 'My Ledger'): LedgerState {
  return {
    version: 1,
    settings: {
      workspaceName,
      currency: 'USD',
    },
    accounts: [
      {
        id: 'acc-main',
        name: 'Main Bank',
        note: 'Primary checking account',
        openingBalance: 0,
        createdAt: new Date().toISOString(),
      },
    ],
    transactions: [],
    recurring: [],
    updatedAt: new Date().toISOString(),
  };
}
