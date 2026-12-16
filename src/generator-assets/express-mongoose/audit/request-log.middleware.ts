import type { NextFunction, Request, Response } from 'express';
import { getAppLogger } from '@core/logging/logger';
import { formatHttpResponseMessage, isSuccessfulHealth } from '@core/logging/http-log-message';
import { sanitizeUrl } from '@core/logging/sanitize';
import { getRequestContext } from '@utils/requestContext';

/**
 * `AtaResponse`'tan geçmeyen yanıtların (CSV, düz metin …) `http.response` satırı; istek başına tek satır kalır.
 * `OPTIONS` ve başarılı sağlık ucu yazılmaz. Gövde yazılmaz.
 */
export function requestLogMiddleware(req: Request, res: Response, next: NextFunction): void {
  const ctx = getRequestContext();
  const started = ctx?.startedAtMs ?? Date.now();
  res.on('finish', () => {
    if (res.locals.httpResponseLogged || req.method === 'OPTIONS') return;
    const url = sanitizeUrl(ctx?.url ?? req.originalUrl, req.params);
    if (isSuccessfulHealth(url, res.statusCode)) return;
    getAppLogger().info({
      event: 'http.response',
      message: formatHttpResponseMessage(req.method, url),
      method: req.method,
      url,
      requestId: ctx?.requestId,
      userId: ctx?.userId,
      statusCode: res.statusCode,
      durationMs: Date.now() - started,
      ip: ctx?.ip ?? req.ip
    });
  });
  next();
}
