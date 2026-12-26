import type { CorsOptions } from 'cors';
import { isProduction } from '../lib/env.ts';
import { errorHandler } from '../utils/error.ts';

const PROD_ORIGINS = [
  'https://delipucash-latest.vercel.app',
  'https://sensational-semifreddo-166028.netlify.app',
];

const DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:8081',
  'http://127.0.0.1:8081',
];

function getAllowedOrigins(): Set<string> {
  const envOrigins = [process.env.NETLIFY_URL, process.env.FRONTEND_URL]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.replace(/\/+$/, ''));

  const list = isProduction()
    ? [...PROD_ORIGINS, ...envOrigins]
    : [...PROD_ORIGINS, ...DEV_ORIGINS, ...envOrigins];

  return new Set(list);
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (getAllowedOrigins().has(normalized)) {
      return callback(null, true);
    }
    return callback(
      errorHandler(403, 'The CORS policy for this site does not allow access from the specified Origin.'),
      false,
    );
  },
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Idempotency-Key',
    'X-Play-Integrity-Token',
    'X-Play-Integrity-Nonce',
    'X-Apple-Attest-Key-Id',
    'X-Apple-Attest-Assertion',
    'X-Apple-Attest-Client-Data',
    'X-Apple-Attest-Challenge',
    'X-Client-Platform',
    'X-Request-Id',
    'traceparent',
    'tracestate',
  ],
  exposedHeaders: ['X-Request-Id', 'X-Trace-Id'],
  credentials: true,
  optionsSuccessStatus: 204,
};

export default corsOptions;
