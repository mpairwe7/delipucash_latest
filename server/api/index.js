import 'dotenv/config';
import { initTelemetry } from '../lib/telemetry.ts';

initTelemetry();
await import('../lib/sentry.mjs');
const { default: app } = await import('../app.mjs');

export default app;
