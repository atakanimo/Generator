/**
 * Reading the backend app file (`src/app.ts` / `src/index.ts` / `src/server.ts`): API base URL and router mounts.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { findDotnetHost } from '../parsers/dotnet/dotnetHost.js';
import { join } from 'path';
import { safePathExists, safeReadFile } from './fileUtils.js';
import { log } from './logger.js';
import { getProjectRootPath } from './templateHelpers.js';

const APP_FILE_CANDIDATES = ['src/app.ts', 'src/index.ts', 'src/server.ts', 'app.ts', 'index.ts', 'server.ts'];

/**
 * The BE app file: the first candidate that mounts routers (`app.use('/…', …)`), else the first that exists.
 * Varlik360 has both `src/index.ts` (server start) and `src/app.ts` (`createApp`, the mounts): this picks `app.ts`.
 * Single lookup for the base URL and route injection (`BackendGenerator.mountRouter`).
 */
export function findBackendAppFile(backendPath: string): string | null {
  const projectRoot = getProjectRootPath(backendPath);
  const existing = APP_FILE_CANDIDATES.map(rel => join(projectRoot, rel)).filter(path => safePathExists(path));
  const mounts = existing.find(path => /app\.use\(\s*['"]\//.test(safeReadFile(path).content ?? ''));
  return mounts ?? existing[0] ?? null;
}

/** API base URL from the first `/api…` mount (`/api/symbols` → `/api/symbols`, `/api` → `/api`); default `/api`. */
export function parseBaseUrlFromBackend(backendPath: string): string {
  try {
    const appFile = findBackendAppFile(backendPath);
    const content = appFile ? safeReadFile(appFile).content : undefined;
    if (!content) return '/api';
    const apiRoutes = Array.from(content.matchAll(/app\.use\(['"]([^'"]+)['"]/g))
      .map(m => m[1])
      .filter(p => p.startsWith('/api'));
    if (apiRoutes.length === 0) return '/api';
    const parts = apiRoutes[0].split('/').filter(p => p);
    if (parts[0] !== 'api') return apiRoutes[0];
    // Only a version segment (`/api/v1/...`) belongs to the prefix; `/api/coins` is a module mount.
    return parts.length >= 2 && /^v\d+$/i.test(parts[1]) ? `/${parts[0]}/${parts[1]}` : '/api';
  } catch (error) {
    log(`Error parsing base URL from backend | ${JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' })}`, 'error');
    return '/api';
  }
}

const BE_APP_FILES = ['src/app.ts', 'src/index.ts', 'src/server.ts'];

/**
 * .NET host: `MapGroup("…/<module>")` in `src/<App>.Api/Endpoints/<Folder>/<Entity>Endpoints.cs` (normal) or
 * `…/<module>/admin` in `<Entity>AdminEndpoints.cs` (admin).
 */
function findDotnetMountPath(backendRoot: string, moduleName: string, kind: MountKind): string | null {
  const host = findDotnetHost(backendRoot);
  if (!host) return null;
  const endpoints = join(backendRoot, 'src', `${host.app}.Api`, 'Endpoints');
  if (!existsSync(endpoints)) return null;
  const suffix = kind === 'admin' ? `/${moduleName}/admin` : `/${moduleName}`;
  for (const folder of readdirSync(endpoints)) {
    const dir = join(endpoints, folder);
    if (!statSync(dir).isDirectory()) continue;
    const files = readdirSync(dir).filter(f =>
      kind === 'admin' ? f.endsWith('AdminEndpoints.cs') : f.endsWith('Endpoints.cs') && !f.endsWith('AdminEndpoints.cs')
    );
    for (const file of files) {
      const path = /MapGroup\(\s*"([^"]+)"/.exec(readFileSync(join(dir, file), 'utf-8'))?.[1];
      if (path && path.endsWith(suffix)) return path;
    }
  }
  return null;
}

type MountKind = 'admin' | 'normal';

/**
 * Python host, mounted under `API_PREFIX` (`src/<pkg>/core/config.py`, default `/api/v1`): admin
 * `prefix="/admin-crud/<module>"` in `src/<pkg>/modules/<m>/admin_router_generated.py`, normal (mobile / public)
 * `prefix="/<module>"` in `modules/<m>/router_generated.py` (only modules with normal operations have one).
 */
function findPythonMountPath(backendRoot: string, moduleName: string, kind: MountKind): string | null {
  const src = join(backendRoot, 'src');
  if (!existsSync(src)) return null;
  const routerFile = kind === 'admin' ? 'admin_router_generated.py' : 'router_generated.py';
  for (const pkg of readdirSync(src)) {
    const modules = join(src, pkg, 'modules');
    if (!existsSync(modules) || !statSync(modules).isDirectory()) continue;
    const config = join(src, pkg, 'core', 'config.py');
    const apiPrefix = existsSync(config)
      ? (/API_PREFIX\s*:\s*str\s*=\s*["']([^"']*)["']/.exec(readFileSync(config, 'utf-8'))?.[1] ?? '/api/v1')
      : '/api/v1';
    for (const mod of readdirSync(modules)) {
      const file = join(modules, mod, routerFile);
      if (!existsSync(file)) continue;
      const prefix = /prefix\s*=\s*["']([^"']+)["']/.exec(readFileSync(file, 'utf-8'))?.[1];
      if (prefix && (kind === 'admin' ? prefix.endsWith(`/${moduleName}`) : prefix === `/${moduleName}`)) return `${apiPrefix.replace(/\/+$/, '')}${prefix}`;
    }
  }
  return null;
}

function findMountPath(backendRoot: string, moduleName: string, kind: MountKind): string | null {
  const dotnet = findDotnetMountPath(backendRoot, moduleName, kind);
  if (dotnet) return dotnet;
  const python = findPythonMountPath(backendRoot, moduleName, kind);
  if (python) return python;
  const routeFile = `${moduleName}.routes${kind === 'admin' ? '.admin' : ''}`.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  for (const rel of BE_APP_FILES) {
    const file = join(backendRoot, rel);
    if (!existsSync(file)) continue;
    const content = readFileSync(file, 'utf-8');
    const importMatch = new RegExp(`import\\s+(\\w+)\\s+from\\s+['"][^'"]*/${routeFile}['"]`).exec(content);
    if (!importMatch) continue;
    const useMatch = new RegExp(`app\\.use\\(\\s*['"]([^'"]+)['"][^)]*\\b${importMatch[1]}\\b`).exec(content);
    if (useMatch) return useMatch[1];
  }
  return null;
}

/**
 * Mount path of `<module>.routes.admin` in the BE app file, e.g. `/api/symboltypes/admin`. Read, not derived:
 * existing projects mount admin routers under inconsistent paths.
 */
export function findAdminMountPath(backendRoot: string, moduleName: string): string | null {
  return findMountPath(backendRoot, moduleName, 'admin');
}

/** Mount path of the normal (mobile / web) router `<module>.routes`, e.g. `/api/userWatchList`. */
export function findNormalMountPath(backendRoot: string, moduleName: string): string | null {
  return findMountPath(backendRoot, moduleName, 'normal');
}
