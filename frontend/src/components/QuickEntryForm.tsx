import React, { useEffect, useRef, useState } from 'react';
import type {
  Account,
  CurrencyCode,
  TransactionDraft,
  TransactionType,
} from '../types/ledger';
import {
  CURRENCY_CONFIG,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  validateTransactionDraft,
} from '../lib/ledger';

interface QuickEntryFormProps {
  accounts: Account[];
  currency: CurrencyCode;
  initialDraft: TransactionDraft;
  isEditing: boolean;
  onSubmit: (draft: TransactionDraft) => void;
  onCancel: () => void;
}

export const QuickEntryForm: React.FC<QuickEntryFormProps> = ({
  accounts,
  currency,
  initialDraft,
  isEditing,
  onSubmit,
  onCancel,
}) => {
  const [draft, setDraft] = useState<TransactionDraft>(initialDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const amountInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(initialDraft);
    setErrors({});
    amountInputRef.current?.focus();
  }, [initialDraft]);

  const categories =
    draft.type === 'in'
      ? INCOME_CATEGORIES
      : draft.type === 'out'
        ? EXPENSE_CATEGORIES
        : ['Transfer'];

  const handleTypeChange = (nextType: TransactionType) => {
    const nextCategories =
      nextType === 'in'
        ? INCOME_CATEGORIES
        : nextType === 'out'
          ? EXPENSE_CATEGORIES
          : ['Transfer'];

    let nextToAccountId = draft.toAccountId;
    if (nextType === 'transfer') {
      if (!nextToAccountId || nextToAccountId === draft.accountId) {
        const other = accounts.find((a) => a.id !== draft.accountId);
        nextToAccountId = other?.id ?? '';
      }
    } else {
      nextToAccountId = undefined;
    }

    setDraft((prev) => ({
      ...prev,
      type: nextType,
      category: nextCategories[0],
      toAccountId: nextToAccountId,
    }));
    setErrors({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateTransactionDraft(draft, accounts);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    onSubmit({
      ...draft,
      description: draft.description.trim(),
      note: draft.note.trim(),
      category:
        draft.type === 'transfer' ? 'Transfer' : draft.category || categories[0],
    });
  };

  const submitLabel = isEditing
    ? 'Update Entry'
    : draft.type === 'in'
      ? 'Save Money In'
      : draft.type === 'out'
        ? 'Save Money Out'
        : 'Save Transfer';

  const symbol = CURRENCY_CONFIG[currency]?.symbol ?? '$';

  const formTitle = isEditing
    ? 'Edit Entry'
    : draft.type === 'in'
      ? 'Record Money In'
      : draft.type === 'out'
        ? 'Record Money Out'
        : 'Move Money Between Accounts';

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-label={isEditing ? 'Edit ledger entry' : 'Add ledger entry'}
      className="bg-[#FFFFFF] border border-[#B8BFC9] rounded p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DCE0E6]">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-[#14171B]">{formTitle}</h2>
          {isEditing && (
            <div className="flex items-center gap-1" role="group" aria-label="Entry type">
              <button
                type="button"
                onClick={() => handleTypeChange('in')}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                  draft.type === 'in'
                    ? 'bg-[#22262C] text-white border-[#14171B]'
                    : 'bg-[#F1F3F5] text-[#3B424C] border-[#CBD0D8] hover:bg-[#E4E7EC]'
                }`}
              >
                + In
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange('out')}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                  draft.type === 'out'
                    ? 'bg-[#22262C] text-white border-[#14171B]'
                    : 'bg-[#F1F3F5] text-[#3B424C] border-[#CBD0D8] hover:bg-[#E4E7EC]'
                }`}
              >
                − Out
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange('transfer')}
                disabled={accounts.length < 2}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                  draft.type === 'transfer'
                    ? 'bg-[#22262C] text-white border-[#14171B]'
                    : 'bg-[#F1F3F5] text-[#3B424C] border-[#CBD0D8] hover:bg-[#E4E7EC]'
                }`}
              >
                Move
              </button>
            </div>
          )}
        </div>

        <span className="text-xs text-[#636C7A]">
          {draft.type === 'transfer'
            ? 'Updates both accounts without changing monthly totals'
            : 'Plain entry — no accounting jargon'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
        <div className="sm:col-span-3">
          <label
            htmlFor="entry-amount"
            className="block text-xs font-medium text-[#3B424C] mb-1"
          >
            Amount ({symbol})
          </label>
          <input
            ref={amountInputRef}
            id="entry-amount"
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            placeholder="0.00"
            value={draft.amount}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, amount: e.target.value }));
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: '' }));
            }}
            className="w-full h-10 px-3 font-mono tabular-nums text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
          />
          {errors.amount && (
            <p role="alert" className="mt-1 text-xs text-[#991B1B]">
              {errors.amount}
            </p>
          )}
        </div>

        <div className="sm:col-span-6">
          <label
            htmlFor="entry-description"
            className="block text-xs font-medium text-[#3B424C] mb-1"
          >
            Description
          </label>
          <input
            id="entry-description"
            type="text"
            maxLength={140}
            placeholder={
              draft.type === 'in'
                ? 'e.g. Stripe payout, customer invoice #1045'
                : draft.type === 'out'
                  ? 'e.g. Hetzner bare-metal node, Cloudflare DNS'
                  : 'e.g. Monthly tax set-aside'
            }
            value={draft.description}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, description: e.target.value }));
              if (errors.description)
                setErrors((prev) => ({ ...prev, description: '' }));
            }}
            className="w-full h-10 px-3 text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
          />
          {errors.description && (
            <p role="alert" className="mt-1 text-xs text-[#991B1B]">
              {errors.description}
            </p>
          )}
        </div>

        <div className="sm:col-span-3">
          <label
            htmlFor="entry-date"
            className="block text-xs font-medium text-[#3B424C] mb-1"
          >
            Date
          </label>
          <input
            id="entry-date"
            type="date"
            value={draft.date}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, date: e.target.value }));
              if (errors.date) setErrors((prev) => ({ ...prev, date: '' }));
            }}
            className="w-full h-10 px-3 font-mono tabular-nums text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
          />
          {errors.date && (
            <p role="alert" className="mt-1 text-xs text-[#991B1B]">
              {errors.date}
            </p>
          )}
        </div>

        <div className="sm:col-span-4">
          <label
            htmlFor="entry-account"
            className="block text-xs font-medium text-[#3B424C] mb-1"
          >
            {draft.type === 'transfer' ? 'From Account' : 'Account'}
          </label>
          <select
            id="entry-account"
            value={draft.accountId}
            onChange={(e) => {
              const nextFrom = e.target.value;
              setDraft((prev) => ({ ...prev, accountId: nextFrom }));
              if (errors.accountId || errors.toAccountId) {
                setErrors((prev) => ({
                  ...prev,
                  accountId: '',
                  toAccountId: '',
                }));
              }
            }}
            className="w-full h-10 px-3 text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
          >
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </select>
          {errors.accountId && (
            <p role="alert" className="mt-1 text-xs text-[#991B1B]">
              {errors.accountId}
            </p>
          )}
        </div>

        {draft.type === 'transfer' ? (
          <div className="sm:col-span-4">
            <label
              htmlFor="entry-to-account"
              className="block text-xs font-medium text-[#3B424C] mb-1"
            >
              To Account
            </label>
            <select
              id="entry-to-account"
              value={draft.toAccountId ?? ''}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, toAccountId: e.target.value }));
                if (errors.toAccountId)
                  setErrors((prev) => ({ ...prev, toAccountId: '' }));
              }}
              className="w-full h-10 px-3 text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
            >
              <option value="">Select destination...</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
            {errors.toAccountId && (
              <p role="alert" className="mt-1 text-xs text-[#991B1B]">
                {errors.toAccountId}
              </p>
            )}
          </div>
        ) : (
          <div className="sm:col-span-4">
            <label
              htmlFor="entry-category"
              className="block text-xs font-medium text-[#3B424C] mb-1"
            >
              Category
            </label>
            <select
              id="entry-category"
              value={draft.category}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, category: e.target.value }))
              }
              className="w-full h-10 px-3 text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="sm:col-span-4">
          <label
            htmlFor="entry-note"
            className="block text-xs font-medium text-[#3B424C] mb-1"
          >
            Note (optional)
          </label>
          <input
            id="entry-note"
            type="text"
            maxLength={200}
            placeholder="Invoice #, vendor, or context"
            value={draft.note}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, note: e.target.value }))
            }
            className="w-full h-10 px-3 text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-sm font-medium text-[#3B424C] bg-[#F1F3F5] border border-[#C5CBD3] rounded hover:bg-[#E3E6EB] transition-colors whitespace-nowrap shrink-0"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="px-4 py-2 text-sm font-medium text-white bg-[#22262C] border border-[#14171B] rounded hover:bg-[#14171B] transition-colors whitespace-nowrap shrink-0"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
};
