import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CurrencyCode, WorkspaceSettings } from '../types/ledger';
import { CURRENCY_CONFIG } from '../lib/ledger';

interface DataSettingsModalProps {
  open: boolean;
  settings: WorkspaceSettings;
  onClose: () => void;
  onUpdateSettings: (next: WorkspaceSettings) => void;
  onExportCsv: () => void;
  onDownloadBackup: () => void;
  onImportBackup: (rawJson: string) => { ok: boolean; message: string };
  onLoadSampleData: () => void;
  onClearAllData: () => void;
}

export const DataSettingsModal: React.FC<DataSettingsModalProps> = ({
  open,
  settings,
  onClose,
  onUpdateSettings,
  onExportCsv,
  onDownloadBackup,
  onImportBackup,
  onLoadSampleData,
  onClearAllData,
}) => {
  const [workspaceName, setWorkspaceName] = useState(settings.workspaceName);
  const [currency, setCurrency] = useState<CurrencyCode>(settings.currency);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setWorkspaceName(settings.workspaceName);
      setCurrency(settings.currency);
      setStatusMessage(null);
      setConfirmClear(false);
    }
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = workspaceName.trim() || 'FlatLedger';
    onUpdateSettings({
      workspaceName: cleaned.slice(0, 80),
      currency,
    });
    setStatusMessage({ tone: 'ok', text: 'Workspace settings saved.' });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = onImportBackup(content);
      setStatusMessage({
        tone: result.ok ? 'ok' : 'err',
        text: result.message,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#14171B]/45 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-lg bg-[#FFFFFF] border border-[#B8BFC9] rounded overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#F3F4F6] border-b border-[#D4D8DF] flex items-center justify-between">
          <h2
            id="settings-modal-title"
            className="text-sm font-semibold text-[#14171B]"
          >
            Data &amp; Workspace Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1 text-[#4B5360] hover:text-[#14171B] rounded"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
          {statusMessage && (
            <div
              role="status"
              className={`px-3.5 py-2.5 text-xs rounded border ${
                statusMessage.tone === 'ok'
                  ? 'bg-[#F0F7F2] border-[#BDD7C4] text-[#166534]'
                  : 'bg-[#FDF2F2] border-[#E5BABA] text-[#991B1B]'
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          {/* Workspace preferences */}
          <form onSubmit={handleSaveSettings} className="space-y-3">
            <h3 className="text-xs font-semibold text-[#3B424C]">Workspace</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="settings-workspace-name"
                  className="block text-xs text-[#525A66] mb-1"
                >
                  Company or Ledger Name
                </label>
                <input
                  id="settings-workspace-name"
                  type="text"
                  maxLength={80}
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  className="w-full h-9 px-3 text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="settings-currency"
                  className="block text-xs text-[#525A66] mb-1"
                >
                  Currency
                </label>
                <select
                  id="settings-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full h-9 px-2.5 text-sm bg-[#F8F9FA] border border-[#C5CBD3] rounded text-[#14171B] focus:bg-white focus:border-[#22262C] focus:outline-none"
                >
                  {(Object.keys(CURRENCY_CONFIG) as CurrencyCode[]).map(
                    (code) => (
                      <option key={code} value={code}>
                        {CURRENCY_CONFIG[code].label}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-medium bg-[#22262C] text-white rounded hover:bg-[#14171B] transition-colors"
              >
                Save Workspace
              </button>
            </div>
          </form>

          {/* Export / Import */}
          <div className="pt-4 border-t border-[#E0E3E8] space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-[#3B424C]">
                Export &amp; Portable Backups
              </h3>
              <p className="mt-0.5 text-xs text-[#636C7A]">
                All data lives in your browser and syncs across open tabs.
                Export plain CSV for spreadsheets or JSON to commit to Git or
                move machines.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onExportCsv();
                  setStatusMessage({
                    tone: 'ok',
                    text: 'CSV file downloaded.',
                  });
                }}
                className="px-3.5 py-2 text-xs font-medium text-[#1A1D21] bg-[#F1F3F5] border border-[#C5CBD3] rounded hover:bg-[#E4E7EC]"
              >
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  onDownloadBackup();
                  setStatusMessage({
                    tone: 'ok',
                    text: 'Full JSON backup downloaded.',
                  });
                }}
                className="px-3.5 py-2 text-xs font-medium text-[#1A1D21] bg-[#F1F3F5] border border-[#C5CBD3] rounded hover:bg-[#E4E7EC]"
              >
                Download JSON Backup
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 text-xs font-medium text-[#1A1D21] bg-[#F1F3F5] border border-[#C5CBD3] rounded hover:bg-[#E4E7EC]"
              >
                Import JSON Backup
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleFileChange}
                className="hidden"
                aria-label="Upload JSON backup file"
              />
            </div>
          </div>

          {/* Reset options */}
          <div className="pt-4 border-t border-[#E0E3E8] space-y-3">
            <h3 className="text-xs font-semibold text-[#3B424C]">
              Reset Ledger
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onLoadSampleData();
                  setConfirmClear(false);
                  setStatusMessage({
                    tone: 'ok',
                    text: 'Loaded sample hosting company ledger.',
                  });
                }}
                className="px-3.5 py-2 text-xs font-medium text-[#1A1D21] bg-[#F1F3F5] border border-[#C5CBD3] rounded hover:bg-[#E4E7EC]"
              >
                Load Sample Data
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="px-3.5 py-2 text-xs font-medium text-[#991B1B] bg-[#FDF2F2] border border-[#E5BABA] rounded hover:bg-[#F9E3E3]"
                >
                  Start Fresh (Clear All)
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAllData();
                      setConfirmClear(false);
                      setStatusMessage({
                        tone: 'ok',
                        text: 'Cleared all entries. You are starting fresh.',
                      });
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#991B1B] rounded hover:bg-[#7F1D1D]"
                  >
                    Confirm Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-3 py-2 text-xs font-medium text-[#3B424C] bg-white border border-[#C5CBD3] rounded"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
