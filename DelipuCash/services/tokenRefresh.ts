/**
 * Silent token refresh with promise coalescing.
 *
 * When the access token expires (401), any number of concurrent callers
 * can call `silentRefresh()`. Only ONE network request fires; all callers
 * await the same promise.
 *
 * On explicit auth failure (missing refresh token, HTTP 401/403): clears auth.
 * On transient failure (5xx, network error, malformed 200 payload): preserves
 * existing auth and returns null so offline sessions are not dropped.
 */

import type { AuthData } from '@/utils/auth/store';

const rawApiUrl = process.env.EXPO_PUBLIC_API_URL || 'https://delipucash-latest.vercel.app';
const apiBase = rawApiUrl.replace(/\/+$/, '').replace(/\/api$/i, '');
// Inlined to break the api.ts ↔ tokenRefresh.ts require cycle.
const REFRESH_TOKEN_PATH = '/api/auth/refresh-token';

// Module-level coalescing state
let refreshPromise: Promise<AuthData | null> | null = null;

interface AuthStoreAdapter {
  getAuth: () => AuthData | null;
  setAuth: (auth: AuthData | null) => void;
}

let authStoreAdapter: AuthStoreAdapter | null = null;

export function registerAuthStore(adapter: AuthStoreAdapter): void {
  authStoreAdapter = adapter;
}

/**
 * Perform a silent refresh. Returns the new AuthData on success, null on failure.
 * If a refresh is already in-flight, piggybacks on the existing promise.
 */
export async function silentRefresh(): Promise<AuthData | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = doRefresh().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

async function doRefresh(): Promise<AuthData | null> {
  if (!authStoreAdapter) {
    if (__DEV__) console.warn('[TokenRefresh] Auth store adapter not registered');
    return null;
  }
  const auth = authStoreAdapter.getAuth();
  if (!auth?.refreshToken) {
    authStoreAdapter.setAuth(null);
    return null;
  }

  try {
    const res = await fetch(`${apiBase}${REFRESH_TOKEN_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: auth.refreshToken }),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        authStoreAdapter.setAuth(null);
      }
      return null;
    }

    const data: unknown = await res.json();
    if (
      !data ||
      typeof data !== 'object' ||
      typeof (data as { token?: unknown }).token !== 'string' ||
      !(data as { token: string }).token.trim()
    ) {
      return null;
    }

    const latestAuth = authStoreAdapter.getAuth();
    if (!latestAuth || latestAuth.refreshToken !== auth.refreshToken) {
      return null;
    }

    const typed = data as {
      token: string;
      refreshToken?: unknown;
      user?: AuthData['user'];
    };
    const nextRefreshToken =
      typeof typed.refreshToken === 'string' && typed.refreshToken.trim().length > 0
        ? typed.refreshToken
        : auth.refreshToken;

    const newAuth: AuthData = {
      token: typed.token,
      refreshToken: nextRefreshToken,
      user: typed.user ?? latestAuth.user,
    };

    authStoreAdapter.setAuth(newAuth);
    return newAuth;
  } catch {
    return null;
  }
}

/**
 * Check if a response status indicates an expired access token (client should refresh).
 */
export function isTokenExpiredResponse(status: number): boolean {
  return status === 401;
}
