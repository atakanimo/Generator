import mongoose from 'mongoose';
import { readRetentionDays } from '@core/logging/retention';

const COLLECTION = 'audit_logs';
const TTL_NAME = 'ttl_created_at';
const NAMESPACE_NOT_FOUND = 26;
const INDEX_NOT_FOUND = 27;
const INDEX_CONFLICTS = [85, 86];

const codeOf = (error: unknown): number | undefined => (error as { code?: number }).code;

/** `AUDIT_RETENTION_DAYS` değişince var olan TTL index'in süresi `collMod` ile güncellenir. `0` TTL'i kaldırır. */
async function ensureTtl(days: number): Promise<void> {
  const collection = mongoose.connection.collection(COLLECTION);
  if (days === 0) {
    await collection.dropIndex(TTL_NAME).catch((error: unknown) => {
      if (![NAMESPACE_NOT_FOUND, INDEX_NOT_FOUND].includes(codeOf(error) ?? 0)) throw error;
    });
    return;
  }
  const expireAfterSeconds = days * 24 * 60 * 60;
  try {
    await collection.createIndex({ createdAt: 1 }, { name: TTL_NAME, expireAfterSeconds });
  } catch (error) {
    if (!INDEX_CONFLICTS.includes(codeOf(error) ?? 0)) throw error;
    await mongoose.connection.db?.command({ collMod: COLLECTION, index: { name: TTL_NAME, expireAfterSeconds } });
  }
}

/** Saklama süresi, aktör ve eylem index'leri; her açılışta çağrılabilir. */
export async function ensureAuditIndexes(): Promise<void> {
  await ensureTtl(readRetentionDays('AUDIT_RETENTION_DAYS', 365));
  const collection = mongoose.connection.collection(COLLECTION);
  await collection.createIndex({ actorUserId: 1, createdAt: -1 });
  await collection.createIndex({ action: 1, createdAt: -1 });
}
