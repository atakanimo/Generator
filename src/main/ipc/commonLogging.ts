/**
 * Add logging to an existing host (docs/backend/logging.md).
 * `planHostLogging` only reads. `applyHostLogging` writes. Entry files (`Program.cs`, `main.py`, `app.ts`) stay the project's;
 * the result lists the lines to paste.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, relative } from 'path';
import type { BackendDatabase, BackendStack } from '../../shared/backendDatabase.js';
import type { BackendSelectedFiles } from '../../shared/ipcTypes.js';
import { AUDIT_LOGS_ENTITY, buildAuditLogsModel, lockAuditLogsModel } from '../../shared/commonLogging.js';
import { canonicalModel, type NormalizedModel } from '../../shared/normalizedModel.js';
import { normalizeAuthModules, type AuthModule } from '../../shared/authModules.js';
import { applyAssets, diffAssets, planHostAssets, type AssetDiff } from '../generators/assetSync.js';
import { loggingAssetFiles } from '../generators/loggingAssets.js';
import { renderExpressAuthFiles } from '../generators/express-mongoose/ExpressAuthBootstrap.js';
import { toExpressPackageName } from '../generators/express-mongoose/ExpressHostBootstrap.js';
import { syncPythonAuth } from '../generators/python-fastapi/PythonAuthFiles.js';
import { renderDotnetAuthFiles } from '../generators/dotnet-efcore/DotnetAuthBootstrap.js';
import { findDotnetHost } from '../parsers/dotnet/dotnetHost.js';
import { isGeneratorSharedFile, withOnceHeader, withSharedHeader, withoutGeneratorHeader } from '../utils/generatedFileOwnership.js';
import { readWorkspaceManifest, recordWorkspaceManifestUpsert, toProjectRelativePath, writeWorkspaceManifestUpdate } from '../utils/manifestSnapshot.js';
import { parseBaseUrlFromBackend } from '../utils/backendAppFile.js';
import { generateBackend } from './backendGenerator.js';
import { createModel } from './modelCreator.js';
import { detectProjectStack } from './projectScanner.js';
import { generateDotnetBackend, writeDotnetModel } from './dotnetBackend.js';
import { findPythonHost, generatePythonBackend, writePythonModel } from './pythonBackend.js';

export interface HostLoggingFile {
  path: string;
  action: 'created' | 'updated' | 'unchanged' | 'skipped-user-owned';
}

export interface HostLoggingResult {
  success: boolean;
  error?: string;
  stack?: BackendStack;
  files: HostLoggingFile[];
  manual: string[];
}

function sameBody(current: string, body: string): boolean {
  return withoutGeneratorHeader(current).replace(/\s+$/, '') === body.replace(/\s+$/, '');
}

function handWrittenAudit(root: string): string | null {
  const found: string[] = [];
  const consider = (rel: string) => {
    if (existsSync(join(root, rel))) found.push(rel);
  };
  consider('src/modules/audit-log');
  consider('src/modules/audit_log');
  const src = join(root, 'src');
  if (existsSync(src)) {
    for (const name of readdirSync(src)) consider(`src/${name}/modules/audit_log`);
  }
  return found[0] ?? null;
}

interface HostRef {
  root: string;
  stack: BackendStack;
  app: string;
  pkg: string;
  modules: AuthModule[];
  database?: BackendDatabase;
  idType?: 'uuid-v7' | 'objectid';
}

async function resolveHost(root: string): Promise<{ host?: HostRef; error?: string }> {
  const manifest = readWorkspaceManifest(root);
  if (!manifest) return { error: `${root}: .generator/manifest.json yok.` };
  const workspace = manifest.workspace;
  if (!workspace?.auth) return { error: 'workspace.auth yok. Aktör ve Users bu katmana dayanıyor. Loglama eklenmedi.' };
  const names = new Set((manifest.models ?? []).map((row) => row.model.entityName));
  if (names.has(AUDIT_LOGS_ENTITY) && workspace.logging?.audit !== true) {
    return { error: 'Manifestte AuditLogs var ama workspace.logging yok. Alanlar farklı; veri göçü ayrı iş. Loglama eklenmedi.' };
  }
  const handwritten = handWrittenAudit(root);
  if (handwritten && workspace.logging?.audit !== true) {
    return { error: `Elle yazılmış işlem kaydı var (${handwritten}). Loglama eklenmedi.` };
  }
  let stack = workspace.backendStack;
  if (stack !== 'nodejs-mongoose' && stack !== 'python-fastapi' && stack !== 'dotnet-ef') {
    const detected = await detectProjectStack(root);
    const found = detected.success ? detected.sourceType : undefined;
    if (found === 'nodejs-mongoose' || found === 'python-fastapi' || found === 'dotnet-ef') stack = found;
  }
  if (stack !== 'nodejs-mongoose' && stack !== 'python-fastapi' && stack !== 'dotnet-ef') {
    return { error: 'Loglama bu yığın için yok (Express, Python veya .NET).' };
  }
  const modules = normalizeAuthModules(workspace.auth.modules);
  if (stack === 'python-fastapi') {
    const host = findPythonHost(root);
    if (!host) return { error: 'Python host tanınmadı (pyproject.toml ve src/<paket>/).' };
    return { host: { root, stack, app: workspace.auth.appName || host.pkg, pkg: host.pkg, modules } };
  }
  if (stack === 'dotnet-ef') {
    const host = findDotnetHost(root);
    if (!host) return { error: '.NET host tanınmadı (çözüm dosyası ve src/<App>.Domain).' };
    const database = host.database ?? workspace.database;
    if (!database) return { error: 'Veritabanı seçili değil (workspace.database).' };
    return { host: { root, stack, app: host.app, pkg: host.app, modules, database, idType: host.idType ?? workspace.idType } };
  }
  let pkg = '';
  if (existsSync(join(root, 'package.json'))) {
    pkg = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name?: string }).name ?? '';
  }
  pkg = pkg || toExpressPackageName(workspace.auth.appName || 'app') || 'app';
  return { host: { root, stack, app: workspace.auth.appName || pkg, pkg, modules } };
}

function rel(root: string, target: string): string {
  return relative(root, target).replace(/\\/g, '/');
}

/** A file without the shared header is the project's, and so is every create-only (K) file. */
function classify(target: string, body: string, createOnly: boolean): HostLoggingFile['action'] {
  if (!existsSync(target)) return 'created';
  const current = readFileSync(target, 'utf8');
  if (createOnly || sameBody(current, body)) return 'unchanged';
  if (!isGeneratorSharedFile(current)) return 'skipped-user-owned';
  return 'updated';
}

function commit(target: string, body: string, createOnly: boolean, apply: boolean): HostLoggingFile['action'] {
  const action = classify(target, body, createOnly);
  if (!apply || (action !== 'created' && action !== 'updated')) return action;
  const content = createOnly ? withOnceHeader(target, body) : withSharedHeader(target, body);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  return action;
}

function loggingFiles(host: HostRef, apply: boolean): HostLoggingFile[] {
  const assets = loggingAssetFiles(host.stack, { root: host.root, pkg: host.pkg, app: host.app, database: host.database });
  return assets.map((file) => ({
    path: file.rel,
    action: commit(join(host.root, file.rel), file.content, file.createOnly, apply)
  }));
}

function authFiles(host: HostRef, apply: boolean): HostLoggingFile[] {
  if (host.stack === 'python-fastapi') {
    return syncPythonAuth(host.root, host.pkg, host.app, host.modules, apply, true).map((file) => ({
      path: rel(host.root, file.path),
      action: file.action === 'skipped-exists' ? 'unchanged' : file.action === 'removed' ? 'updated' : file.action
    }));
  }
  if (host.stack === 'dotnet-ef' && host.database) {
    return renderDotnetAuthFiles(host.root, host.app, { database: host.database, idType: host.idType ?? 'uuid-v7' }, host.modules, true).map((file) => ({
      path: rel(host.root, file.target),
      action: commit(file.target, file.content, file.owned, apply)
    }));
  }
  return expressAuthFiles(host, apply);
}

/**
 * Express auth files are the project's (written once, edited freely). Only the ones with an audit block matter here, and
 * one is replaced only while it is still the Generator's own text; an edited file is reported and stays as it is.
 */
function expressAuthFiles(host: HostRef, apply: boolean): HostLoggingFile[] {
  const render = (audit: boolean) => renderExpressAuthFiles(host.root, host.app, host.pkg, host.modules, audit);
  const before = new Map(render(false).map((file) => [file.target, file.content]));
  return render(true)
    .filter((file) => before.get(file.target) !== file.content && existsSync(file.target))
    .map((file) => {
      const path = rel(host.root, file.target);
      const current = readFileSync(file.target, 'utf8');
      if (sameBody(current, file.content)) return { path, action: 'unchanged' as const };
      if (!sameBody(current, before.get(file.target) ?? '')) return { path, action: 'skipped-user-owned' as const };
      if (apply) writeFileSync(file.target, withOnceHeader(file.target, file.content));
      return { path, action: 'updated' as const };
    });
}

const COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];

const readText = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');

const textHas = (path: string, needle: string): boolean => readText(path).includes(needle);

const composeFile = (root: string): string | undefined => COMPOSE_FILES.map((file) => join(root, file)).find((path) => existsSync(path));

/** Set in `.env` (`.env.example` in a checkout without one) or in the compose file's `environment`. */
function hasEnvKey(root: string, key: string): boolean {
  const env = join(root, '.env');
  const compose = composeFile(root);
  return (
    new RegExp(`^${key}=`, 'm').test(readText(existsSync(env) ? env : join(root, '.env.example'))) ||
    (compose !== undefined && new RegExp(`^\\s+(- )?${key}[:=]`, 'm').test(readText(compose)))
  );
}

/** Core files the logging layer and the generated audit name build on: the CRUD base, and Express's own log files. */
const CORE_FILES = /core\/(logging\/|response\/response\.helper|services\/(base-crud|crud-audit)|crud\/(service|audit)\.py)|Common\/Services\/Crud(ServiceBase|Audit)\.cs$/;

/** Those that are missing or older than the Generator's. */
function outdatedCore(root: string): AssetDiff[] {
  const plan = planHostAssets(root);
  return plan ? diffAssets(plan).filter((file) => (file.status === 'missing' || file.status === 'differs') && CORE_FILES.test(file.rel)) : [];
}

const isWritable = (file: AssetDiff): boolean => file.current === undefined || isGeneratorSharedFile(file.current);

/** Brings them up to date; a file without the Generator's header may hold the project's changes and is only reported. */
function coreFiles(host: HostRef, apply: boolean): HostLoggingFile[] {
  const outdated = outdatedCore(host.root);
  const writable = outdated.filter(isWritable);
  if (apply) applyAssets(outdated, writable.map((file) => file.rel));
  return outdated.map((file) => ({
    path: file.rel,
    action: !writable.includes(file) ? 'skipped-user-owned' : file.status === 'missing' ? 'created' : 'updated'
  }));
}

function manualSteps(host: HostRef): string[] {
  const steps: string[] = [];
  const root = host.root;
  if (host.stack === 'nodejs-mongoose') {
    const app = join(root, 'src/app.ts');
    if (!textHas(app, 'requestLogMiddleware') || !textHas(app, 'auditMiddleware')) {
      steps.push([
        'src/app.ts — requestContextMiddleware satırından sonra:',
        "import { auditMiddleware } from '@core/audit/audit.middleware';",
        "import { requestLogMiddleware } from '@core/audit/request-log.middleware';",
        'app.use(requestLogMiddleware);',
        'app.use(auditMiddleware);'
      ].join('\n'));
    }
    if (!textHas(app, 'adminOpsRoutes')) {
      steps.push([
        'src/app.ts — admin log ve metrik uçları (logging.md §7), 404 handler\'ından önce. Elle yazılmış /api/admin/logs ve /metrics/traffic uçları varsa kaldırın:',
        "import adminOpsRoutes from '@core/admin-ops/admin-ops.routes';",
        "app.use('/api/admin', adminOpsRoutes);"
      ].join('\n'));
    }
    const index = join(root, 'src/index.ts');
    if (!textHas(index, 'assertLoggingEnv') || !textHas(index, 'ensureAuditIndexes')) {
      steps.push([
        'src/index.ts — requireJwtSecret() öncesi ve connectDB() sonrası:',
        "import { assertLoggingEnv } from '@core/logging/retention';",
        "import { ensureAuditIndexes } from '@core/audit/audit-indexes';",
        'assertLoggingEnv();',
        'await ensureAuditIndexes();'
      ].join('\n'));
    }
    const auth = join(root, 'src/modules/auth/auth.service.ts');
    if (existsSync(auth) && !textHas(auth, 'setAuditActor')) {
      steps.push([
        'src/modules/auth/auth.service.ts projede değiştirilmiş, yazılmadı:',
        "import { setAudit, setAuditActor } from '@core/audit/audit-context';",
        'setAuditActor(String(user._id), user.role); // oturum açılınca; logout içinde iptal edilen token sahibiyle',
        'setAudit({ resource: userId }); // adminSetPassword içinde'
      ].join('\n'));
    }
  }
  if (host.stack === 'python-fastapi') {
    const main = join(root, 'src', host.pkg, 'api/main.py');
    if (!textHas(main, 'configure_logging') || !textHas(main, 'ensure_audit_indexes')) {
      steps.push([
        `src/${host.pkg}/api/main.py — create_app başı ve lifespan içinde seed sonrasında:`,
        `from ${host.pkg}.core.logging import RequestLogMiddleware, configure_logging`,
        `from ${host.pkg}.core.audit import AuditMiddleware, ensure_audit_indexes`,
        'configure_logging()',
        'app.add_middleware(AuditMiddleware)',
        'app.add_middleware(RequestLogMiddleware)',
        'await ensure_audit_indexes(get_db())'
      ].join('\n'));
    }
    if (!textHas(main, 'admin_logs')) {
      steps.push([
        `src/${host.pkg}/api/main.py — diğer router'ların yanına (docs/backend/logging.md §7):`,
        `from ${host.pkg}.api.admin_logs import router as admin_logs_router`,
        'app.include_router(admin_logs_router, prefix=settings.API_PREFIX)'
      ].join('\n'));
    }
    const deps = join(root, 'src', host.pkg, 'api/deps.py');
    if (!textHas(deps, 'auth_user_id')) {
      steps.push([
        `src/${host.pkg}/api/deps.py — get_current_user Request alır, kullanıcıyı yazdıktan sonra:`,
        'request.state.auth_user_id = current.id',
        'request.state.auth_role = current.role'
      ].join('\n'));
    }
  }
  if (host.stack === 'dotnet-ef') {
    const program = join(root, 'src', `${host.app}.Api`, 'Program.cs');
    // The registration may also sit in the host's own `AddInfrastructure`.
    const registered = [program, join(root, 'src', `${host.app}.Infrastructure`, 'DependencyInjection.cs')].some((path) => textHas(path, 'AddCommonLogging'));
    const lines = [
      ...(registered ? [] : [`using ${host.app}.Infrastructure.Logging;`, 'builder.Services.AddCommonLogging(builder.Configuration);']),
      ...(textHas(program, 'UseCommonLogging') ? [] : [`using ${host.app}.Api.Logging;`, 'app.UseCommonLogging();'])
    ];
    if (lines.length) steps.push([`src/${host.app}.Api/Program.cs — UseApi()'den önce:`, ...lines].join('\n'));
    if (host.database === 'mongodb') {
      steps.push("MongoDB'de migration yok. Index'ler açılışta kurulur (Database__EnsureIndexesOnStartup).");
    } else {
      const migrationDirs = ['Persistence/Migrations', 'Migrations'].map((rel) => join(root, 'src', `${host.app}.Infrastructure`, rel));
      const named = migrationDirs.some((dir) => existsSync(dir) && readdirSync(dir).some((name) => name.includes('AddAuditLogs')));
      if (!named) steps.push(`dotnet ef migrations add AddAuditLogs -p src/${host.app}.Infrastructure -s src/${host.app}.Api`);
    }
  }
  const outdated = outdatedCore(root).filter((file) => !isWritable(file)).map((file) => file.rel);
  if (outdated.length) {
    steps.push([
      "Ortak taban ve log dosyaları eski; güncellenmeden proje derlenmez. Projenin değişikliği olabileceği için yazılmadı, farka bakıp eşitleyin:",
      `node scripts/assets-sync.mjs ${root} --diff ${outdated.join(' ')}`,
      `node scripts/assets-sync.mjs ${root} --apply ${outdated.join(' ')}`
    ].join('\n'));
  }
  const name = host.stack === 'nodejs-mongoose' ? host.pkg : host.app.toLowerCase();
  const env = [`SERVICE_NAME=${name}`, 'LOG_DIR=logs', 'LOG_RETENTION_DAYS=30', 'AUDIT_RETENTION_DAYS=365', 'SLOW_REQUEST_MS=1000'].filter((line) => !hasEnvKey(root, line.split('=')[0]));
  if (env.length) steps.push(['.env içine:', ...env].join('\n'));
  if (!/^\/?logs\/?\s*$/m.test(readText(join(root, '.gitignore')))) steps.push('.gitignore içine: logs/');
  const compose = composeFile(root);
  if (compose && !textHas(compose, 'LOG_DIR')) steps.push('Container kullanılıyorsa LOG_DIR dizinini volume olarak bağlayın.');
  const config = join(root, 'apps/admin/src/modules/audit-logs/audit-logs.generated.config.ts');
  if (!existsSync(config)) steps.push(`node scripts/host.mjs admin-config ${root} AuditLogs`);
  return steps;
}

/** A module's audit name is in its CRUD class; nothing else depends on logging. */
const CRUD_FILE: BackendSelectedFiles = {
  model: false, crud: true, filters: false, types: false, service: false, serviceAdmin: false, schema: false, route: false, routeAdmin: false
};

/** The host's `AuditLogs` row brought to the current contract (fields the project added stay); the manifest is written only when it differs. */
function auditLogsModel(root: string): { model: NormalizedModel; present: boolean; error?: string } {
  const row = readWorkspaceManifest(root)?.models?.find((item) => item.model.entityName === AUDIT_LOGS_ENTITY);
  if (!row) return { model: buildAuditLogsModel(), present: false };
  const model = lockAuditLogsModel(row.model);
  const { native: _native, timestamps: _timestamps, ...stored } = model;
  if (JSON.stringify(canonicalModel(stored)) === JSON.stringify(canonicalModel(row.model))) return { model, present: true };
  const saved = recordWorkspaceManifestUpsert(root, model, row.sourceRelativePath, 'generate');
  return { model, present: true, error: saved.success ? undefined : saved.error };
}

async function generateModels(host: HostRef): Promise<{ files: HostLoggingFile[]; error?: string }> {
  const { model, present, error } = auditLogsModel(host.root);
  const files: HostLoggingFile[] = [];
  if (error) return { files, error };
  if (host.stack !== 'nodejs-mongoose') {
    const python = host.stack === 'python-fastapi';
    if (!present) {
      const written = python ? writePythonModel(host.root, { model }) : writeDotnetModel(host.root, { model });
      return { files, error: written.success ? undefined : written.error };
    }
    const result = python ? generatePythonBackend(host.root, model) : generateDotnetBackend(host.root, model);
    if (!result.success) return { files, error: result.error };
    return { files: (result.writtenFiles ?? []).map((path) => ({ path, action: 'updated' as const })) };
  }
  const modelPath = join(host.root, 'src/modules/audit-logs/audit-logs.model.ts');
  if (!existsSync(modelPath)) {
    const created = await createModel(host.root, 'nodejs-mongoose', { model });
    if (!created.success || !created.filePath) return { files, error: created.error ?? 'AuditLogs modeli yazılamadı' };
    files.push({ path: toProjectRelativePath(host.root, created.filePath), action: 'created' });
    const saved = recordWorkspaceManifestUpsert(host.root, model, toProjectRelativePath(host.root, created.filePath), 'generate');
    if (!saved.success) return { files, error: saved.error };
  }
  const own = generateBackend(model, host.root, true, 'nodejs-mongoose', true, parseBaseUrlFromBackend(host.root), true, true, undefined);
  if (!own.success) return { files, error: own.error };
  for (const path of own.writtenFiles ?? []) files.push({ path, action: 'updated' });
  // The other modules only need their CRUD class again (audit name), with the host's own auth setting.
  const manifest = readWorkspaceManifest(host.root);
  const isProtectedRoute = manifest?.workspace?.isProtectedRoute ?? true;
  for (const row of manifest?.models ?? []) {
    if (row.model.entityName === AUDIT_LOGS_ENTITY) continue;
    const gen = generateBackend(row.model, host.root, isProtectedRoute, 'nodejs-mongoose', true, parseBaseUrlFromBackend(host.root), true, row.model.api?.admin !== false, CRUD_FILE);
    if (!gen.success) return { files, error: gen.error };
    for (const path of gen.writtenFiles ?? []) files.push({ path, action: 'updated' });
  }
  return { files };
}

function finish(host: HostRef, files: HostLoggingFile[]): HostLoggingResult {
  return { success: true, stack: host.stack, files, manual: manualSteps(host) };
}

/** Reads the host and says what would change. Writes nothing. */
export async function planHostLogging(root: string): Promise<HostLoggingResult> {
  const resolved = await resolveHost(root);
  if (!resolved.host) return { success: false, error: resolved.error, files: [], manual: [] };
  const host = resolved.host;
  const files = [...coreFiles(host, false), ...loggingFiles(host, false), ...authFiles(host, false)];
  const manifest = readWorkspaceManifest(root);
  if (!manifest?.models?.some((row) => row.model.entityName === AUDIT_LOGS_ENTITY)) {
    files.push({ path: AUDIT_LOGS_ENTITY, action: 'created' });
  }
  return finish(host, files);
}

/** Sets logging, copies assets, generates AuditLogs and refreshes auth. Does not edit entry files. */
export async function applyHostLogging(root: string): Promise<HostLoggingResult> {
  const resolved = await resolveHost(root);
  if (!resolved.host) return { success: false, error: resolved.error, files: [], manual: [] };
  const host = resolved.host;
  const manifest = readWorkspaceManifest(root);
  if (manifest?.workspace?.logging?.audit !== true) {
    const saved = writeWorkspaceManifestUpdate(root, { event: 'workspace', workspace: { logging: { audit: true } } });
    if (!saved.success) return { success: false, error: saved.error, files: [], manual: [] };
  }
  const files = [...coreFiles(host, true), ...loggingFiles(host, true), ...authFiles(host, true)];
  const generated = await generateModels(host);
  if (generated.error) return { success: false, error: generated.error, stack: host.stack, files, manual: [] };
  return finish(host, [...files, ...generated.files]);
}
