import 'dotenv/config';
import { initTelemetry, shutdownTelemetry } from './lib/telemetry.ts';
initTelemetry();
import './lib/sentry.mjs';

import app from './app.mjs';
import { validateEnv } from './lib/env.ts';
import { logger } from './lib/logger.ts';
import { disconnectPrisma } from './lib/prisma.mjs';
import { initListener, shutdownListener } from './lib/pgNotify.mjs';
import { REALTIME_ENABLED } from './lib/realtimeFlag.mjs';

const { env, warnings } = validateEnv();
for (const warning of warnings) {
  logger.warn({ warning }, 'env_warning');
}

if (REALTIME_ENABLED) {
  initListener().catch((err) => {
    logger.warn({ err: err.message }, 'pg_notify_init_failed');
  });
}

let server = null;
let shuttingDown = false;

const gracefulShutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'server_shutdown_start');

  const forceExitTimer = setTimeout(() => {
    logger.error({ signal }, 'server_shutdown_forced_exit');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref?.();

  try {
    if (server) {
      server.closeIdleConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    await shutdownListener();
    await disconnectPrisma();
    await shutdownTelemetry();
    clearTimeout(forceExitTimer);
    logger.info({ signal }, 'server_shutdown_complete');
    process.exit(0);
  } catch (err) {
    clearTimeout(forceExitTimer);
    logger.error({ signal, err: err.message }, 'server_shutdown_error');
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

if (process.env.VERCEL !== '1') {
  server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, realtime: REALTIME_ENABLED },
      'server_started',
    );
  });
}

export default app;
