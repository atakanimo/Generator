import { AsyncLocalStorage } from 'async_hooks';
import { onCrudWrite, type CrudWrite } from '@core/services/crud-audit';

export type AuditActorRole = 'user' | 'admin';

export type AuditState = {
  skipped: boolean;
  action?: string;
  resource?: string;
  fields?: string[];
  details?: Record<string, unknown>;
  /** Ortak CRUD tabanının bildirdiği işlem; ucun açık bildirimi ve auth tablosu ondan üstündür. */
  crud?: CrudWrite;
  actorUserId?: string;
  actorRole?: AuditActorRole;
};

const storage = new AsyncLocalStorage<AuditState>();

/** `auditMiddleware` istek başında kurar ve aynı nesneyi `finish`'te okur (orada ALS garanti değildir). */
export function runWithAuditState<T>(state: AuditState, fn: () => T): T {
  return storage.run(state, fn);
}

function current(): AuditState | undefined {
  return storage.getStore();
}

// Aynı istekte art arda CRUD: ilk başarılı olan kalır.
onCrudWrite(write => {
  const state = current();
  if (state) state.crud ??= write;
});

/** Dolu alan öncekinin yerine geçer. `details` birleşir. İstek dışında etkisizdir. */
export function setAudit(patch: { action?: string; resource?: string; fields?: string[]; details?: Record<string, unknown> }): void {
  const state = current();
  if (!state) return;
  if (patch.action) state.action = patch.action;
  if (patch.resource !== undefined && patch.resource !== '') state.resource = patch.resource;
  if (patch.fields) state.fields = patch.fields;
  if (patch.details) state.details = { ...(state.details ?? {}), ...patch.details };
}

export function setAuditActor(userId: string, role: string): void {
  const state = current();
  if (!state || !userId) return;
  state.actorUserId = userId;
  state.actorRole = role === 'admin' ? 'admin' : 'user';
}

export function skipAudit(): void {
  const state = current();
  if (state) state.skipped = true;
}

/** `id`, yoksa `_id`, metin. İkisi de yoksa `undefined`. */
export function auditResourceId(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const row = data as { id?: unknown; _id?: unknown };
  const id = row.id ?? row._id;
  if (id === undefined || id === null || id === '') return undefined;
  return String(id);
}
