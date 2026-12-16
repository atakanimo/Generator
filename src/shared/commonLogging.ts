/**
 * Shared audit log (docs/backend/logging.md): manifest flag, `AuditLogs` model and action names. Hosts without
 * `workspace.logging` generate exactly what they did before.
 */
import { AUTH_ENDPOINTS, lockAuthUsersModel, type WorkspaceAuth } from './authModules.js';
import type { NormalizedField, NormalizedModel } from './normalizedModel.js';

export const AUDIT_LOGS_ENTITY = 'AuditLogs';

/** Manifest `workspace.logging`. Absent → the host has no audit log. */
export interface WorkspaceLogging {
  audit: true;
}

export interface AuditAuthAction {
  method: string;
  path: string;
  /** `auth.<fn>` from `AUTH_ENDPOINTS[].fn`. */
  action: string;
}

/**
 * Auth writes that become an audit row. `GET` and `refresh` are excluded. `POST /admin/set-password` is not an
 * `AUTH_ENDPOINTS` row; its name is still `auth.<fn>`.
 */
export const AUDIT_AUTH_ACTIONS: readonly AuditAuthAction[] = [
  ...AUTH_ENDPOINTS.filter((endpoint) => endpoint.method !== 'GET' && endpoint.fn !== 'refresh').map((endpoint) => ({
    method: endpoint.method,
    path: endpoint.path,
    action: `auth.${endpoint.fn}`
  })),
  { method: 'POST', path: '/admin/set-password', action: 'auth.adminSetPassword' }
];

/**
 * Name the shared CRUD base records a model under: `EventGuests` → `eventGuests` (`eventGuests.create`). Generated, never
 * derived from the runtime model: a Mongoose model name or a .NET class name may differ from the entity.
 */
export function auditName(entityName: string): string {
  return entityName.charAt(0).toLowerCase() + entityName.slice(1);
}

function textField(
  name: string,
  required: boolean,
  maxLength: number,
  filter: 'regex' | 'eq',
  ui: NonNullable<NormalizedField['ui']>
): NormalizedField {
  return { name, kind: 'string', isArray: false, required, constraints: { maxLength }, filter: { searchable: true, type: filter }, ui };
}

/** `AuditLogs` as NormalizedModel v2. `native.collection` is `audit_logs` (Mongoose would otherwise pluralize to `auditlogs`). */
export function buildAuditLogsModel(): NormalizedModel {
  const fields: NormalizedField[] = [
    // The stacks' own timestamp (no extra column): listed here for the admin column and its date filter.
    {
      name: 'createdAt',
      kind: 'date',
      isArray: false,
      required: false,
      filter: { searchable: true, type: 'date-range' },
      access: { readonly: true, hiddenFromCreate: true, hiddenFromUpdate: true },
      ui: { label: 'Zaman', list: true }
    },
    textField('action', true, 100, 'regex', { label: 'İşlem', list: true }),
    textField('actorUserId', false, 64, 'eq', { label: 'Kullanıcı id', list: false }),
    {
      name: 'actorEmail',
      kind: 'string',
      isArray: false,
      required: false,
      access: { computed: true },
      ui: { label: 'Kullanıcı', list: true }
    },
    {
      name: 'actorRole',
      kind: 'enum',
      isArray: false,
      required: true,
      enum: { values: ['user', 'admin', 'anonymous'] },
      filter: { searchable: true, type: 'enum' },
      ui: { label: 'Rol', list: true }
    },
    textField('resource', false, 200, 'regex', { label: 'Kayıt', list: true }),
    textField('method', true, 10, 'eq', { label: 'Yöntem', list: false }),
    textField('path', true, 500, 'regex', { label: 'Yol', list: true }),
    {
      name: 'statusCode',
      kind: 'number',
      isArray: false,
      required: true,
      numberFormat: 'int',
      ui: { label: 'Durum', list: false }
    },
    textField('requestId', false, 128, 'eq', { label: 'İstek id', list: false }),
    textField('ip', false, 64, 'regex', { label: 'IP', list: true }),
    {
      name: 'details',
      kind: 'json',
      isArray: false,
      required: false,
      ui: { label: 'Ayrıntı', list: false }
    }
  ];
  return {
    schemaVersion: 2,
    entityName: AUDIT_LOGS_ENTITY,
    fields,
    timestamps: { createdAt: true, updatedAt: true },
    native: { modelName: AUDIT_LOGS_ENTITY, collection: 'audit_logs' },
    api: {
      normal: false,
      normalOperations: [],
      requiresAuth: true,
      admin: true,
      adminOperations: ['list', 'getOne']
    },
    ui: { label: 'İşlem kayıtları', titleField: 'action' }
  };
}

/**
 * Puts the audit contract back on `AuditLogs` (docs/backend/logging.md). Locked fields and `api` come from
 * `buildAuditLogsModel()`; fields the project added stay. Only when `workspace.logging` is set.
 */
export function lockAuditLogsModel(model: NormalizedModel): NormalizedModel {
  if (model.entityName !== AUDIT_LOGS_ENTITY) return model;
  const audit = buildAuditLogsModel();
  const locked = new Set(audit.fields.map((field) => field.name));
  const fields = [...audit.fields, ...model.fields.filter((field) => !locked.has(field.name))];
  return {
    ...model,
    fields,
    timestamps: audit.timestamps,
    native: audit.native,
    api: audit.api,
    ui: { ...audit.ui, ...model.ui }
  };
}

/** Auth `Users` lock and audit `AuditLogs` lock. Call this instead of either lock on its own. */
export function lockSystemModels<T extends NormalizedModel>(
  model: T,
  workspace: { auth?: WorkspaceAuth; logging?: WorkspaceLogging } | null | undefined
): T {
  const withUsers = workspace?.auth ? lockAuthUsersModel(model, workspace.auth.modules) : model;
  return (workspace?.logging?.audit ? lockAuditLogsModel(withUsers) : withUsers) as T;
}
