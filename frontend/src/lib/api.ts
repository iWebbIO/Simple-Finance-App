import type { AuthSession, AuthUser, BackendHealth } from '../types/auth';
import type { LedgerState } from '../types/ledger';

const rawBase = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const API_BASE = rawBase.replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!response.ok) {
    const message =
      typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export function getApiBaseUrl(): string {
  return API_BASE || window.location.origin;
}

export async function checkBackendHealth(): Promise<BackendHealth | null> {
  try {
    return await request<BackendHealth>('/api/health', { method: 'GET' });
  } catch {
    return null;
  }
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthSession> {
  return request<AuthSession>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthSession> {
  return request<AuthSession>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchCurrentUser(token: string): Promise<AuthUser> {
  const res = await request<{ user: AuthUser }>(
    '/api/auth/me',
    { method: 'GET' },
    token
  );
  return res.user;
}

export async function logoutUser(token: string): Promise<void> {
  try {
    await request<{ ok: boolean }>(
      '/api/auth/logout',
      { method: 'POST' },
      token
    );
  } catch {
    // Best-effort revocation; local session is still cleared
  }
}

export async function fetchRemoteLedger(
  token: string
): Promise<LedgerState | null> {
  const res = await request<{ ledger: LedgerState | null }>(
    '/api/ledger',
    { method: 'GET' },
    token
  );
  return res.ledger;
}

export async function syncRemoteLedger(
  token: string,
  state: LedgerState
): Promise<{ ok: boolean; updatedAt: string }> {
  return request<{ ok: boolean; updatedAt: string }>(
    '/api/ledger',
    {
      method: 'PUT',
      body: JSON.stringify(state),
    },
    token
  );
}
