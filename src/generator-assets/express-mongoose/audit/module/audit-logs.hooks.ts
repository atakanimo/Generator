// Business rules of the generated `audit-logs` admin service. Contract: `@core/services/service-hooks`.
// Created once by the Generator and never overwritten (no generator header): edit freely.
import { Types } from 'mongoose';
import type { AuditLogsServiceHooks } from './audit-logs.types';
import { Users } from '@modules/users/users.model';

type Row = { actorUserId?: unknown; actorEmail?: unknown };

async function withEmails(rows: Row[]): Promise<Row[]> {
  const ids = [...new Set(rows.map(row => row.actorUserId).filter((id): id is string => typeof id === 'string' && Types.ObjectId.isValid(id)))];
  const found = ids.length === 0 ? [] : await Users.find({ _id: { $in: ids } }).select({ email: 1 }).lean().exec();
  const emailById = new Map(found.map(user => [String(user._id), typeof user.email === 'string' ? user.email : null]));
  return rows.map(row => {
    const id = row.actorUserId;
    const actorEmail = typeof id === 'string' && Types.ObjectId.isValid(id) ? (emailById.get(id) ?? null) : null;
    return { ...row, actorEmail };
  });
}

/** Admin API service (`audit-logs.service.admin.ts`). */
export const auditLogsAdminHooks: AuditLogsServiceHooks = {
  mapRows: rows => withEmails(rows as Row[]) as Promise<typeof rows>
};
