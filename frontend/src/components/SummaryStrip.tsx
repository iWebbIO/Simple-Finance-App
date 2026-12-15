import React from 'react';
import type { CurrencyCode, MonthlySummary } from '../types/ledger';
import { formatMoney } from '../lib/ledger';

interface SummaryStripProps {
  summary: MonthlySummary;
  currency: CurrencyCode;
  accountCount: number;
  monthLabel: string;
}

export const SummaryStrip: React.FC<SummaryStripProps> = ({
  summary,
  currency,
  accountCount,
  monthLabel,
}) => {
  const netTone =
    summary.monthNet > 0
      ? 'text-[#166534]'
      : summary.monthNet < 0
        ? 'text-[#991B1B]'
        : 'text-[#1A1D21]';

  const runwayText =
    summary.runwayMonths === null
      ? 'Cashflow positive'
      : summary.runwayMonths === 0
        ? '0 months runway'
        : `~${summary.runwayMonths.toFixed(1)} mo runway at current burn`;

  return (
    <section
      aria-label="Financial summary"
      className="bg-[#F8F9FA] border border-[#C8CDD5] rounded grid grid-cols-2 lg:grid-cols-4"
    >
      <div className="p-3.5 sm:p-5 border-b border-r lg:border-b-0 border-[#D4D8DF]">
        <div className="text-xs font-medium text-[#525A66]">Total Cash</div>
        <div
          data-testid="summary-total-cash"
          className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold text-[#14171B] tracking-tight"
        >
          {formatMoney(summary.totalCash, currency)}
        </div>
        <div className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[#636C7A]">
          Across {accountCount} {accountCount === 1 ? 'account' : 'accounts'}
        </div>
      </div>

      <div className="p-3.5 sm:p-5 border-b lg:border-b-0 lg:border-r border-[#D4D8DF]">
        <div className="text-xs font-medium text-[#525A66]">Money In</div>
        <div
          data-testid="summary-month-in"
          className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold text-[#166534] tracking-tight"
        >
          {formatMoney(summary.monthIn, currency, { showSign: true })}
        </div>
        <div className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[#636C7A]">
          {monthLabel}
        </div>
      </div>

      <div className="p-3.5 sm:p-5 border-r border-[#D4D8DF]">
        <div className="text-xs font-medium text-[#525A66]">Money Out</div>
        <div
          data-testid="summary-month-out"
          className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold text-[#991B1B] tracking-tight"
        >
          {summary.monthOut > 0
            ? formatMoney(-summary.monthOut, currency)
            : formatMoney(0, currency)}
        </div>
        <div className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[#636C7A]">
          {monthLabel}
        </div>
      </div>

      <div className="p-3.5 sm:p-5">
        <div className="text-xs font-medium text-[#525A66]">Net This Month</div>
        <div
          data-testid="summary-month-net"
          className={`mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight ${netTone}`}
        >
          {formatMoney(summary.monthNet, currency, { showSign: true })}
        </div>
        <div className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[#636C7A]">
          {runwayText}
        </div>
      </div>
    </section>
  );
};
