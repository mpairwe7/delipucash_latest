import express from 'express';
import { isProduction } from '../lib/env.ts';
import { buildOpenApiDocument } from '../lib/openapi.ts';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';

const router = express.Router();
const cachedDocument = buildOpenApiDocument();

const sendSpec: express.RequestHandler = (_req, res) => {
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.json(cachedDocument);
};

router.get('/', (req, res, next) => {
  if (!isProduction() || process.env.ENABLE_OPENAPI_SPEC === 'true') {
    sendSpec(req, res, next);
    return;
  }
  verifyToken(req, res, (authErr?: unknown) => {
    if (authErr) {
      next(authErr);
      return;
    }
    requireAdmin(req, res, (roleErr?: unknown) => {
      if (roleErr) {
        next(roleErr);
        return;
      }
      sendSpec(req, res, next);
    });
  });
});

export default router;
