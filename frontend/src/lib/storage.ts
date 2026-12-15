import type { AuthSession } from '../types/auth';
import type { LedgerState } from '../types/ledger';
import { parseImportedBackup } from './ledger';
import { createSeedState } from './seed';

const STORAGE_KEY_PREFIX = 'flatledger_state_v1';
const SESSION_KEY = 'flatledger_auth_session_v1';
const CHANNEL_NAME = 'flatledger_sync_channel_v1';

function storageKeyFor(scope: string): string {
  return scope === 'local' ? STORAGE_KEY_PREFIX : `${STORAGE_KEY_PREFIX}_${scope}`;
}

export function loadAuthSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      parsed &&
      typeof parsed.token === 'string' &&
      parsed.token.length > 0 &&
      parsed.user &&
      typeof parsed.user.id === 'string' &&
      typeof parsed.user.email === 'string'
    ) {
      return parsed as AuthSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadLedgerState(scope = 'local'): LedgerState {
  if (typeof window === 'undefined') {
    return createSeedState();
  }
  const key = storageKeyFor(scope);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      const seed = createSeedState();
      window.localStorage.setItem(key, JSON.stringify(seed));
      return seed;
    }
    const parsed = parseImportedBackup(raw);
    if (parsed.ok) {
      return parsed.state;
    }
    return createSeedState();
  } catch {
    return createSeedState();
  }
}

export function saveLedgerState(
  state: LedgerState,
  broadcast = true,
  scope = 'local'
): void {
  if (typeof window === 'undefined') return;
  const key = storageKeyFor(scope);
  try {
    const serialized = JSON.stringify(state);
    window.localStorage.setItem(key, serialized);
    if (broadcast && typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.postMessage({ type: 'SYNC_STATE', scope, state });
      channel.close();
    }
  } catch {
    // Storage quota or privacy mode fallback: keep in memory safely
  }
}

/**
 * Subscribes to cross-tab updates via both BroadcastChannel and the window
 * storage event so any open tab for the same user reflects changes immediately.
 */
export function subscribeToCrossTabSync(
  scope: string,
  onRemoteState: (state: LedgerState) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const key = storageKeyFor(scope);

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== key || !event.newValue) return;
    const parsed = parseImportedBackup(event.newValue);
    if (parsed.ok) {
      onRemoteState(parsed.state);
    }
  };

  window.addEventListener('storage', handleStorage);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent) => {
      if (
        event.data?.type === 'SYNC_STATE' &&
        event.data.scope === scope &&
        event.data.state
      ) {
        onRemoteState(event.data.state as LedgerState);
      }
    };
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      channel.close();
    }
  };
}
