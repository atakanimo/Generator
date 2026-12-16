import express, { type RequestHandler, type Router } from 'express';
import { z } from 'zod';
import { authMiddleware, adminAuthMiddleware, validate } from '@middlewares';
import { AtaResponse, InternalServerErrorResponse, SuccessResponse } from '@core/response/response.helper';
import { skipAudit } from '@core/audit/audit-context';
import {
  ADMIN_LOG_CATEGORIES,
  ADMIN_LOG_LEVELS,
  isLogDate,
  listLogDates,
  queryLogs,
  type AdminLogCategory
} from '@core/admin-ops/admin-logs';
import { computeTraffic } from '@core/admin-ops/admin-traffic';
import { computeUserMetrics } from '@core/admin-ops/admin-users';

/**
 * Admin log ve metrik uçları (docs/backend/logging.md §7). `app.use('/api/admin', adminOpsRoutes)`.
 * Yalnız admin, yalnız okuma: işlem kaydına yazılmaz. `/logs` altı bütünüyle admin'in. Projeye özgü metrikler
 * `/api/admin/metrics/...` altına ayrı router'la eklenir; o yüzden metrik uçlarında koruma uç başınadır ve eşleşmeyen
 * yol dokunulmadan geçer.
 */
const router: Router = express.Router();

/** Boşsa `app`; `app` / `jobs` dışı 400. */
const category = z.preprocess(value => (value === undefined || value === '' ? 'app' : value), z.enum(ADMIN_LOG_CATEGORIES));
/** Sayı değilse varsayılan (undefined); sınır dışı değeri `queryLogs` sınıra çeker (limit en çok 500). */
const optionalInt = z.preprocess(value => {
  const n = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isSafeInteger(n) ? n : undefined;
}, z.number().int().optional());
const optionalText = z
  .string()
  .trim()
  .optional()
  .transform(value => value || undefined);

export const AdminLogDatesQuerySchema = z.object({ category });

export const AdminLogsQuerySchema = z.object({
  category,
  date: z.string().refine(isLogDate, 'date must be YYYY-MM-DD'),
  page: optionalInt,
  limit: optionalInt,
  level: z.enum(ADMIN_LOG_LEVELS).optional(),
  event: optionalText,
  q: optionalText
});

const guard: RequestHandler[] = [authMiddleware, adminAuthMiddleware];

/** Uç gövdesi: `skipAudit`, başarıda standart zarf, hata 500 zarfı. */
const read =
  (handler: (req: express.Request) => unknown): RequestHandler =>
  async (req, res) => {
    skipAudit();
    try {
      AtaResponse(res, SuccessResponse(await handler(req)));
    } catch (error) {
      AtaResponse(res, InternalServerErrorResponse(error));
    }
  };

router.use('/logs', ...guard);

router.get(
  '/logs/dates',
  validate({ query: AdminLogDatesQuerySchema }),
  read(req => listLogDates((req.query as { category: AdminLogCategory }).category))
);

router.get(
  '/logs',
  validate({ query: AdminLogsQuerySchema }),
  read(req => queryLogs(req.query as unknown as z.infer<typeof AdminLogsQuerySchema>))
);

router.get('/metrics/traffic', ...guard, read(req => computeTraffic(req.query.range)));

router.get('/metrics/users', ...guard, read(() => computeUserMetrics()));

export default router;
