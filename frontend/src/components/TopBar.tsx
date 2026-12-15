import React from 'react';
import type { AuthUser, BackendHealth, SyncStatus } from '../types/auth';

interface TopBarProps {
  user: AuthUser | null;
  localMode: boolean;
  syncStatus: SyncStatus;
  backendHealth: BackendHealth | null;
  onAddEntry: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
  onSwitchToSignIn: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  user,
  localMode,
  syncStatus,
  backendHealth,
  onAddEntry,
  onOpenSettings,
  onSignOut,
  onSwitchToSignIn,
}) => {
  const syncLabel = localMode
    ? 'Local only'
    : syncStatus === 'syncing'
      ? 'Syncing...'
      : syncStatus === 'error'
        ? 'Sync error'
        : backendHealth
          ? `Synced (${backendHealth.backend})`
          : 'Synced';

  const syncBadgeClass = localMode
    ? 'bg-[#ECEEF0] text-[#525A66] border-[#C5CBD3]'
    : syncStatus === 'error'
      ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
      : syncStatus === 'syncing'
        ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
        : 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]';

  return (
    <header className="sticky top-0 z-30 bg-[#E3E6EA] border-b border-[#C5CBD3]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="#ledger"
            className="text-base font-bold tracking-tight text-[#14171B] whitespace-nowrap shrink-0"
          >
            FlatLedger
          </a>
          <span
            className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded border font-mono text-[11px] whitespace-nowrap shrink-0 ${syncBadgeClass}`}
          >
            {syncLabel}
          </span>
        </div>

        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-[#3F4650]"
        >
          <a
            href="#ledger"
            className="hover:text-[#14171B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Ledger
          </a>
          <a
            href="#accounts"
            className="hover:text-[#14171B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Accounts
          </a>
          <a
            href="#recurring"
            className="hover:text-[#14171B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Recurring
          </a>
          <button
            type="button"
            onClick={onOpenSettings}
            className="hover:text-[#14171B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Data &amp; Settings
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#3F4650]">
              <span className="max-w-[150px] truncate font-medium text-[#14171B]" title={user.email}>
                {user.name}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="px-2.5 py-1.5 text-xs font-medium bg-white text-[#2E343D] rounded border border-[#C5CBD3] hover:bg-[#F3F5F7] transition-colors whitespace-nowrap"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSwitchToSignIn}
              className="px-2.5 py-1.5 text-xs font-medium bg-white text-[#2E343D] rounded border border-[#C5CBD3] hover:bg-[#F3F5F7] transition-colors whitespace-nowrap"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={onAddEntry}
            className="px-4 py-2 text-sm font-medium bg-[#22262C] text-white rounded border border-[#14171B] hover:bg-[#14171B] transition-colors whitespace-nowrap shrink-0"
          >
            Add Entry
          </button>
        </div>
      </div>
    </header>
  );
};
