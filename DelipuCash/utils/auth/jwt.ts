export function decodeJwtPayload<T extends Record<string, unknown> = { exp?: number }>(
  token: string,
): T | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;

  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const remainder = base64.length % 4;
  if (remainder === 1) return null;
  const padded = remainder === 0 ? base64 : base64 + '='.repeat(4 - remainder);

  try {
    const parsed: unknown = JSON.parse(atob(padded));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

export function isTokenExpiringSoon(
  token: string,
  bufferMs = 0,
  nowMs = Date.now(),
): boolean {
  const payload = decodeJwtPayload<{ exp?: unknown }>(token);
  if (!payload) return true;
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return false;
  }
  return payload.exp * 1000 - nowMs <= bufferMs;
}
