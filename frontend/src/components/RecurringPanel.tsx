import React, { useState } from 'react';
import type {
  Account,
  CurrencyCode,
  RecurringItem,
} from '../types/ledger';
import {
  CURRENCY_CONFIG,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  formatMoney,
  roundMoney,
} from '../lib/ledger';

interface RecurringPanelProps {
  items: RecurringItem[];
  accounts: Account[];
  accountNames: Record<string, string>;
  currency: CurrencyCode;
  currentMonthKey: string;
  recurringMonthlyIn: number;
  recurringMonthlyOut: number;
  onLogNow: (item: RecurringItem) => void;
  onAddRecurring: (item: Omit<RecurringItem, 'id'>) => void;
  onDeleteRecurring: (id: string) => void;
}

export const RecurringPanel: React.FC<RecurringPanelProps> = ({
  items,
  accounts,
  accountNames,
  currency,
  currentMonthKey,
  recurringMonthlyIn,
  recurringMonthlyOut,
  onLogNow,
  onAddRecurring,
  onDeleteRecurring,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [type, setType] = useState<'in' | 'out'>('out');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [error, setError] = useState<string | null>(null);

  const symbol = CURRENCY_CONFIG[currency]?.symbol ?? '$';
  const categories = type === 'in' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const handleOpen = () => {
    setType('out');
    setAmount('');
    setDescription('');
    setCategory(EXPENSE_CATEGORIES[0]);
    setAccountId(accounts[0]?.id ?? '');
    setDayOfMonth('1');
    setError(null);
    setFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter an amount greater than 0.');
      return;
    }
    if (!description.trim()) {
      setError('Enter a short description.');
      return;
    }
    const day = Math.min(28, Math.max(1, Math.round(Number(dayOfMonth) || 1)));
    const targetAccountId = accounts.some((a) => a.id === accountId)
      ? accountId
      : accounts[0]?.id ?? '';

    if (!targetAccountId) {
      setError('Create an account first.');
      return;
    }

    onAddRecurring({
      type,
      amount: roundMoney(parsedAmount),
      description: description.trim().slice(0, 140),
      category,
      accountId: targetAccountId,
      dayOfMonth: day,
    });
    setFormOpen(false);
    setError(null);
  };

  return (
    <section
      id="recurring"
      aria-labelledby="recurring-heading"
      className="bg-[#FFFFFF] border border-[#C8CDD5] rounded overflow-hidden scroll-mt-20"
    >
      <div className="px-4 py-3 bg-[#F8F9FA] border-b border-[#D4D8DF] flex items-center justify-between gap-2">
        <h2
          id="recurring-heading"
          className="text-sm font-semibold text-[#14171B]"
        >
          Monthly Recurring
        </h2>
        <button
          type="button"
          onClick={() => (formOpen ? setFormOpen(false) : handleOpen())}
          className="px-2.5 py-1 text-xs font-medium text-[#1A1D21] bg-[#E8EBEF] border border-[#C5CBD3] rounded hover:bg-[#DCE0E6] transition-colors whitespace-nowrap shrink-0"
        >
          {formOpen ? 'Close' : '+ Add Recurring'}
        </button>
      </div>

      <div className="px-4 py-2.5 bg-[#F3F4F6] border-b border-[#E0E3E8] text-xs text-[#4B5360] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span>In {formatMoney(recurringMonthlyIn, currency, { showSign: true })}</span>
        <span aria-hidden="true">·</span>
        <span>
          Out{' '}
          {recurringMonthlyOut > 0
            ? formatMoney(-recurringMonthlyOut, currency)
            : formatMoney(0, currency)}
        </span>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="p-4 bg-[#F8F9FA] border-b border-[#D4D8DF] space-y-3"
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setType('out');
                setCategory(EXPENSE_CATEGORIES[0]);
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded border ${
                type === 'out'
                  ? 'bg-[#22262C] text-white border-[#14171B]'
                  : 'bg-white text-[#3B424C] border-[#C5CBD3]'
              }`}
            >
              Monthly Bill
            </button>
            <button
              type="button"
              onClick={() => {
                setType('in');
                setCategory(INCOME_CATEGORIES[0]);
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded border ${
                type === 'in'
                  ? 'bg-[#22262C] text-white border-[#14171B]'
                  : 'bg-white text-[#3B424C] border-[#C5CBD3]'
              }`}
            >
              Monthly Income
            </button>
          </div>

          <div>
            <label
              htmlFor="rec-description"
              className="block text-xs font-medium text-[#3B424C] mb-1"
            >
              Description
            </label>
            <input
              id="rec-description"
              type="text"
              maxLength={140}
              placeholder="e.g. Rack colocation, Hosting MRR"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full h-9 px-2.5 text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] focus:border-[#22262C] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="rec-amount"
                className="block text-xs font-medium text-[#3B424C] mb-1"
              >
                Amount ({symbol})
              </label>
              <input
                id="rec-amount"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-9 px-2.5 font-mono tabular-nums text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] focus:border-[#22262C] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="rec-day"
                className="block text-xs font-medium text-[#3B424C] mb-1"
              >
                Day of month (1-28)
              </label>
              <input
                id="rec-day"
                type="number"
                min="1"
                max="28"
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(e.target.value)}
                className="w-full h-9 px-2.5 font-mono tabular-nums text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] focus:border-[#22262C] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="rec-account"
                className="block text-xs font-medium text-[#3B424C] mb-1"
              >
                Account
              </label>
              <select
                id="rec-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full h-9 px-2 text-xs bg-white border border-[#C5CBD3] rounded text-[#14171B]"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="rec-category"
                className="block text-xs font-medium text-[#3B424C] mb-1"
              >
                Category
              </label>
              <select
                id="rec-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-2 text-xs bg-white border border-[#C5CBD3] rounded text-[#14171B]"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-[#991B1B]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3 py-1.5 text-xs font-medium text-[#3B424C] bg-white border border-[#C5CBD3] rounded hover:bg-[#ECEEF0]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#22262C] border border-[#14171B] rounded hover:bg-[#14171B]"
            >
              Save Recurring
            </button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[#636C7A]">
          No recurring bills or income saved yet. Add servers, subscriptions, or
          retainers to record them in one click.
        </div>
      ) : (
        <div className="divide-y divide-[#E4E7EC]">
          {items.map((item) => {
            const isLoggedThisMonth = item.lastLoggedMonth === currentMonthKey;
            const signedAmount =
              item.type === 'in'
                ? formatMoney(item.amount, currency, { showSign: true })
                : formatMoney(-item.amount, currency);

            return (
              <div
                key={item.id}
                className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-[#F7F8FA] transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#14171B] truncate">
                    {item.description}
                  </div>
                  <div className="mt-0.5 text-xs text-[#636C7A] flex flex-wrap items-center gap-x-1.5">
                    <span>Day {item.dayOfMonth}</span>
                    <span aria-hidden="true">·</span>
                    <span>{accountNames[item.accountId] ?? 'Account'}</span>
                    {isLoggedThisMonth && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#166534] font-medium">
                          Logged this month
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`font-mono tabular-nums text-sm font-medium ${
                      item.type === 'in' ? 'text-[#166534]' : 'text-[#991B1B]'
                    }`}
                  >
                    {signedAmount}
                  </div>
                  <div className="mt-1.5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onLogNow(item)}
                      aria-label={`Log "${item.description}" now`}
                      className="px-2 py-0.5 text-[11px] font-medium text-[#1A1D21] bg-[#E8EBEF] border border-[#C5CBD3] rounded hover:bg-[#DCE0E6] transition-colors whitespace-nowrap"
                    >
                      {isLoggedThisMonth ? 'Log again' : 'Log'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRecurring(item.id)}
                      aria-label={`Remove recurring "${item.description}"`}
                      className="text-[11px] text-[#6B7380] hover:text-[#991B1B] hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
