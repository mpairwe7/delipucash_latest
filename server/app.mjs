import express from 'express';
import * as Sentry from '@sentry/node';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { ZodError } from 'zod';

import corsOptions from './config/corsOptions.ts';
import { isProduction } from './lib/env.ts';
import { logger, requestLoggerMiddleware } from './lib/logger.ts';
import { telemetryMiddleware } from './lib/telemetry.ts';
import { globalApiLimiter } from './lib/rateLimit.ts';
import { REALTIME_ENABLED } from './lib/realtimeFlag.mjs';

import healthRoutes from './routes/healthRoutes.mjs';
import authRouter from './routes/auth.route.mjs';
import paymentRoutes from './routes/paymentRoutes.mjs';
import rewardRoutes from './routes/rewardRoutes.mjs';
import questionAttemptRoutes from './routes/questionAttemptRoutes.mjs';
import questionRoutes from './routes/questionRoutes.mjs';
import surveyRoutes from './routes/surveyRoutes.mjs';
import videoRoutes from './routes/videoRoutes.mjs';
import AdRoutes from './routes/AdRoutes.mjs';
import exploreRoutes from './routes/exploreRoutes.mjs';
import rewardQuestionRoutes from './routes/rewardQuestionRoutes.mjs';
import notificationRoutes from './routes/notificationRoutes.mjs';
import userRoutes from './routes/userRoutes.mjs';
import responseRoutes from './routes/responseRoutes.mjs';
import quizRoutes from './routes/quizRoutes.mjs';
import surveySubscriptionRoutes from './routes/surveySubscriptionRoutes.mjs';
import surveyPaymentRoutes from './routes/surveyPaymentRoutes.mjs';
import billingRoutes from './routes/billingRoutes.mjs';
import r2UploadRoutes from './routes/r2UploadRoutes.mjs';
import sseRoutes from './routes/sseRoutes.mjs';
import realtimeRoutes from './routes/realtimeRoutes.mjs';
import surveyFileRoutes from './routes/surveyFileRoutes.mjs';
import surveyWebhookRoutes from './routes/surveyWebhookRoutes.mjs';
import surveyTemplateRoutes from './routes/surveyTemplateRoutes.mjs';
import surveyCollabRoutes from './routes/surveyCollabRoutes.mjs';
import surveyImportRoutes from './routes/surveyImportRoutes.mjs';
import surveyAiRoutes from './routes/surveyAiRoutes.mjs';
import configRoutes from './routes/configRoutes.mjs';
import followRoutes from './routes/followRoutes.mjs';
import transactionRoutes from './routes/transactionRoutes.mjs';
import ledgerRoutes from './routes/ledgerRoutes.ts';
import internalJobRoutes from './routes/internalJobRoutes.ts';
import deviceAttestationRoutes from './routes/deviceAttestationRoutes.ts';
import supportRoutes from './routes/supportRoutes.ts';
import openapiRoutes from './routes/openapiRoutes.ts';
import {
  resetPasswordRedirect,
  verifyLoginRedirect,
  appleAppSiteAssociation,
  androidAssetLinks,
  inviteRedirect,
} from './controllers/deepLinkController.mjs';
import { videoOgRedirect } from './controllers/ogController.mjs';
import { accountDeletionPage } from './controllers/accountDeletionPageController.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function mapKnownError(err) {
  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: err.issues[0]?.message || 'Invalid request payload',
    };
  }
  if (err instanceof multer.MulterError) {
    const statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return {
      statusCode,
      code: err.code || 'UPLOAD_ERROR',
      message: err.message || 'File upload failed',
    };
  }
  if (err?.type === 'entity.parse.failed') {
    return {
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'Malformed JSON payload',
    };
  }
  if (err?.code === 'P2002') {
    return {
      statusCode: 409,
      code: 'CONFLICT',
      message: 'A record with these values already exists',
    };
  }
  if (err?.code === 'P2025') {
    return {
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Requested record was not found',
    };
  }
  if (err?.code === 'P2023' || err?.code === 'P2003') {
    return {
      statusCode: 400,
      code: 'INVALID_REFERENCE',
      message: 'Invalid identifier or reference',
    };
  }
  return null;
}

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(requestLoggerMiddleware);
  app.use(telemetryMiddleware);
  app.use(cors(corsOptions));

  const defaultJsonParser = express.json({
    limit: '100kb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  });
  app.use('/api/reward-questions/bulk', (req, _res, next) => {
    req._skipDefaultJson = true;
    next();
  });
  app.use((req, res, next) => {
    if (req._skipDefaultJson) return next();
    return defaultJsonParser(req, res, next);
  });
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));
  app.use(cookieParser());

  app.use(
    '/public',
    express.static(path.join(__dirname, 'public'), {
      maxAge: '7d',
      immutable: true,
    }),
  );

  app.get('/reset-password', resetPasswordRedirect);
  app.get('/verify-login', verifyLoginRedirect);
  app.get('/video/:id', videoOgRedirect);
  app.get('/invite/:code', inviteRedirect);
  app.get('/.well-known/apple-app-site-association', appleAppSiteAssociation);
  app.get('/.well-known/assetlinks.json', androidAssetLinks);
  app.get('/delete-account', accountDeletionPage);

  app.use('/api', globalApiLimiter);
  app.use('/api/health', healthRoutes);

  app.use('/api/rewards', rewardRoutes);
  app.use('/api/attempts', questionAttemptRoutes);
  app.use('/api/questions', questionRoutes);

  app.use('/api/surveys', surveyFileRoutes);
  app.use('/api/surveys', surveyWebhookRoutes);
  app.use('/api/surveys', surveyTemplateRoutes);
  app.use('/api/surveys', surveyCollabRoutes);
  app.use('/api/surveys', surveyImportRoutes);
  app.use('/api/surveys', surveyAiRoutes);
  app.use('/api/surveys', surveyRoutes);

  app.use('/api/payments', paymentRoutes);
  app.use('/api/videos', videoRoutes);
  app.use('/api/auth', authRouter);
  app.use('/api/ads', AdRoutes);
  app.use('/api/explore', exploreRoutes);
  app.use('/api/reward-questions', rewardQuestionRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/responses', responseRoutes);
  app.use('/api/quiz', quizRoutes);
  app.use('/api/survey-subscriptions', surveySubscriptionRoutes);
  app.use('/api/survey-payments', surveyPaymentRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/r2', r2UploadRoutes);

  if (REALTIME_ENABLED) {
    app.use('/api/sse', sseRoutes);
    app.use('/api/realtime', realtimeRoutes);
  }

  app.use('/api/config', configRoutes);
  app.use('/api/follows', followRoutes);
  app.use('/api/transactions', transactionRoutes);
  app.use('/api/ledger', ledgerRoutes);
  app.use('/api/internal/jobs', internalJobRoutes);
  app.use('/api/attestation', deviceAttestationRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/openapi.json', openapiRoutes);

  // Express 5 404 handler (avoids path-to-regexp v8 '/api/*' PathError)
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      message: 'API endpoint not found',
    });
  });

  Sentry.setupExpressErrorHandler(app);

  app.use((err, req, res, _next) => {
    const mapped = mapKnownError(err);
    const statusCode = mapped?.statusCode || err?.statusCode || 500;
    const isServerError = statusCode >= 500;
    const code = mapped?.code || err?.code;

    logger[isServerError ? 'error' : 'warn'](
      {
        requestId: req?.id,
        statusCode,
        code,
        err: { name: err?.name, message: err?.message, code: err?.code },
      },
      'request_error',
    );

    const message = mapped?.message
      || (isServerError && isProduction() ? 'Internal Server Error' : err?.message || 'Internal Server Error');

    return res.status(statusCode).json({
      success: false,
      statusCode,
      ...(code && { code }),
      message,
      ...(!isProduction() && isServerError && err?.stack ? { stack: err.stack } : {}),
    });
  });

  return app;
}

const app = createApp();

export default app;
