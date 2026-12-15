import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { SummaryStrip } from './components/SummaryStrip';
import { QuickEntryForm } from './components/QuickEntryForm';
import { LedgerTable } from './components/LedgerTable';
import { AccountsPanel } from './components/AccountsPanel';
import { RecurringPanel } from './components/RecurringPanel';
import { DataSettingsModal } from './components/DataSettingsModal';
import { AuthScreen } from './components/AuthScreen';
import type { AuthSession, BackendHealth, SyncStatus } from './types/auth';
import type {
  LedgerState,
  RecurringItem,
  Transaction,
  TransactionDraft,
  TransactionType,
  WorkspaceSettings,
} from './types/ledger';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  computeAccountBalances,
  computeMonthlySummary,
  computeRunningBalances,
  exportTransactionsToCsv,
  filterTransactionsWithBalance,
  getMonthKey,
  getTodayIso,
  parseImportedBackup,
  roundMoney,
} from './lib/ledger';
import { createEmptyState, createSeedState } from './lib/seed';
import {
  clearAuthSession,
  loadAuthSession,
  loadLedgerState,
  saveAuthSession,
  saveLedgerState,
  subscribeToCrossTabSync,
} from './lib/storage';
import {
  ApiError,
  checkBackendHealth,
  fetchCurrentUser,
  fetchRemoteLedger,
  logoutUser,
  syncRemoteLedger,
} from './lib/api';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(y, m - 1, 1));
}

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadAuthSession());
  const [localMode, setLocalMode] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(null);
  const [checkingHealth, setCheckingHealth] = useState<boolean>(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');

  const storageScope = session ? session.user.id : 'local';

  const [state, setState] = useState<LedgerState>(() => loadLedgerState(storageScope));
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [entryFormOpen, setEntryFormOpen] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [activeDraft, setActiveDraft] = useState<TransactionDraft | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deletedUndo, setDeletedUndo] = useState<Transaction | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const syncTimerRef = useRef<number | null>(null);

  // Check backend health & verify persisted session on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const health = await checkBackendHealth();
      if (!cancelled) {
        setBackendHealth(health);
        setCheckingHealth(false);
      }

      const stored = loadAuthSession();
      if (!stored) {
        if (!cancelled) setAuthReady(true);
        return;
      }

      try {
        const user = await fetchCurrentUser(stored.token);
        if (cancelled) return;
        const verified: AuthSession = { user, token: stored.token };
        saveAuthSession(verified);
        setSession(verified);

        const remote = await fetchRemoteLedger(verified.token);
        if (cancelled) return;
        if (remote) {
          saveLedgerState(remote, false, verified.user.id);
          setState(remote);
        } else {
          const initial = loadLedgerState(verified.user.id);
          setState(initial);
          await syncRemoteLedger(verified.token, initial);
        }
        setSyncStatus('synced');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          clearAuthSession();
          setSession(null);
        } else {
          // Backend temporarily unreachable; keep cached state
          setState(loadLedgerState(stored.user.id));
          setSyncStatus('error');
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const scheduleRemoteSync = useCallback(
    (nextState: LedgerState) => {
      if (!session || localMode) return;
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      setSyncStatus('syncing');
      syncTimerRef.current = window.setTimeout(async () => {
        try {
          await syncRemoteLedger(session.token, nextState);
          setSyncStatus('synced');
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            clearAuthSession();
            setSession(null);
            setToastMessage('Session expired. Please sign in again.');
          } else {
            setSyncStatus('error');
          }
        }
      }, 250);
    },
    [session, localMode]
  );

  // Persist locally, broadcast across open tabs, and sync to active backend
  const commitState = useCallback(
    (updater: (prev: LedgerState) => LedgerState) => {
      setState((prev) => {
        const next = {
          ...updater(prev),
          updatedAt: new Date().toISOString(),
        };
        saveLedgerState(next, true, storageScope);
        scheduleRemoteSync(next);
        return next;
      });
    },
    [storageScope, scheduleRemoteSync]
  );

  // Receive instant live updates from other open browser tabs
  useEffect(() => {
    return subscribeToCrossTabSync(storageScope, (remoteState) => {
      setState(remoteState);
    });
  }, [storageScope]);

  // Auto-dismiss quiet feedback toast after 3.5s
  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const handleAuthenticated = async (newSession: AuthSession) => {
    saveAuthSession(newSession);
    setSession(newSession);
    setLocalMode(false);
    setSyncStatus('syncing');

    try {
      const remote = await fetchRemoteLedger(newSession.token);
      if (remote) {
        saveLedgerState(remote, false, newSession.user.id);
        setState(remote);
      } else {
        const seed = createSeedState();
        seed.settings.workspaceName = `${newSession.user.name}'s Ledger`;
        saveLedgerState(seed, false, newSession.user.id);
        setState(seed);
        await syncRemoteLedger(newSession.token, seed);
      }
      setSyncStatus('synced');
    } catch {
      setState(loadLedgerState(newSession.user.id));
      setSyncStatus('error');
    }
  };

  const handleSignOut = async () => {
    if (session) {
      await logoutUser(session.token);
    }
    clearAuthSession();
    setSession(null);
    setLocalMode(false);
    setSyncStatus('idle');
    setSelectedAccountId(null);
    setDeletedUndo(null);
    setEntryFormOpen(false);
  };

  const handleContinueOffline = () => {
    setLocalMode(true);
    setState(loadLedgerState('local'));
    setSyncStatus('offline');
  };

  const openQuickEntry = useCallback(
    (type: TransactionType) => {
      const primaryAccountId = selectedAccountId ?? state.accounts[0]?.id ?? '';
      const otherAccount = state.accounts.find((a) => a.id !== primaryAccountId);

      setEditingTxId(null);
      setActiveDraft({
        date: getTodayIso(),
        type,
        amount: '',
        description: '',
        category:
          type === 'in'
            ? INCOME_CATEGORIES[0]
            : type === 'out'
              ? EXPENSE_CATEGORIES[0]
              : 'Transfer',
        accountId: primaryAccountId,
        toAccountId: type === 'transfer' ? otherAccount?.id ?? '' : undefined,
        note: '',
      });
      setEntryFormOpen(true);
    },
    [selectedAccountId, state.accounts]
  );

  // Engineer-friendly keyboard shortcuts: N = new entry, / = search, Esc = close form
  useEffect(() => {
    if (!session && !localMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape' && entryFormOpen && !settingsOpen) {
        setEntryFormOpen(false);
        setEditingTxId(null);
        return;
      }

      if (isTyping || settingsOpen || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        openQuickEntry('out');
      } else if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [session, localMode, entryFormOpen, settingsOpen, openQuickEntry]);

  const currentMonthKey = getMonthKey(getTodayIso());
  const monthLabel = formatMonthLabel(currentMonthKey);

  const accountNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const acc of state.accounts) {
      map[acc.id] = acc.name;
    }
    return map;
  }, [state.accounts]);

  const accountBalances = useMemo(
    () => computeAccountBalances(state.accounts, state.transactions),
    [state.accounts, state.transactions]
  );

  const summary = useMemo(
    () =>
      computeMonthlySummary(
        state.accounts,
        state.transactions,
        state.recurring,
        currentMonthKey
      ),
    [state.accounts, state.transactions, state.recurring, currentMonthKey]
  );

  const transactionCountsByAccount = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tx of state.transactions) {
      counts[tx.accountId] = (counts[tx.accountId] ?? 0) + 1;
      if (tx.toAccountId) {
        counts[tx.toAccountId] = (counts[tx.toAccountId] ?? 0) + 1;
      }
    }
    return counts;
  }, [state.transactions]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const tx of state.transactions) {
      if (tx.category) set.add(tx.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [state.transactions]);

  const rowsWithBalance = useMemo(
    () => computeRunningBalances(state.accounts, state.transactions, selectedAccountId),
    [state.accounts, state.transactions, selectedAccountId]
  );

  const filteredRows = useMemo(
    () =>
      filterTransactionsWithBalance(
        rowsWithBalance,
        {
          search,
          type: typeFilter,
          category: categoryFilter,
        },
        accountNames
      ),
    [rowsWithBalance, search, typeFilter, categoryFilter, accountNames]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#ECEEF0] text-sm text-[#525A66] font-mono">
        Loading FlatLedger...
      </div>
    );
  }

  if (!session && !localMode) {
    return (
      <AuthScreen
        backendHealth={backendHealth}
        checkingHealth={checkingHealth}
        onAuthenticated={handleAuthenticated}
        onContinueOffline={handleContinueOffline}
      />
    );
  }

  const handleSubmitEntry = (draft: TransactionDraft) => {
    const parsedAmount = roundMoney(Number(draft.amount));

    if (editingTxId) {
      commitState((prev) => ({
        ...prev,
        transactions: prev.transactions.map((tx) =>
          tx.id === editingTxId
            ? {
                ...tx,
                date: draft.date,
                type: draft.type,
                amount: parsedAmount,
                description: draft.description,
                category: draft.type === 'transfer' ? 'Transfer' : draft.category,
                accountId: draft.accountId,
                toAccountId: draft.type === 'transfer' ? draft.toAccountId : undefined,
                note: draft.note,
              }
            : tx
        ),
      }));
      setToastMessage('Entry updated.');
    } else {
      const newTx: Transaction = {
        id: makeId('tx'),
        date: draft.date,
        type: draft.type,
        amount: parsedAmount,
        description: draft.description,
        category: draft.type === 'transfer' ? 'Transfer' : draft.category,
        accountId: draft.accountId,
        toAccountId: draft.type === 'transfer' ? draft.toAccountId : undefined,
        note: draft.note,
        createdAt: new Date().toISOString(),
      };
      commitState((prev) => ({
        ...prev,
        transactions: [newTx, ...prev.transactions],
      }));
      setToastMessage('Entry added to ledger.');
    }

    setEntryFormOpen(false);
    setEditingTxId(null);
    setActiveDraft(null);
  };

  const handleEditEntry = (tx: Transaction) => {
    setEditingTxId(tx.id);
    setActiveDraft({
      id: tx.id,
      date: tx.date,
      type: tx.type,
      amount: String(tx.amount),
      description: tx.description,
      category: tx.category,
      accountId: tx.accountId,
      toAccountId: tx.toAccountId,
      note: tx.note,
    });
    setEntryFormOpen(true);
    document.getElementById('ledger')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleDeleteEntry = (tx: Transaction) => {
    commitState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((item) => item.id !== tx.id),
    }));
    setDeletedUndo(tx);
  };

  const handleUndoDelete = () => {
    if (!deletedUndo) return;
    const restored = deletedUndo;
    commitState((prev) => ({
      ...prev,
      transactions: [restored, ...prev.transactions],
    }));
    setDeletedUndo(null);
    setToastMessage(`Restored "${restored.description}".`);
  };

  const handleSaveAccount = (accInput: {
    id?: string;
    name: string;
    openingBalance: number;
    note: string;
  }) => {
    if (accInput.id) {
      commitState((prev) => ({
        ...prev,
        accounts: prev.accounts.map((acc) =>
          acc.id === accInput.id
            ? {
                ...acc,
                name: accInput.name,
                openingBalance: accInput.openingBalance,
                note: accInput.note,
              }
            : acc
        ),
      }));
      setToastMessage(`Updated account "${accInput.name}".`);
    } else {
      const newAcc = {
        id: makeId('acc'),
        name: accInput.name,
        openingBalance: accInput.openingBalance,
        note: accInput.note,
        createdAt: new Date().toISOString(),
      };
      commitState((prev) => ({
        ...prev,
        accounts: [...prev.accounts, newAcc],
      }));
      setToastMessage(`Added account "${accInput.name}".`);
    }
  };

  const handleDeleteAccount = (accountId: string) => {
    if (selectedAccountId === accountId) {
      setSelectedAccountId(null);
    }
    commitState((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== accountId),
    }));
  };

  const handleLogRecurring = (item: RecurringItem) => {
    const today = getTodayIso();
    const newTx: Transaction = {
      id: makeId('tx'),
      date: today,
      type: item.type,
      amount: item.amount,
      description: item.description,
      category: item.category,
      accountId: item.accountId,
      note: 'Logged from monthly recurring',
      createdAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      transactions: [newTx, ...prev.transactions],
      recurring: prev.recurring.map((r) =>
        r.id === item.id ? { ...r, lastLoggedMonth: getMonthKey(today) } : r
      ),
    }));
    setToastMessage(`Logged "${item.description}".`);
  };

  const handleAddRecurring = (item: Omit<RecurringItem, 'id'>) => {
    const created: RecurringItem = {
      ...item,
      id: makeId('rec'),
    };
    commitState((prev) => ({
      ...prev,
      recurring: [...prev.recurring, created],
    }));
    setToastMessage(`Added recurring item "${item.description}".`);
  };

  const handleDeleteRecurring = (id: string) => {
    commitState((prev) => ({
      ...prev,
      recurring: prev.recurring.filter((r) => r.id !== id),
    }));
  };

  const handleUpdateSettings = (nextSettings: WorkspaceSettings) => {
    commitState((prev) => ({
      ...prev,
      settings: nextSettings,
    }));
  };

  const handleExportCsv = () => {
    const csv = exportTransactionsToCsv(
      rowsWithBalance,
      accountNames,
      state.settings.currency
    );
    triggerDownload(
      `flatledger-${getTodayIso()}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  const handleDownloadBackup = () => {
    triggerDownload(
      `flatledger-backup-${getTodayIso()}.json`,
      JSON.stringify(state, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleImportBackup = (rawJson: string) => {
    const parsed = parseImportedBackup(rawJson);
    if (!parsed.ok) {
      return { ok: false, message: parsed.error };
    }
    setSelectedAccountId(null);
    setDeletedUndo(null);
    saveLedgerState(parsed.state, true, storageScope);
    scheduleRemoteSync(parsed.state);
    setState(parsed.state);
    return {
      ok: true,
      message: `Restored ${parsed.state.transactions.length} entries across ${parsed.state.accounts.length} accounts.`,
    };
  };

  const handleLoadSampleData = () => {
    const sample = createSeedState();
    setSelectedAccountId(null);
    setDeletedUndo(null);
    saveLedgerState(sample, true, storageScope);
    scheduleRemoteSync(sample);
    setState(sample);
  };

  const handleClearAllData = () => {
    const empty = createEmptyState(state.settings.workspaceName);
    setSelectedAccountId(null);
    setDeletedUndo(null);
    saveLedgerState(empty, true, storageScope);
    scheduleRemoteSync(empty);
    setState(empty);
  };

  const handleClearAllFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setSelectedAccountId(null);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#ECEEF0] text-[#1A1D21]">
      <TopBar
        user={session?.user ?? null}
        localMode={localMode}
        syncStatus={syncStatus}
        backendHealth={backendHealth}
        onAddEntry={() => {
          openQuickEntry('out');
          document.getElementById('ledger')?.scrollIntoView({ behavior: 'smooth' });
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onSignOut={handleSignOut}
        onSwitchToSignIn={() => setLocalMode(false)}
      />

      <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Quiet Workspace Header */}
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-[#14171B] tracking-tight">
              {state.settings.workspaceName}
            </h1>
            <p className="mt-0.5 text-xs text-[#5E6673]">
              Single-page company ledger · {monthLabel} · {state.settings.currency}
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs font-medium text-[#3F4650]">
            <button
              type="button"
              onClick={handleExportCsv}
              className="hover:text-[#14171B] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="hover:text-[#14171B] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Backup JSON
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="md:hidden hover:text-[#14171B] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Settings
            </button>
          </div>
        </div>

        {/* 4-Column Flat Summary Strip */}
        <SummaryStrip
          summary={summary}
          currency={state.settings.currency}
          accountCount={state.accounts.length}
          monthLabel={monthLabel}
        />

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Main Column: Quick Actions + Entry Form + Ledger Table */}
          <section
            id="ledger"
            aria-label="Ledger"
            className="lg:col-span-8 space-y-4 scroll-mt-20"
          >
            {/* Simple Action Buttons Row */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openQuickEntry('in')}
                  className={`px-3.5 py-2 text-sm font-medium border rounded transition-colors whitespace-nowrap shrink-0 ${
                    entryFormOpen && !editingTxId && activeDraft?.type === 'in'
                      ? 'bg-[#22262C] text-white border-[#14171B]'
                      : 'bg-[#FFFFFF] text-[#166534] border-[#BFC6D0] hover:bg-[#F3F5F7]'
                  }`}
                >
                  + Money In
                </button>
                <button
                  type="button"
                  onClick={() => openQuickEntry('out')}
                  className={`px-3.5 py-2 text-sm font-medium border rounded transition-colors whitespace-nowrap shrink-0 ${
                    entryFormOpen && !editingTxId && activeDraft?.type === 'out'
                      ? 'bg-[#22262C] text-white border-[#14171B]'
                      : 'bg-[#FFFFFF] text-[#991B1B] border-[#BFC6D0] hover:bg-[#F3F5F7]'
                  }`}
                >
                  − Money Out
                </button>
                <button
                  type="button"
                  onClick={() => openQuickEntry('transfer')}
                  className={`px-3.5 py-2 text-sm font-medium border rounded transition-colors whitespace-nowrap shrink-0 ${
                    entryFormOpen && !editingTxId && activeDraft?.type === 'transfer'
                      ? 'bg-[#22262C] text-white border-[#14171B]'
                      : 'bg-[#FFFFFF] text-[#2E343D] border-[#BFC6D0] hover:bg-[#F3F5F7]'
                  }`}
                >
                  ⇄ Transfer
                </button>
              </div>

              {toastMessage && (
                <span
                  role="status"
                  className="text-xs font-medium text-[#2E343D] bg-[#E3E6EA] border border-[#C5CBD3] px-2.5 py-1 rounded"
                >
                  {toastMessage}
                </span>
              )}
            </div>

            {/* Quiet Undo Delete Banner */}
            {deletedUndo && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#F7F8FA] border border-[#C5CBD3] rounded text-xs text-[#2E343D]"
              >
                <span>
                  Deleted{' '}
                  <strong className="font-semibold text-[#14171B]">
                    {deletedUndo.description}
                  </strong>
                  .
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleUndoDelete}
                    className="font-semibold text-[#14171B] underline underline-offset-2 hover:text-black"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletedUndo(null)}
                    className="text-[#525A66] hover:text-[#14171B]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {/* Inline Quick Entry Form */}
            {entryFormOpen && activeDraft && (
              <QuickEntryForm
                accounts={state.accounts}
                currency={state.settings.currency}
                initialDraft={activeDraft}
                isEditing={Boolean(editingTxId)}
                onSubmit={handleSubmitEntry}
                onCancel={() => {
                  setEntryFormOpen(false);
                  setEditingTxId(null);
                  setActiveDraft(null);
                }}
              />
            )}

            {/* Main Ledger Table */}
            <LedgerTable
              rows={filteredRows}
              totalTransactionCount={state.transactions.length}
              currency={state.settings.currency}
              accountNames={accountNames}
              selectedAccountId={selectedAccountId}
              search={search}
              typeFilter={typeFilter}
              categoryFilter={categoryFilter}
              availableCategories={availableCategories}
              searchInputRef={searchInputRef}
              onSearchChange={setSearch}
              onTypeFilterChange={setTypeFilter}
              onCategoryFilterChange={setCategoryFilter}
              onClearAccountFilter={() => setSelectedAccountId(null)}
              onClearAllFilters={handleClearAllFilters}
              onEdit={handleEditEntry}
              onDelete={handleDeleteEntry}
              onStartQuickEntry={openQuickEntry}
            />
          </section>

          {/* Right Rail: Accounts & Monthly Recurring */}
          <aside className="lg:col-span-4 space-y-5">
            <AccountsPanel
              accounts={state.accounts}
              balances={accountBalances}
              totalCash={summary.totalCash}
              currency={state.settings.currency}
              selectedAccountId={selectedAccountId}
              transactionCountsByAccount={transactionCountsByAccount}
              onSelectAccount={setSelectedAccountId}
              onSaveAccount={handleSaveAccount}
              onDeleteAccount={handleDeleteAccount}
            />

            <RecurringPanel
              items={state.recurring}
              accounts={state.accounts}
              accountNames={accountNames}
              currency={state.settings.currency}
              currentMonthKey={currentMonthKey}
              recurringMonthlyIn={summary.recurringMonthlyIn}
              recurringMonthlyOut={summary.recurringMonthlyOut}
              onLogNow={handleLogRecurring}
              onAddRecurring={handleAddRecurring}
              onDeleteRecurring={handleDeleteRecurring}
            />
          </aside>
        </div>
      </main>

      <footer className="mt-8 border-t border-[#D2D6DD] bg-[#E6E9ED]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#525A66]">
          <span>
            FlatLedger · Open-source financial ledger (MIT) ·{' '}
            {localMode
              ? 'Local-only browser storage'
              : backendHealth
                ? `Synced with ${backendHealth.backend} backend`
                : 'Backend sync enabled'}
          </span>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="font-medium text-[#2E343D] hover:text-[#14171B] hover:underline underline-offset-4"
          >
            Data &amp; Settings
          </button>
        </div>
      </footer>

      <DataSettingsModal
        open={settingsOpen}
        settings={state.settings}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onExportCsv={handleExportCsv}
        onDownloadBackup={handleDownloadBackup}
        onImportBackup={handleImportBackup}
        onLoadSampleData={handleLoadSampleData}
        onClearAllData={handleClearAllData}
      />
    </div>
  );
}
