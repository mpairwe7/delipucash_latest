import { SpanStatusCode, trace } from '@opentelemetry/api';
import type { AttributeValue, Span } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { PrismaInstrumentation } from '@prisma/instrumentation';
import type { RequestHandler } from 'express';
import { isTest } from './env.ts';

export const ZERO_TRACE_ID = '00000000000000000000000000000000';

let sdk: NodeSDK | null = null;
let initialized = false;

function parseOtlpHeaders(raw: string | undefined): Record<string, string> | undefined {
  if (!raw || !raw.trim()) return undefined;
  const headers: Record<string, string> = {};
  for (const pair of raw.split(',')) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (key && val) headers[key] = val;
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

export function initTelemetry(): { enabled: boolean } {
  if (initialized) return { enabled: sdk !== null };

  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (isTest() || !endpoint) {
    initialized = true;
    return { enabled: false };
  }

  const normalizedUrl = endpoint.endsWith('/v1/traces')
    ? endpoint
    : `${endpoint.replace(/\/+$/, '')}/v1/traces`;

  const exporter = new OTLPTraceExporter({
    url: normalizedUrl,
    headers: parseOtlpHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS),
  });

  const nextSdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME || 'delipucash-server',
      [ATTR_SERVICE_VERSION]: '1.0.0',
      'deployment.environment.name': process.env.NODE_ENV || 'development',
    }),
    traceExporter: exporter,
    instrumentations: [
      new HttpInstrumentation(),
      new ExpressInstrumentation(),
      new PrismaInstrumentation(),
    ],
  });

  nextSdk.start();
  sdk = nextSdk;
  initialized = true;
  return { enabled: true };
}

export async function forceFlushTelemetry(): Promise<void> {
  if (!sdk) return;
  const candidate = sdk as NodeSDK & { forceFlush?: () => Promise<void> };
  if (typeof candidate.forceFlush === 'function') {
    await candidate.forceFlush();
  }
}

export async function shutdownTelemetry(): Promise<void> {
  if (!sdk) return;
  const active = sdk;
  sdk = null;
  initialized = false;
  await active.shutdown();
}

export interface ActiveTraceContext {
  traceId: string;
  spanId: string;
  traceparent: string;
}

export function getActiveTraceContext(): ActiveTraceContext | null {
  const sc = trace.getActiveSpan()?.spanContext();
  if (!sc || sc.traceId === ZERO_TRACE_ID) return null;
  return {
    traceId: sc.traceId,
    spanId: sc.spanId,
    traceparent: `00-${sc.traceId}-${sc.spanId}-${sc.traceFlags.toString(16).padStart(2, '0')}`,
  };
}

export async function withSpan<T>(
  name: string,
  attributes: Record<string, AttributeValue>,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer('delipucash-server');
  return tracer.startActiveSpan(name, async (span): Promise<T> => {
    for (const [k, v] of Object.entries(attributes)) {
      span.setAttribute(k, v);
    }
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      if (err instanceof Error) {
        span.recordException(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      } else {
        span.setStatus({ code: SpanStatusCode.ERROR, message: String(err) });
      }
      throw err;
    } finally {
      span.end();
    }
  });
}

export const telemetryMiddleware: RequestHandler = (req, res, next) => {
  const activeSpan = trace.getActiveSpan();
  const ctx = getActiveTraceContext();
  if (ctx) {
    res.setHeader('X-Trace-Id', ctx.traceId);
  }
  if (activeSpan && req.id) {
    activeSpan.setAttribute('app.request_id', req.id);
  }
  next();
};
