import mongoose from 'mongoose';
import { getAppLogger } from '@core/logging/logger';
import { sanitizeForLog } from '@core/logging/sanitize';

const LIMITS = {
  action: 100,
  actorUserId: 64,
  resource: 200,
  method: 10,
  path: 500,
  requestId: 128,
  ip: 64
} as const;

const DETAILS_LIMIT = 8 * 1024;

function clip(value: string | undefined, max: number): string | undefined {
  if (value === undefined) return undefined;
  return value.length > max ? value.slice(0, max) : value;
}

export type AuditInsert = {
  action: string;
  actorUserId?: string;
  actorRole: 'user' | 'admin' | 'anonymous';
  resource?: string;
  method: string;
  path: string;
  statusCode: number;
  requestId?: string;
  ip?: string;
  fields?: string[];
  details?: Record<string, unknown>;
};

function detailsOf(row: AuditInsert): Record<string, unknown> | undefined {
  const details: Record<string, unknown> = { ...(row.details ? (sanitizeForLog(row.details) as Record<string, unknown>) : {}) };
  if (row.fields?.length) details.fields = row.fields;
  if (Object.keys(details).length === 0) return undefined;
  return JSON.stringify(details).length > DETAILS_LIMIT ? { truncated: true } : details;
}

/** Üretilen modele bağlı değildir; koleksiyona doğrudan yazar. Hata isteği etkilemez, yalnız loglanır. */
export async function insertAuditLog(row: AuditInsert): Promise<void> {
  try {
    const now = new Date();
    await mongoose.connection.collection('audit_logs').insertOne({
      action: clip(row.action, LIMITS.action),
      actorUserId: clip(row.actorUserId, LIMITS.actorUserId),
      actorRole: row.actorRole,
      resource: clip(row.resource, LIMITS.resource),
      method: clip(row.method, LIMITS.method),
      path: clip(row.path, LIMITS.path),
      statusCode: row.statusCode,
      requestId: clip(row.requestId, LIMITS.requestId),
      ip: clip(row.ip, LIMITS.ip),
      details: detailsOf(row),
      createdAt: now,
      updatedAt: now
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'unknown';
    getAppLogger().error({ event: 'audit.write-failed', requestId: row.requestId ?? null, reason }, 'işlem kaydı yazılamadı');
  }
}
