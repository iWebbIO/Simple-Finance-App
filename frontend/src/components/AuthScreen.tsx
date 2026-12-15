import React, { useState } from 'react';
import type { AuthSession, BackendHealth } from '../types/auth';
import { ApiError, getApiBaseUrl, loginUser, registerUser } from '../lib/api';

interface AuthScreenProps {
  backendHealth: BackendHealth | null;
  checkingHealth: boolean;
  onAuthenticated: (session: AuthSession) => void;
  onContinueOffline: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  backendHealth,
  checkingHealth,
  onAuthenticated,
  onContinueOffline,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const session =
        mode === 'register'
          ? await registerUser({ name: name.trim(), email: email.trim(), password })
          : await loginUser({ email: email.trim(), password });
      onAuthenticated(session);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(
          `Could not reach the FlatLedger API at ${getApiBaseUrl()}. Start one of the backends (Python, Rust, Go, or PHP) or continue in Local-Only Mode.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#ECEEF0] text-[#1A1D21]">
      <header className="bg-[#E3E6EA] border-b border-[#C5CBD3]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <span className="text-base font-bold tracking-tight text-[#14171B]">
            FlatLedger
          </span>

          <div className="flex items-center gap-2 font-mono text-xs">
            {checkingHealth ? (
              <span className="px-2.5 py-1 rounded bg-[#D7DCE2] text-[#3F4650]">
                Checking API...
              </span>
            ) : backendHealth ? (
              <span className="px-2.5 py-1 rounded bg-[#DCFCE7] text-[#166534] border border-[#BBF7D0]">
                API Connected · {backendHealth.backend} v{backendHealth.version}
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
                API Offline · Local Mode Available
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-[#C5CBD3] rounded-md shadow-xs overflow-hidden">
          <div className="px-6 py-5 border-b border-[#E2E6EB] bg-[#F7F8FA]">
            <h1 className="text-lg font-semibold text-[#14171B] tracking-tight">
              {mode === 'login' ? 'Sign in to FlatLedger' : 'Create your FlatLedger account'}
            </h1>
            <p className="mt-1 text-xs text-[#5E6673]">
              Open-source financial ledger with interchangeable Python, Rust, Go, and PHP backends.
            </p>
          </div>

          <div className="px-6 pt-5">
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#ECEEF0] rounded border border-[#D2D6DD] text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-1.5 rounded transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-[#14171B] shadow-2xs border border-[#C5CBD3]'
                    : 'text-[#525A66] hover:text-[#14171B]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-1.5 rounded transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-[#14171B] shadow-2xs border border-[#C5CBD3]'
                    : 'text-[#525A66] hover:text-[#14171B]'
                }`}
              >
                Create Account
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div
                role="alert"
                className="px-3 py-2.5 text-xs bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] rounded"
              >
                {error}
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-[#2E343D] mb-1"
                >
                  Name or Team
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Engineering"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] placeholder:text-[#8A94A3]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#2E343D] mb-1"
              >
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full px-3 py-2 text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] placeholder:text-[#8A94A3]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#2E343D] mb-1"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 8 characters' : '••••••••'}
                className="w-full px-3 py-2 text-sm bg-white border border-[#C5CBD3] rounded text-[#14171B] placeholder:text-[#8A94A3]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 text-sm font-medium bg-[#22262C] text-white rounded border border-[#14171B] hover:bg-[#14171B] disabled:opacity-60 transition-colors"
            >
              {submitting
                ? mode === 'register'
                  ? 'Creating account...'
                  : 'Signing in...'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Sign In'}
            </button>

            <div className="pt-3 border-t border-[#E6E9ED] text-center space-y-2">
              <p className="text-xs text-[#5E6673]">
                Want to explore without running a backend server?
              </p>
              <button
                type="button"
                onClick={onContinueOffline}
                className="w-full py-2 text-xs font-medium bg-[#F3F5F7] text-[#2E343D] border border-[#C5CBD3] rounded hover:bg-[#E7EBEF] transition-colors"
              >
                Continue in Local-Only Mode (Browser Storage)
              </button>
            </div>
          </form>
        </div>
      </main>

      <footer className="border-t border-[#D2D6DD] bg-[#E6E9ED]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 text-xs text-[#525A66] flex flex-wrap items-center justify-between gap-2">
          <span>FlatLedger · Open-source financial ledger (MIT)</span>
          <span className="font-mono">API Target: {getApiBaseUrl()}</span>
        </div>
      </footer>
    </div>
  );
};
