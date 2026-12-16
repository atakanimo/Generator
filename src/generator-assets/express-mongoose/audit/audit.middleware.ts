import type { NextFunction, Request, Response } from 'express';
import { sanitizePath } from '@core/logging/sanitize';
import { getRequestContext, type RequestContextState } from '@utils/requestContext';
import { decideAuditWrite } from './audit-auth-actions';
import { runWithAuditState, type AuditState } from './audit-context';
import { insertAuditLog, type AuditInsert } from './audit-writer';

/** Ucun bildirdiği aktör (oturum açma / kapama), yoksa isteğin doğrulanmış kullanıcısı. */
function actorOf(ctx: RequestContextState | undefined, state: AuditState): Pick<AuditInsert, 'actorUserId' | 'actorRole'> {
  if (state.actorUserId) return { actorUserId: state.actorUserId, actorRole: state.actorRole ?? 'user' };
  if (ctx?.userId) {
    const admin = ctx.roles?.includes('admin') === true || ctx.isAdmin === true;
    return { actorUserId: ctx.userId, actorRole: admin ? 'admin' : 'user' };
  }
  return { actorRole: 'anonymous' };
}

/** Eşleşen route'un şablonu; `baseUrl` router'ın bağlandığı yoldur. Yol metin değilse (regex) bilinmez. */
function routeOf(req: Request): string | undefined {
  const path: unknown = req.route?.path;
  return typeof path === 'string' ? `${req.baseUrl}${path}` : undefined;
}

/**
 * İşlem kaydı (docs/backend/logging.md "Ne zaman yazılır"): yanıt gönderildikten sonra, `finish` içinde. Bağlam referansı
 * istek başında alınır. İstemci bağlantıyı keserse `finish` gelmez, kayıt yazılmaz.
 */
export function auditMiddleware(req: Request, res: Response, next: NextFunction): void {
  const ctx = getRequestContext();
  const state: AuditState = { skipped: false };
  const path = req.originalUrl.split('?', 1)[0] ?? '';
  res.on('finish', () => {
    const actor = actorOf(ctx, state);
    const decision = decideAuditWrite({
      method: req.method,
      path,
      route: routeOf(req),
      statusCode: res.statusCode,
      skipped: state.skipped,
      reportedAction: state.action,
      crudAction: state.crud?.action,
      userId: actor.actorUserId
    });
    if (!decision.write) return;
    const crud = !state.action && decision.action === state.crud?.action ? state.crud : undefined;
    void insertAuditLog({
      ...actor,
      action: decision.action,
      resource: state.resource ?? crud?.resource,
      method: req.method,
      path: sanitizePath(path, req.params),
      statusCode: res.statusCode,
      requestId: ctx?.requestId,
      ip: ctx?.ip ?? req.ip,
      fields: state.fields ?? crud?.fields,
      details: state.details
    });
  });
  runWithAuditState(state, () => next());
}
