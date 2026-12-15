export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface AuthSession {
  user: AuthUser;
  token: string;
}

export interface BackendHealth {
  status: string;
  backend: 'python' | 'rust' | 'go' | 'php' | string;
  version: string;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
