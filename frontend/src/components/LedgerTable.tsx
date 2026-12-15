import React from 'react';
import { Search, X } from 'lucide-react';
import type {
  CurrencyCode,
  Transaction,
  TransactionType,
} from '../types/ledger';
import type { TransactionWithBalance } from '../lib/ledger';
import { formatMoney } from '../lib/ledger';

interface LedgerTableProps {
  rows: TransactionWithBalance[];
  totalTransactionCount: number;
  currency: CurrencyCode;
  accountNames: Record<string, string>;
  selectedAccountId: string | null;
  search: string;
  typeFilter: 'all' | TransactionType;
  categoryFilter: string;
  availableCategories: string[];
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onSearchChange: (val: string) => void;
  onTypeFilterChange: (val: 'all' | TransactionType) => void;
  onCategoryFilterChange: (val: string) => void;
  onClearAccountFilter: () => void;
  onClearAllFilters: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
  onStartQuickEntry: (type: TransactionType) => void;
}

export const LedgerTable: React.FC<LedgerTableProps> = ({
  rows,
  totalTransactionCount,
  currency,
  accountNames,
  selectedAccountId,
  search,
  typeFilter,
  categoryFilter,
  availableCategories,
  searchInputRef,
  onSearchChange,
  onTypeFilterChange,
  onCategoryFilterChange,
  onClearAccountFilter,
  onClearAllFilters,
  onEdit,
  onDelete,
  onStartQuickEntry,
}) => {
  const hasActiveFilters =
    Boolean(search.trim()) ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    selectedAccountId !== null;

  const selectedAccountName = selectedAccountId
    ? accountNames[selectedAccountId] ?? 'Account'
    : null;

  return (
    <div className="bg-[#FFFFFF] border border-[#C8CDD5] rounded overflow-hidden">
      {/* Filter Toolbar */}
      <div className="p-3.5 sm:p-4 bg-[#F8F9FA] border-b border-[#D4D8DF] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 text-[#6B7380] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search ledger entries"
              placeholder="Search description, category, or note..."
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full h-9 pl-9 pr-8 text-sm bg-[#FFFFFF] border border-[#C5CBD3] rounded text-[#14171B] placeholder:text-[#78808C] focus:border-[#22262C] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#636C7A] hover:text-[#14171B]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center bg-[#E8EBEF] border border-[#CBD0D8] rounded p-0.5"
              role="group"
              aria-label="Filter by entry type"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'in', label: 'In' },
                  { id: 'out', label: 'Out' },
                  { id: 'transfer', label: 'Transfers' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTypeFilterChange(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === tab.id
                      ? 'bg-[#FFFFFF] text-[#14171B] border border-[#C5CBD3]'
                      : 'text-[#4B5360] hover:text-[#14171B] border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value)}
              className="h-9 px-2.5 text-xs font-medium bg-[#FFFFFF] border border-[#C5CBD3] rounded text-[#2E343D] focus:border-[#22262C] focus:outline-none"
            >
              <option value="all">All Categories</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedAccountName && (
          <div className="flex items-center justify-between text-xs text-[#3B424C] pt-2 border-t border-[#E0E3E8]">
            <span>
              Account view:{' '}
              <strong className="font-semibold text-[#14171B]">
                {selectedAccountName}
              </strong>{' '}
              (running balance reflects this account)
            </span>
            <button
              type="button"
              onClick={onClearAccountFilter}
              className="font-medium text-[#22262C] underline underline-offset-2 hover:text-[#000000] whitespace-nowrap shrink-0"
            >
              Show all accounts
            </button>
          </div>
        )}
      </div>

      {/* Table or Empty State */}
      {rows.length === 0 ? (
        <div className="px-6 py-12 text-center bg-[#FFFFFF]">
          {totalTransactionCount === 0 ? (
            <div className="max-w-sm mx-auto space-y-3">
              <p className="text-sm font-medium text-[#1A1D21]">
                Your ledger is empty.
              </p>
              <p className="text-xs text-[#636C7A] leading-relaxed">
                Record customer payments, server bills, or bank transfers.
                Everything stays in one plain table with automatic running
                balances.
              </p>
              <div className="pt-1 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onStartQuickEntry('in')}
                  className="px-3.5 py-2 text-xs font-medium bg-[#22262C] text-white rounded hover:bg-[#14171B] transition-colors whitespace-nowrap shrink-0"
                >
                  + Money In
                </button>
                <button
                  type="button"
                  onClick={() => onStartQuickEntry('out')}
                  className="px-3.5 py-2 text-xs font-medium bg-[#F1F3F5] text-[#1A1D21] border border-[#C5CBD3] rounded hover:bg-[#E4E7EC] transition-colors whitespace-nowrap shrink-0"
                >
                  - Money Out
                </button>
              </div>
            </div>
          ) : (
            <div className="max-w-sm mx-auto space-y-2.5">
              <p className="text-sm font-medium text-[#1A1D21]">
                No entries match your current filter.
              </p>
              <p className="text-xs text-[#636C7A]">
                Try another search term or clear your active filters.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onClearAllFilters}
                  className="mt-1 px-3.5 py-1.5 text-xs font-medium bg-[#F1F3F5] text-[#1A1D21] border border-[#C5CBD3] rounded hover:bg-[#E4E7EC] transition-colors"
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F3F4F6] border-b border-[#D4D8DF] text-xs font-semibold text-[#4B5360]">
                <th className="py-2.5 px-4 whitespace-nowrap w-[112px]">Date</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Account</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap w-[130px]">
                  Amount
                </th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap w-[130px] hidden sm:table-cell">
                  Balance
                </th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap w-[110px]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] text-sm">
              {rows.map(({ transaction: tx, runningBalance }) => {
                const fromName = accountNames[tx.accountId] ?? 'Unknown';
                const toName = tx.toAccountId
                  ? accountNames[tx.toAccountId] ?? 'Unknown'
                  : '';

                let amountText = '';
                let amountColor = 'text-[#1A1D21]';

                if (tx.type === 'in') {
                  amountText = formatMoney(tx.amount, currency, {
                    showSign: true,
                  });
                  amountColor = 'text-[#166534]';
                } else if (tx.type === 'out') {
                  amountText = formatMoney(-tx.amount, currency);
                  amountColor = 'text-[#991B1B]';
                } else {
                  if (selectedAccountId === tx.accountId) {
                    amountText = formatMoney(-tx.amount, currency);
                    amountColor = 'text-[#4B5360]';
                  } else if (selectedAccountId === tx.toAccountId) {
                    amountText = formatMoney(tx.amount, currency, {
                      showSign: true,
                    });
                    amountColor = 'text-[#1A1D21]';
                  } else {
                    amountText = formatMoney(tx.amount, currency);
                    amountColor = 'text-[#4B5360]';
                  }
                }

                return (
                  <tr
                    key={tx.id}
                    className="hover:bg-[#F7F8FA] transition-colors align-top"
                  >
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#4B5360] whitespace-nowrap pt-3.5">
                      {tx.date}
                    </td>
                    <td className="py-3 px-4 min-w-[200px]">
                      <div className="font-medium text-[#14171B] leading-snug">
                        {tx.description}
                      </div>
                      <div className="mt-0.5 text-xs text-[#636C7A] flex flex-wrap items-center gap-x-1.5">
                        <span>
                          {tx.type === 'transfer' ? 'Transfer' : tx.category}
                        </span>
                        {tx.note && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{tx.note}</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#3B424C] whitespace-nowrap pt-3.5">
                      {tx.type === 'transfer'
                        ? `${fromName} → ${toName}`
                        : fromName}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap pt-3.5 ${amountColor}`}
                    >
                      {amountText}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#4B5360] whitespace-nowrap pt-3.5 hidden sm:table-cell">
                      {formatMoney(runningBalance, currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap pt-3">
                      <div className="inline-flex items-center gap-2.5 text-xs">
                        <button
                          type="button"
                          onClick={() => onEdit(tx)}
                          aria-label={`Edit "${tx.description}"`}
                          className="font-medium text-[#3B424C] hover:text-[#14171B] hover:underline underline-offset-2 py-0.5"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(tx)}
                          aria-label={`Delete "${tx.description}"`}
                          className="font-medium text-[#6B7380] hover:text-[#991B1B] hover:underline underline-offset-2 py-0.5"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Quiet count footer */}
      <div className="px-4 py-2.5 bg-[#F8F9FA] border-t border-[#E0E3E8] flex items-center justify-between text-xs text-[#636C7A]">
        <span className="font-mono tabular-nums">
          Showing {rows.length} of {totalTransactionCount}{' '}
          {totalTransactionCount === 1 ? 'entry' : 'entries'}
        </span>
        <span className="hidden sm:inline">
          Shortcuts: N to add · / to search
        </span>
      </div>
    </div>
  );
};
