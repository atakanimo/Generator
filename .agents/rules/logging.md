---
trigger: glob
description: "Common logging (JSONL request log and audit record) for the three BE stacks"
globs: "src/shared/commonLogging.ts, src/generator-assets/express-mongoose/logging/**, src/generator-assets/express-mongoose/audit/**, src/generator-assets/python-fastapi/logging/**, src/generator-assets/dotnet-efcore/logging/**, scripts/verify/logging-scenarios.mjs, scripts/verify/logging-off-parity.mjs"
paths:
  - "src/shared/commonLogging.ts"
  - "src/generator-assets/express-mongoose/logging/**"
  - "src/generator-assets/express-mongoose/audit/**"
  - "src/generator-assets/python-fastapi/logging/**"
  - "src/generator-assets/dotnet-efcore/logging/**"
  - "scripts/verify/logging-scenarios.mjs"
  - "scripts/verify/logging-off-parity.mjs"
---

# Logging

Doc: `docs/backend/logging.md`. One contract for Express, Python and .NET. Present only when `workspace.logging = { audit: true }`.

- **Same record on every stack.** JSONL line, `audit_logs` fields, masking, auth action names and the write order in the doc. A change in one stack's logging asset goes into the other two and `scripts/verify/logging-scenarios.mjs` in the same change.
- **CRUD is recorded in the shared base** (`BaseCrudService`, `CrudService`, `CrudServiceBase`), never in a route template. **A hand-written (custom) endpoint that should be audited always names its action itself** (`setAudit` / `set_audit` / `Audit` / `AuditScope.Set`); one that should not be audited calls `skipAudit` / `skip_audit` / `AuditScope.Skip`. The route-template name (`routeAction`) is only a fallback for a forgotten endpoint: a CRUD call inside the endpoint would otherwise give the record the CRUD's name. Every generated project's `cursor-rules/backend.md` carries the same rule.
- **The base does not import the logging layer:** core files go to hosts without logging. It reports to `crud-audit.ts` / `core/crud/audit.py` / `CrudAudit.cs`; the logging layer listens there. The generator only emits the module's audit name (`auditName`).
- **Reads and failures stay out of the audit table.** `POST …/get-all` and `POST …/export` are reads. 4xx / 5xx are JSONL only. Audit rows are 2xx writes. Bodies, `Authorization` and `Cookie` are not written.
- **A log failure does not fail or delay the response.**
- **Gates:** `logging-off-parity`, `test-core-assets`, `express-bootstrap`, `python-bootstrap`, `dotnet-e2e` (the last three run `logging-scenarios`).
- `AuditLogs` is admin-only (`api.normal: false`): never add a normal (mobile) route, service or hook for it.
