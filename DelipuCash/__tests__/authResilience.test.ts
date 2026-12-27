import { decodeJwtPayload, isTokenExpiringSoon } from '@/utils/auth/jwt';
import { silentRefresh } from '@/services/tokenRefresh';
import { useAuthStore, type AuthData } from '@/utils/auth/store';
import { SubscriptionStatus, UserRole } from '@/types';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(() => Promise.resolve(null)),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
}));

function makeBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeJwt(payload: Record<string, unknown>): string {
  return `${makeBase64Url('{"alg":"HS256","typ":"JWT"}')}.${makeBase64Url(JSON.stringify(payload))}.sig`;
}

const seedAuth: AuthData = {
  token: 'old-access-token',
  refreshToken: 'valid-refresh-token',
  user: {
    id: 'u-1',
    email: 'alice@example.com',
    firstName: 'Alice',
    lastName: 'Doe',
    phone: '+256700000001',
    points: 100,
    avatar: null,
    role: UserRole.USER,
    subscriptionStatus: SubscriptionStatus.INACTIVE,
    surveysubscriptionStatus: SubscriptionStatus.INACTIVE,
    currentSubscriptionId: null,
    privacySettings: null,
    twoFactorEnabled: false,
    emailVerified: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
};

describe('utils/auth/jwt', () => {
  it('decodes unpadded Base64URL payloads containing - and _ characters', () => {
    const tokenMod2 = makeJwt({ sub: 'u?>~', note: 'a>>?', exp: 1900000000 });
    const tokenMod3 = makeJwt({ sub: 'u?>~', note: 'a>>??', exp: 1900000000 });
    const seg2 = tokenMod2.split('.')[1];
    const seg3 = tokenMod3.split('.')[1];
    expect(seg2.includes('-') || seg2.includes('_')).toBe(true);
    expect(seg2.includes('=')).toBe(false);
    expect(seg3.includes('=')).toBe(false);
    expect(decodeJwtPayload(tokenMod2)).toEqual({ sub: 'u?>~', note: 'a>>?', exp: 1900000000 });
    expect(decodeJwtPayload(tokenMod3)).toEqual({ sub: 'u?>~', note: 'a>>??', exp: 1900000000 });
  });

  it('returns null for malformed, missing-segment, invalid-length, or non-object tokens', () => {
    expect(decodeJwtPayload('')).toBeNull();
    expect(decodeJwtPayload('only.two')).toBeNull();
    expect(decodeJwtPayload('a.b.c')).toBeNull();
    expect(decodeJwtPayload(`a.${makeBase64Url('not-json')}.c`)).toBeNull();
    expect(decodeJwtPayload(`a.${makeBase64Url('[1,2,3]')}.c`)).toBeNull();
  });

  it('evaluates expiry and buffer window accurately', () => {
    const nowMs = 1_700_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);
    const expired = makeJwt({ exp: nowSec - 10 });
    const expiringSoon = makeJwt({ exp: nowSec + 60 });
    const fresh = makeJwt({ exp: nowSec + 600 });
    const noExp = makeJwt({ sub: 'u-1' });

    expect(isTokenExpiringSoon(expired, 0, nowMs)).toBe(true);
    expect(isTokenExpiringSoon(expiringSoon, 0, nowMs)).toBe(false);
    expect(isTokenExpiringSoon(expiringSoon, 120_000, nowMs)).toBe(true);
    expect(isTokenExpiringSoon(fresh, 120_000, nowMs)).toBe(false);
    expect(isTokenExpiringSoon(noExp, 120_000, nowMs)).toBe(false);
    expect(isTokenExpiringSoon('bad.token', 0, nowMs)).toBe(true);
  });
});

describe('services/tokenRefresh#silentRefresh', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    useAuthStore.setState({ auth: seedAuth, isReady: true });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('updates auth state on valid 200 refresh response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        token: 'new-access-token',
        refreshToken: 'new-refresh-token',
      }),
    }) as jest.Mock;

    const result = await silentRefresh();
    expect(result?.token).toBe('new-access-token');
    expect(result?.refreshToken).toBe('new-refresh-token');
    expect(useAuthStore.getState().auth?.token).toBe('new-access-token');
    expect(useAuthStore.getState().auth?.user).toEqual(seedAuth.user);
  });

  it('clears auth on explicit 401 or 403 rejection', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 }) as jest.Mock;
    expect(await silentRefresh()).toBeNull();
    expect(useAuthStore.getState().auth).toBeNull();

    useAuthStore.setState({ auth: seedAuth, isReady: true });
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403 }) as jest.Mock;
    expect(await silentRefresh()).toBeNull();
    expect(useAuthStore.getState().auth).toBeNull();
  });

  it('preserves auth on transient 503 server error', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 }) as jest.Mock;
    expect(await silentRefresh()).toBeNull();
    expect(useAuthStore.getState().auth).toEqual(seedAuth);
  });

  it('preserves auth on network error', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed')) as jest.Mock;
    expect(await silentRefresh()).toBeNull();
    expect(useAuthStore.getState().auth).toEqual(seedAuth);
  });

  it('preserves auth on malformed or whitespace-only 200 payload', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: 'unexpected shape' }),
    }) as jest.Mock;
    expect(await silentRefresh()).toBeNull();
    expect(useAuthStore.getState().auth).toEqual(seedAuth);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ token: '   ', refreshToken: 'r' }),
    }) as jest.Mock;
    expect(await silentRefresh()).toBeNull();
    expect(useAuthStore.getState().auth).toEqual(seedAuth);
  });

  it('keeps existing refreshToken when 200 response omits it and clears when missing initially', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ token: 'new-access-only' }),
    }) as jest.Mock;
    const result = await silentRefresh();
    expect(result?.token).toBe('new-access-only');
    expect(result?.refreshToken).toBe(seedAuth.refreshToken);

    useAuthStore.setState({ auth: { ...seedAuth, refreshToken: '' }, isReady: true });
    expect(await silentRefresh()).toBeNull();
    expect(useAuthStore.getState().auth).toBeNull();
  });

  it('does not resurrect session if user signs out while refresh is in flight', async () => {
    let resolveFetch!: (value: unknown) => void;
    global.fetch = jest.fn().mockImplementation(
      () => new Promise((resolve) => { resolveFetch = resolve; }),
    ) as jest.Mock;

    const p = silentRefresh();
    useAuthStore.getState().setAuth(null);

    resolveFetch({
      ok: true,
      status: 200,
      json: async () => ({ token: 'late-token', refreshToken: 'late-refresh' }),
    });

    expect(await p).toBeNull();
    expect(useAuthStore.getState().auth).toBeNull();
  });

  it('coalesces concurrent calls into a single network request', async () => {
    let resolveFetch!: (value: unknown) => void;
    global.fetch = jest.fn().mockImplementation(
      () => new Promise((resolve) => { resolveFetch = resolve; }),
    ) as jest.Mock;

    const p1 = silentRefresh();
    const p2 = silentRefresh();

    resolveFetch({
      ok: true,
      status: 200,
      json: async () => ({ token: 'coalesced-token', refreshToken: 'coalesced-refresh' }),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(r1?.token).toBe('coalesced-token');
    expect(r2?.token).toBe('coalesced-token');
  });
});
