import express from 'express';

import '@config/i18n';

import {
  corsMiddleware,
  errorHandler,
  i18nMiddleware,
  notFoundHandler,
  requestContextMiddleware,
  requestIdMiddleware
} from '@middlewares';
import { auditMiddleware } from '@core/audit/audit.middleware';
import { requestLogMiddleware } from '@core/audit/request-log.middleware';
import adminOpsRoutes from '@core/admin-ops/admin-ops.routes';
import { createRateLimitMiddleware, trustedProxies } from '@core/rate-limit/rate-limit';
import authRoutes from '@modules/auth/auth.routes';
import healthRoutes from '@modules/health/health.routes';

/**
 * HTTP uygulaması (sunucu `src/index.ts`'te açılır; testler de bunu kullanır).
 * Generator üretilen router'ları buraya bağlar: import + son `app.use('/…', …)` satırının altına `app.use(...)`
 * (admin: `/api/<modül>/admin`). Router bağlamaları 404 / hata handler'larından önce kalmalı.
 */
export function createApp() {
  const app = express();
  app.set('trust proxy', trustedProxies());

  app.use(corsMiddleware);
  app.use(requestIdMiddleware);
  app.use(requestContextMiddleware);
  app.use(requestLogMiddleware); // 429 ve gövde hatası da loglansın diye rate limit ve express.json'dan önce
  app.use(auditMiddleware);
  app.use(i18nMiddleware);
  app.use(createRateLimitMiddleware());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminOpsRoutes); // log ve metrik uçları (logging.md §7)

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
