/**
 * .NET EF Core backend from the app (plan backend-dotnet-efcore §7, D5): host detection, model list (entity files +
 * manifest rows), generate, model editor create / update, new host bootstrap.
 *
 * A module's model is the merge of its entity file (`parseDotnetEntity`) and its manifest row; the registry files
 * need the host's whole module list, so every generate regenerates all Generator-owned modules.
 */
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import type { NormalizedModel } from '../../shared/normalizedModel.js';
import type { ModelDraft } from '../../shared/modelDraft.js';
import type { GenerateBackendResult } from '../../shared/ipcTypes.js';
import { DATABASE_LABELS, STACK_DATABASES, hostDatabaseError, type HostDatabase } from '../../shared/backendDatabase.js';
import { mergeModel } from '../../shared/modelMerge.js';
import { buildAuthUsersModel, normalizeAuthModules, type AuthBootstrapOptions } from '../../shared/authModules.js';
import { buildAuditLogsModel, lockSystemModels } from '../../shared/commonLogging.js';
import { bootstrapDotnetLogging } from '../generators/dotnet-efcore/DotnetLoggingBootstrap.js';
import { buildAuthSeedAdmin } from '../utils/authSeed.js';
import { generateDotnetModules } from '../generators/dotnet-efcore/DotnetEfGenerator.js';
import { bootstrapDotnetAuth } from '../generators/dotnet-efcore/DotnetAuthBootstrap.js';
import { bootstrapDotnetHost } from '../generators/dotnet-efcore/DotnetHostBootstrap.js';
import { DotnetUnsupportedError, dotnetModuleNames } from '../generators/dotnet-efcore/dotnetContext.js';
import { isValidAppName } from '../generators/dotnet-efcore/dotnetLayout.js';
import { DotnetHost, findDotnetHost, listDotnetEntityFiles } from '../parsers/dotnet/dotnetHost.js';
import { parseDotnetEntity } from '../parsers/dotnet/entityParser.js';
import {
  existingHostError,
  findManifestModelByRelativePath,
  getWorkspacePreferences,
  toProjectRelativePath,
  writeWorkspaceManifestUpdate
} from '../utils/manifestSnapshot.js';
import { log } from '../utils/logger.js';

export interface DotnetModelEntry {
  path: string;
  relativePath: string;
  model: NormalizedModel;
}

function requireHost(root: string): DotnetHost {
  const host = findDotnetHost(root);
  if (!host) throw new Error('.NET host bulunamadı: kökte <App>.slnx / .sln ve src/<App>.Domain gerekli.');
  return host;
}

/** Entity class → module folder for every entity of the host (reference targets). */
export function dotnetEntityFolders(host: DotnetHost): Map<string, string> {
  return new Map(listDotnetEntityFiles(host).map((f) => [f.fileName.replace(/\.cs$/, ''), f.folder]));
}

/** Entity file path of a model (`src/<App>.Domain/<Folder>/<Entity>.cs`). */
export function dotnetEntityPath(host: DotnetHost, entityName: string): string {
  const { entity, folder } = dotnetModuleNames(entityName);
  return join(host.root, 'src', `${host.app}.Domain`, folder, `${entity}.cs`);
}

/** Parsed entity merged with its manifest row (the editor's model). */
export function loadDotnetModel(host: DotnetHost, filePath: string, folders = dotnetEntityFolders(host)): NormalizedModel {
  const rel = toProjectRelativePath(host.root, filePath);
  return mergeModel(parseDotnetEntity(filePath, folders), findManifestModelByRelativePath(host.root, rel), 'dotnet-ef');
}

/** Generator-owned modules of the host (hand-written entities are left out: they are user code). */
export function loadDotnetModels(host: DotnetHost): DotnetModelEntry[] {
  const folders = dotnetEntityFolders(host);
  return listDotnetEntityFiles(host)
    .filter((f) => f.generated)
    .map((f) => ({ path: f.path, relativePath: toProjectRelativePath(host.root, f.path), model: loadDotnetModel(host, f.path, folders) }));
}

/**
 * Database / id type the host generates for. The manifest is the record (K2); when it has none (manifest lost or
 * written before the fields) they come from the project: provider package and the `EntityId` alias, then persisted.
 * Manifest and project disagreeing is refused (generating relational code into a Mongo host would not compile).
 */
export function resolveDotnetHostDatabase(host: DotnetHost): HostDatabase {
  const workspace = getWorkspacePreferences(host.root);
  const label = (db: Partial<HostDatabase>) =>
    `${db.database ? DATABASE_LABELS[db.database] : '?'} + ${db.idType ?? '?'}`;
  if (workspace?.database || workspace?.idType) {
    const conflict =
      (host.database && workspace.database && host.database !== workspace.database) ||
      (host.idType && workspace.idType && host.idType !== workspace.idType);
    if (conflict) {
      throw new Error(
        `Manifest (.generator/manifest.json) ${label(workspace)} diyor, proje ${label(host)} kullanıyor. ` +
          'workspace.database / workspace.idType alanlarını projeyle aynı yapın.'
      );
    }
  }
  const database = workspace?.database ?? host.database;
  // A host made before K6 has no `EntityId` alias to read the id type from; a database with a single id type
  // (Postgres, SQL Server: uuid v7, what those hosts used) decides it, and generate adds the alias (ensureDotnetHost).
  const onlyIdType = STACK_DATABASES['dotnet-ef'].find((e) => e.database === database)?.idTypes;
  const db = { database, idType: workspace?.idType ?? host.idType ?? (onlyIdType?.length === 1 ? onlyIdType[0] : undefined) };
  if (!db.database || !db.idType) {
    throw new Error(
      `Veritabanı / id tipi belirlenemedi (manifest'te yok, projede ${label(host)}): .generator/manifest.json ` +
        'workspace.database ve workspace.idType alanlarını yazın.'
    );
  }
  const error = hostDatabaseError('dotnet-ef', db);
  if (error) throw new Error(`Manifest (.generator/manifest.json) workspace: ${error}`);
  if (!workspace?.database || !workspace?.idType || workspace.backendStack !== 'dotnet-ef') {
    writeWorkspaceManifestUpdate(host.root, { event: 'workspace', workspace: { backendStack: 'dotnet-ef', ...db } });
  }
  return db as HostDatabase;
}

/** Regenerates every module with `schema` replacing (or added to) its own entry. */
export function generateDotnetBackend(projectPath: string, input: NormalizedModel): GenerateBackendResult & { filePath?: string } {
  try {
    const host = requireHost(projectPath);
    const schema = lockSystemModels(input, getWorkspacePreferences(host.root));
    const own = dotnetEntityPath(host, schema.entityName);
    const models = loadDotnetModels(host).filter((m) => m.path !== own && m.model.entityName !== schema.entityName).map((m) => m.model);
    const result = generateDotnetModules(host.root, host.app, [...models, schema], resolveDotnetHostDatabase(host));
    const changed = result.files.filter((f) => f.action === 'created' || f.action === 'updated');
    const ctx = result.modules.find((m) => m.entity === dotnetModuleNames(schema.entityName).entity);
    const notes = [result.note];
    if (ctx?.droppedOperations.length) {
      notes.unshift(`Sözleşme gereği kapatılan normal işlemler: ${ctx.droppedOperations.join(', ')} (ownership ${ctx.ownership ? ctx.ownership.kind : 'yok'}).`);
    }
    const skipped = result.files.filter((f) => f.action === 'skipped-user-owned');
    if (skipped.length) notes.push(`Başlıksız (elle yazılmış) dosyalar atlandı: ${skipped.map((f) => toProjectRelativePath(host.root, f.path)).join(', ')}`);
    log(`[dotnet] generate ${schema.entityName}: ${changed.length} file(s) written`, 'info');
    return {
      success: true,
      filePath: own,
      files: { model: toProjectRelativePath(host.root, own) },
      writtenFiles: changed.map((f) => toProjectRelativePath(host.root, f.path)),
      notes
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    log(`[dotnet] generate failed: ${message}`, error instanceof DotnetUnsupportedError ? 'warn' : 'error');
    return { success: false, error: message };
  }
}

/** Model editor (create / update): the draft becomes the manifest row, then the module is generated. */
export function writeDotnetModel(projectPath: string, draft: ModelDraft): { success: boolean; filePath?: string; error?: string } {
  try {
    const host = requireHost(projectPath);
    // The auth fields of `Users` stay as the auth layer expects (docs/backend/auth.md).
    const model = lockSystemModels(draft.model, getWorkspacePreferences(host.root));
    const filePath = dotnetEntityPath(host, model.entityName);
    const stash = writeWorkspaceManifestUpdate(host.root, {
      event: 'stash',
      model: { schema: model, sourceRelativePath: toProjectRelativePath(host.root, filePath) },
      workspace: { backendStack: 'dotnet-ef' }
    });
    if (!stash.success) return { success: false, error: stash.error };
    const generated = generateDotnetBackend(host.root, model);
    return generated.success ? { success: true, filePath } : { success: false, error: generated.error };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

export function loadDotnetModelDraft(filePath: string, projectPath?: string): { success: boolean; draft?: ModelDraft; error?: string } {
  try {
    const host = requireHost(projectPath ?? join(filePath, '..', '..', '..', '..'));
    const model = loadDotnetModel(host, filePath);
    return { success: true, draft: { model: { ...model, fields: model.fields.filter((f) => f.name !== 'createdAt' && f.name !== 'updatedAt') } } };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * New host in an empty (or new) folder; the manifest records the stack, database and id type. The shared auth layer
 * (docs/backend/auth.md) comes with it: auth files for the picked modules, first admin seed and the `Users` model
 * (manifest row + generated module). Async for the same signature as the other stacks' bootstraps.
 */
export async function bootstrapDotnetProject(
  root: string,
  app: string,
  db: HostDatabase,
  auth: AuthBootstrapOptions
): Promise<{ success: boolean; files?: string[]; error?: string }> {
  try {
    if (!isValidAppName(app)) return { success: false, error: 'Uygulama adı PascalCase olmalı (harf / rakam), ör. SharedFrame.' };
    const dbError = hostDatabaseError('dotnet-ef', db);
    if (dbError) return { success: false, error: dbError };
    const hostError = existingHostError(root);
    if (hostError) return { success: false, error: hostError };
    const existingProject = (existsSync(root) ? readdirSync(root) : []).find(
      (n) => /\.slnx?$/.test(n) || n === 'package.json' || n === 'pyproject.toml'
    );
    if (existingProject) return { success: false, error: `Bu klasörde zaten bir proje var (${existingProject}).` };
    const modules = normalizeAuthModules(auth.modules);
    const admin = buildAuthSeedAdmin(auth.admin);
    const result = bootstrapDotnetHost(root, app, db);
    const authFiles = bootstrapDotnetAuth(root, app, db, modules, admin, true);
    const loggingFiles = bootstrapDotnetLogging(root, app, db.database);
    writeWorkspaceManifestUpdate(root, {
      event: 'workspace',
      workspace: { backendStack: 'dotnet-ef', database: db.database, idType: db.idType, auth: { modules }, logging: { audit: true } }
    });
    const users = writeDotnetModel(root, { model: buildAuthUsersModel(modules) });
    if (!users.success) return { success: false, error: `Users modeli üretilemedi: ${users.error}` };
    const auditLogs = writeDotnetModel(root, { model: buildAuditLogsModel() });
    if (!auditLogs.success) return { success: false, error: `AuditLogs modeli üretilemedi: ${auditLogs.error}` };
    const created = [...result.files, ...authFiles.files, ...loggingFiles.files].filter((f) => f.action === 'created');
    return { success: true, files: created.map((f) => toProjectRelativePath(root, f.path)) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}
