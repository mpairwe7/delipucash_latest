import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const BLOCKED_HOST_EXACT = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
]);

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    result = ((result << 8) | n) >>> 0;
  }
  return result;
}

function inCidr4(ipInt: number, base: string, bits: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  return (
    inCidr4(n, '0.0.0.0', 8) ||
    inCidr4(n, '10.0.0.0', 8) ||
    inCidr4(n, '100.64.0.0', 10) ||
    inCidr4(n, '127.0.0.0', 8) ||
    inCidr4(n, '169.254.0.0', 16) ||
    inCidr4(n, '172.16.0.0', 12) ||
    inCidr4(n, '192.0.0.0', 24) ||
    inCidr4(n, '192.0.2.0', 24) ||
    inCidr4(n, '192.168.0.0', 16) ||
    inCidr4(n, '198.18.0.0', 15) ||
    inCidr4(n, '198.51.100.0', 24) ||
    inCidr4(n, '203.0.113.0', 24) ||
    inCidr4(n, '224.0.0.0', 4) ||
    inCidr4(n, '240.0.0.0', 4)
  );
}

function expandIpv6(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);

  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.includes('.')) {
    const v4Part = addr.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4Part);
    if (v4Int === null) return null;
    const high = ((v4Int >>> 16) & 0xffff).toString(16);
    const low = (v4Int & 0xffff).toString(16);
    addr = `${addr.slice(0, lastColon)}:${high}:${low}`;
  }

  const sides = addr.split('::');
  if (sides.length > 2) return null;

  const left = sides[0] ? sides[0].split(':').filter(Boolean) : [];
  const right = sides.length === 2 && sides[1] ? sides[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0 || (sides.length === 1 && missing !== 0)) return null;

  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = String(rawIp || '').trim().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version !== 6) return true;

  const g = expandIpv6(ip);
  if (!g) return true;

  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const allZeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;

  if (allZeroPrefix && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true;

  if (allZeroPrefix && (g5 === 0xffff || (g5 === 0 && (g6 !== 0 || g7 > 1)))) {
    const v4 = `${(g6 >>> 8) & 0xff}.${g6 & 0xff}.${(g7 >>> 8) & 0xff}.${g7 & 0xff}`;
    return isPrivateIpv4(v4);
  }

  if ((g0 & 0xfe00) === 0xfc00) return true;
  if ((g0 & 0xffc0) === 0xfe80) return true;
  if ((g0 & 0xff00) === 0xff00) return true;
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return true;
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) return true;
  if (g0 === 0x2002) return true;
  if (g0 === 0x2001 && g1 === 0x0000) return true;
  if (g0 === 0x2001 && g1 === 0x0db8) return true;

  return false;
}

export type WebhookUrlValidationResult =
  | { valid: true; url: URL; resolvedIp?: string; resolvedFamily?: 4 | 6 }
  | { valid: false; reason: string };

export async function validateWebhookUrl(
  urlString: string,
  opts: { requireHttps?: boolean; resolveDns?: boolean } = {},
): Promise<WebhookUrlValidationResult> {
  const requireHttps = opts.requireHttps ?? process.env.NODE_ENV === 'production';
  const resolveDns = opts.resolveDns ?? true;

  if (typeof urlString !== 'string' || urlString.trim().length === 0 || urlString.length > 2048) {
    return { valid: false, reason: 'Invalid URL format' };
  }

  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return { valid: false, reason: 'Invalid URL format' };
  }

  if (requireHttps) {
    if (url.protocol !== 'https:') {
      return { valid: false, reason: 'Webhook URL must use HTTPS' };
    }
  } else if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { valid: false, reason: 'Webhook URL must use HTTP or HTTPS' };
  }

  if (url.username || url.password) {
    return { valid: false, reason: 'Webhook URL must not contain embedded credentials' };
  }

  const bareHost = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!bareHost) {
    return { valid: false, reason: 'Webhook URL is missing a hostname' };
  }

  if (
    BLOCKED_HOST_EXACT.has(bareHost) ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => bareHost.endsWith(suffix))
  ) {
    return { valid: false, reason: 'This host is not allowed for webhook delivery' };
  }

  const literalVersion = net.isIP(bareHost);
  if (literalVersion !== 0) {
    if (isPrivateOrReservedIp(bareHost)) {
      return { valid: false, reason: 'Private or reserved IP addresses are not allowed' };
    }
    return {
      valid: true,
      url,
      resolvedIp: bareHost,
      resolvedFamily: literalVersion === 6 ? 6 : 4,
    };
  }

  if (resolveDns) {
    try {
      const addresses = await dns.lookup(bareHost, { all: true, verbatim: true });
      if (addresses.length === 0) {
        return { valid: false, reason: 'Webhook hostname could not be resolved' };
      }
      for (const entry of addresses) {
        if (isPrivateOrReservedIp(entry.address)) {
          return { valid: false, reason: 'Webhook hostname resolves to a private or reserved IP address' };
        }
      }
      const first = addresses[0];
      if (!first) {
        return { valid: false, reason: 'Webhook hostname could not be resolved' };
      }
      return {
        valid: true,
        url,
        resolvedIp: first.address,
        resolvedFamily: first.family === 6 ? 6 : 4,
      };
    } catch {
      return { valid: false, reason: 'Webhook hostname could not be resolved' };
    }
  }

  return { valid: true, url };
}

export interface SafeWebhookFetchInit extends RequestInit {
  timeoutMs?: number;
  requireHttps?: boolean;
  resolveDns?: boolean;
}

const MAX_WEBHOOK_RESPONSE_BYTES = 256 * 1024;

export async function safeWebhookFetch(urlString: string, init: SafeWebhookFetchInit = {}): Promise<Response> {
  const { timeoutMs = 5000, requireHttps, resolveDns, ...fetchInit } = init;
  const check = await validateWebhookUrl(urlString, { requireHttps, resolveDns });
  if (!check.valid) {
    const err = new Error(check.reason);
    err.name = 'SsrfBlockedError';
    throw err;
  }

  if (!check.resolvedIp || !check.resolvedFamily) {
    const response = await fetch(check.url.toString(), {
      ...fetchInit,
      redirect: 'manual',
      signal: fetchInit.signal ?? AbortSignal.timeout(timeoutMs),
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      const err = new Error('Webhook redirects are not allowed');
      err.name = 'SsrfBlockedError';
      throw err;
    }
    return response;
  }

  const resolvedIp = check.resolvedIp;
  const resolvedFamily = check.resolvedFamily;
  const isHttps = check.url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const headers = new Headers(fetchInit.headers);
  if (!headers.has('host')) headers.set('host', check.url.host);

  const headerObj: Record<string, string> = {};
  headers.forEach((value, key) => {
    headerObj[key] = value;
  });

  let bodyBuf: Buffer | null;
  if (fetchInit.body == null) {
    bodyBuf = null;
  } else if (typeof fetchInit.body === 'string') {
    bodyBuf = Buffer.from(fetchInit.body);
  } else if (Buffer.isBuffer(fetchInit.body)) {
    bodyBuf = fetchInit.body;
  } else if (fetchInit.body instanceof Uint8Array) {
    bodyBuf = Buffer.from(fetchInit.body);
  } else {
    throw new TypeError('Unsupported webhook request body type');
  }
  if (bodyBuf && !headerObj['content-length']) {
    headerObj['content-length'] = String(bodyBuf.byteLength);
  }

  const rawHostname = check.url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const signal = fetchInit.signal ?? AbortSignal.timeout(timeoutMs);

  return new Promise<Response>((resolve, reject) => {
    const reqOptions: https.RequestOptions & { autoSelectFamily?: boolean } = {
      protocol: check.url.protocol,
      hostname: rawHostname,
      port: check.url.port ? Number(check.url.port) : isHttps ? 443 : 80,
      path: `${check.url.pathname}${check.url.search}`,
      method: fetchInit.method || 'GET',
      headers: headerObj,
      autoSelectFamily: false,
      lookup: (_hostname, options, callback) => {
        if (options?.all) {
          callback(null, [{ address: resolvedIp, family: resolvedFamily }]);
          return;
        }
        callback(null, resolvedIp, resolvedFamily);
      },
      ...(isHttps && net.isIP(rawHostname) === 0 ? { servername: rawHostname } : {}),
      signal,
    };

    const req = transport.request(
      reqOptions,
      (res) => {
        const status = res.statusCode ?? 500;
        if (status >= 300 && status < 400) {
          res.resume();
          const err = new Error('Webhook redirects are not allowed');
          err.name = 'SsrfBlockedError';
          reject(err);
          return;
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let aborted = false;
        res.on('data', (chunk: Buffer | string) => {
          if (aborted) return;
          const buf = Buffer.from(chunk);
          totalBytes += buf.byteLength;
          if (totalBytes > MAX_WEBHOOK_RESPONSE_BYTES) {
            aborted = true;
            res.destroy();
            req.destroy();
            const err = new Error('Webhook response exceeded 256 KiB limit');
            err.name = 'SsrfBlockedError';
            reject(err);
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          if (aborted) return;
          const respHeaders = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (Array.isArray(v)) {
              for (const item of v) respHeaders.append(k, item);
            } else if (v !== undefined) {
              respHeaders.set(k, v);
            }
          }
          const nullBody = status === 204 || status === 205 || status === 304;
          resolve(
            new Response(nullBody ? null : Buffer.concat(chunks), {
              status,
              statusText: res.statusMessage || '',
              headers: respHeaders,
            }),
          );
        });
        res.on('error', reject);
      },
    );

    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}
