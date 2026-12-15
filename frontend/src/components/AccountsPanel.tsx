import React, { useState } from 'react';
import type { Account, CurrencyCode } from '../types/ledger';
import {
  CURRENCY_CONFIG,
  formatMoney,
  roundMoney,
  validateAccountDraft,
} from '../lib/ledger';

interface AccountsPanelProps {
  accounts: Account[];
  balances: Record<string, number>;
  totalCash: number;
  currency: CurrencyCode;
  selectedAccountId: string | null;
  transactionCountsByAccount: Record<string, number>;
  onSelectAccount: (accountId: string | null) => void;
  onSaveAccount: (account: {
    id?: string;
    name: string;
    openingBalance: number;
    note: string;
  }) => void;
  onDeleteAccount: (accountId: string) => void;
}

export const AccountsPanel: React.FC<AccountsPanelProps> = ({
  accounts,
  balances,
  totalCash,
  currency,
  selectedAccountId,
  transactionCountsByAccount,
  onSelectAccount,
  onSaveAccount,
  onDeleteAccount,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const openNewForm = () => {
    setEditingId(undefined);
    setName('');
    setOpeningBalance('0');
    setNote('');
    setErrors({});
    setNotice(null);
    setFormOpen(true);
  };

  const openEditForm = (acc: Account) => {
    setEditingId(acc.id);
    setName(acc.name);
    setOpeningBalance(String(acc.openingBalance));
    setNote(acc.note);
    setErrors({});
    setNotice(null);
    setFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateAccountDraft(name, openingBalance, accounts, editingId);
    if (!check.valid) {
      setErrors(check.errors);
      return;
    }
    onSaveAccount({
      id: editingId,
      name: name.trim(),
      openingBalance: roundMoney(Number(openingBalance || '0')),
      note: note.trim(),
    });
    setFormOpen(false);
    setEditingId(undefined);
    setErrors({});
  };

  const handleRemove = (acc: Account) => {
    if (accounts.length <= 1) {
      setNotice('Keep at least one account in your ledger.');
      return;
    }
    const txCount = transactionCountsByAccount[acc.id] ?? 0;
    if (txCount > 0) {
      setNotice(
        `Cannot remove "${acc.name}" while ${txCount} ${
          txCount === 1 ? 'entry uses' : 'entries use'
        } it.`
      );
      return;
    }
    setNotice(null);
    onDeleteAccount(acc.id);
  };

  const symbol = CURRENCY_CONFIG[currency]?.symbol ?? '$';

  return (
    <section
      id="accounts"
      aria-labelledby="accounts-heading"
      className="bg-[#FFFFFF] border border-[#C8CDD5] rounded overflow-hidden scroll-mt-20"
    >
      <div className="px-4 py-3 bg-[#F8F9FA] border-b border-[#D4D8DF] flex items-center justify-between gap-2">
        <h2
          id="accounts-heading"
          className="text-sm font-semibold text-[#14171B]"
        >
          Accounts
        </h2>
        <button
          type="button"
          onClick={() => (formOpen ? setFormOpen(false) : openNewForm())}
          className="px-2.5 py-1 text-xs font-medium text-[#1A1D21] bg-[#E8EBEF] border border-[#C5CBD3] rounded hover:bg-[#DCE0E6] transition-colors whitespace-nowrap shrink-0"
        >
          {formOpen ? 'Close' : '+ New Account'}
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="p-4 bg-[#F8F9FA] border-b border-[#D4D8DF] space-y-3"
        >
          <div>
            <label
              htmlFor="account-name-input"
              className="block text-xs font-medium text-[#3B424C] mb-1"
            >
              Account name
            </label>
            <input
              id="account-name-input"
              type="text"
              maxLength={60}
              placeholder="e.g. Main Checking, Stripe, Tax Stash"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((p) => ({ ...p, name: '' }));
              }}
              className="w-full h-9 px-2.5 text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] focus:border-[#22262C] focus:outline-none"
            />
            {errors.name && (
              <p role="alert" className="mt-1 text-xs text-[#991B1B]">
                {errors.name}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="account-opening-input"
                className="block text-xs font-medium text-[#3B424C] mb-1"
              >
                Starting balance ({symbol})
              </label>
              <input
                id="account-opening-input"
                type="number"
                step="0.01"
                value={openingBalance}
                onChange={(e) => {
                  setOpeningBalance(e.target.value);
                  if (errors.openingBalance)
                    setErrors((p) => ({ ...p, openingBalance: '' }));
                }}
                className="w-full h-9 px-2.5 font-mono tabular-nums text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] focus:border-[#22262C] focus:outline-none"
              />
              {errors.openingBalance && (
                <p role="alert" className="mt-1 text-xs text-[#991B1B]">
                  {errors.openingBalance}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="account-note-input"
                className="block text-xs font-medium text-[#3B424C] mb-1"
              >
                Short note
              </label>
              <input
                id="account-note-input"
                type="text"
                maxLength={120}
                placeholder="Optional label"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full h-9 px-2.5 text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] focus:border-[#22262C] focus:outline-none"
              />
            </div>
          </div>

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
              {editingId ? 'Save Account' : 'Create Account'}
            </button>
          </div>
        </form>
      )}

      {notice && (
        <div
          role="status"
          className="px-4 py-2.5 text-xs bg-[#F3F4F6] border-b border-[#D4D8DF] text-[#991B1B] flex items-center justify-between gap-2"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[#3B424C] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="divide-y divide-[#E4E7EC]">
        <button
          type="button"
          onClick={() => onSelectAccount(null)}
          className={`w-full px-4 py-3 flex items-center justify-between text-left transition-colors ${
            selectedAccountId === null
              ? 'bg-[#ECEEF1] text-[#14171B]'
              : 'bg-white text-[#2E343D] hover:bg-[#F7F8FA]'
          }`}
        >
          <div>
            <div className="text-sm font-semibold">All Accounts</div>
            <div className="text-xs text-[#636C7A]">Combined cash view</div>
          </div>
          <div className="font-mono tabular-nums text-sm font-semibold text-[#14171B]">
            {formatMoney(totalCash, currency)}
          </div>
        </button>

        {accounts.map((acc) => {
          const bal = balances[acc.id] ?? acc.openingBalance;
          const isSelected = selectedAccountId === acc.id;

          return (
            <div
              key={acc.id}
              className={`px-4 py-3 transition-colors ${
                isSelected ? 'bg-[#ECEEF1]' : 'bg-white hover:bg-[#F7F8FA]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onSelectAccount(isSelected ? null : acc.id)}
                  className="flex-1 text-left min-w-0"
                >
                  <div className="text-sm font-medium text-[#14171B] truncate">
                    {acc.name}
                  </div>
                  {acc.note && (
                    <div className="text-xs text-[#636C7A] truncate mt-0.5">
                      {acc.note}
                    </div>
                  )}
                </button>
                <div className="text-right shrink-0">
                  <div
                    className={`font-mono tabular-nums text-sm font-medium ${
                      bal < 0 ? 'text-[#991B1B]' : 'text-[#14171B]'
                    }`}
                  >
                    {formatMoney(bal, currency)}
                  </div>
                  <div className="mt-1 flex items-center justify-end gap-2.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => openEditForm(acc)}
                      aria-label={`Edit account "${acc.name}"`}
                      className="text-[#525A66] hover:text-[#14171B] hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(acc)}
                      aria-label={`Remove account "${acc.name}"`}
                      className="text-[#6B7380] hover:text-[#991B1B] hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
