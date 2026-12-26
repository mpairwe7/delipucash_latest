import { isProduction } from './env.ts';

const maskPhone = (phone) => {
  const s = String(phone || '');
  if (s.length <= 6) return '***';
  return `${s.slice(0, 3)}***${s.slice(-3)}`;
};

const maskEmail = (email) => {
  const s = String(email || '');
  const at = s.indexOf('@');
  if (at <= 1) return '***';
  return `${s[0]}***${s.slice(at)}`;
};

const maskSecret = (val) => {
  const s = String(val || '');
  if (s.length <= 6) return '***';
  return `${s.slice(0, 3)}***`;
};

const PHONE_KEYS = new Set(['phonenumber', 'phone', 'msisdn', 'partyid', 'payer', 'payee']);
const EMAIL_KEYS = new Set(['email', 'useremail']);
const SECRET_KEYS = new Set([
  'token',
  'access_token',
  'accesstoken',
  'refreshtoken',
  'pin',
  'apikey',
  'api_key',
  'secret',
  'client_secret',
  'clientsecret',
  'authorization',
  'password',
  'subscriptionkey',
  'ocp-apim-subscription-key',
  'privatekey',
]);

const SHOULD_MASK = isProduction() || (process.env.X_TARGET_ENVIRONMENT && process.env.X_TARGET_ENVIRONMENT !== 'sandbox');

const sanitise = (data, seen = new WeakSet()) => {
  if (data === null || data === undefined) return data;
  if (typeof data === 'bigint') return data.toString();
  if (data instanceof Date) return data.toISOString();
  if (data instanceof Error) {
    return {
      name: data.name,
      message: data.message,
      ...(isProduction() ? {} : { stack: data.stack }),
    };
  }
  if (typeof data !== 'object') return data;
  if (!SHOULD_MASK) return data;
  if (seen.has(data)) return '[Circular]';
  seen.add(data);

  if (Array.isArray(data)) {
    return data.map((item) => sanitise(item, seen));
  }

  const clone = {};
  for (const [key, val] of Object.entries(data)) {
    const lower = key.toLowerCase();
    if (SECRET_KEYS.has(lower)) {
      clone[key] = maskSecret(val);
    } else if (PHONE_KEYS.has(lower) && typeof val !== 'object') {
      clone[key] = maskPhone(val);
    } else if (EMAIL_KEYS.has(lower) && typeof val !== 'object') {
      clone[key] = maskEmail(val);
    } else if (val && typeof val === 'object') {
      clone[key] = sanitise(val, seen);
    } else if (typeof val === 'bigint') {
      clone[key] = val.toString();
    } else {
      clone[key] = val;
    }
  }
  return clone;
};

const safeStringify = (value) => {
  try {
    return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  } catch {
    return '"[unserializable]"';
  }
};

const IS_PRODUCTION = isProduction();
const LOG_LEVEL = process.env.PAYMENT_LOG_LEVEL || (IS_PRODUCTION ? 'info' : 'debug');
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const minLevel = LEVELS[LOG_LEVEL] ?? LEVELS.info;
const isSandbox = (process.env.X_TARGET_ENVIRONMENT || (IS_PRODUCTION ? 'production' : 'sandbox')) === 'sandbox';

const emit = (level, component, msg, data, correlationId) => {
  if (LEVELS[level] < minLevel) return;

  const entry = {
    ts: new Date().toISOString(),
    level,
    component: `payment:${component}`,
    env: isSandbox ? 'sandbox' : 'production',
    msg,
    ...(correlationId ? { correlationId } : {}),
    ...(data !== undefined ? { data: sanitise(data) } : {}),
  };

  if (IS_PRODUCTION) {
    const output = level === 'error' ? process.stderr : process.stdout;
    output.write(safeStringify(entry) + '\n');
  } else {
    const target = level === 'error' ? console.error : console.log;
    const cid = correlationId ? ` cid=${correlationId}` : '';
    const dataStr = data !== undefined ? ` ${safeStringify(entry.data)}` : '';
    target(`[${level.toUpperCase()}] [${entry.component}]${cid} ${msg}${dataStr}`);
  }
};

export const createPaymentLogger = (component) => ({
  info: (msg, data, correlationId) => emit('info', component, msg, data, correlationId),
  warn: (msg, data, correlationId) => emit('warn', component, msg, data, correlationId),
  error: (msg, data, correlationId) => emit('error', component, msg, data, correlationId),
  debug: (msg, data, correlationId) => emit('debug', component, msg, data, correlationId),
});

export { maskPhone, maskEmail, maskSecret };
