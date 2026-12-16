/**
 * Logging asset trees (docs/backend/logging.md "Dosya yerleri"). Only hosts with `workspace.logging` get them: the
 * bootstraps, `host.mjs logging --apply` and the asset plan read this one list.
 */
import { existsSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import type { BackendDatabase, BackendStack } from '../../shared/backendDatabase.js';
import { getGeneratorAssetsDir } from '../utils/templateHelpers.js';
import { applyAppTokens, listFiles, writeOnce, writeSharedOnce, type WrittenFile } from './dotnet-efcore/dotnetFiles.js';
import { DOTNET_LAYERS, dotnetLayout, type DotnetLayer } from './dotnet-efcore/dotnetLayout.js';
import { EXPRESS_LOGGING_FILES } from './express-mongoose/expressCoreAssets.js';
import { applyPythonTokens } from './python-fastapi/pythonFiles.js';
import { pythonLayout } from './python-fastapi/pythonLayout.js';

export interface LoggingAssetFile {
  /** Path relative to the host root. */
  rel: string;
  content: string;
  /** Hooks and `*.Custom` files: written only when missing. */
  createOnly: boolean;
}

const isCreateOnly = (rel: string) => /hooks\.(ts|py)$/i.test(rel) || /Hooks\.cs$/i.test(rel) || rel.includes('.Custom.');

/** Asset files without interpreter caches; a layer may have none. */
const assetFiles = (dir: string) => (existsSync(dir) ? listFiles(dir) : []).filter((file) => !/[\\/]__pycache__[\\/]|\.pyc$/.test(file));

function expressFiles(): LoggingAssetFile[] {
  const assets = getGeneratorAssetsDir('express-mongoose');
  const out: LoggingAssetFile[] = [];
  for (const file of EXPRESS_LOGGING_FILES) {
    const source = join(assets, relative('src/generator-assets/express-mongoose', file.sourceRelativePath));
    out.push({
      rel: file.targetRelativePath,
      content: readFileSync(source, 'utf8'),
      createOnly: file.createOnly === true
    });
  }
  return out;
}

function pythonFiles(pkg: string): LoggingAssetFile[] {
  const dir = join(getGeneratorAssetsDir('python-fastapi'), 'logging');
  const root = pythonLayout('', pkg).packageDir.replace(/^\//, '');
  return assetFiles(dir).map((file) => {
    const relInAsset = relative(dir, file).replace(/\\/g, '/');
    const rel = join(root, relInAsset).replace(/\\/g, '/');
    return { rel, content: applyPythonTokens(readFileSync(file, 'utf8'), pkg), createOnly: isCreateOnly(rel) };
  });
}

function dotnetFiles(root: string, app: string, database: BackendDatabase): LoggingAssetFile[] {
  const dir = join(getGeneratorAssetsDir('dotnet-efcore'), 'logging');
  const provider = database === 'mongodb' ? 'mongodb' : 'relational';
  const layout = dotnetLayout(root, app);
  const files: LoggingAssetFile[] = [];
  const take = (layer: DotnetLayer, source: string) => {
    for (const file of assetFiles(source)) {
      const target = join(layout.projectDir(layer), relative(source, file));
      const rel = relative(root, target).replace(/\\/g, '/');
      files.push({ rel, content: applyAppTokens(readFileSync(file, 'utf8'), app), createOnly: isCreateOnly(rel) });
    }
  };
  for (const layer of DOTNET_LAYERS) {
    take(layer, join(dir, layer));
    take(layer, join(dir, 'providers', provider, layer));
  }
  return files;
}

/** Logging files of this stack. The caller checks `workspace.logging`. */
export function loggingAssetFiles(
  stack: BackendStack,
  opts: { root: string; pkg?: string; app?: string; database?: BackendDatabase }
): LoggingAssetFile[] {
  if (stack === 'nodejs-mongoose') return expressFiles();
  if (stack === 'python-fastapi') return opts.pkg ? pythonFiles(opts.pkg) : [];
  if (stack === 'dotnet-ef') return opts.app && opts.database ? dotnetFiles(opts.root, opts.app, opts.database) : [];
  return [];
}

/** Writes the logging assets of a new host (create-only, headers as in the other asset trees). */
export function installLoggingAssets(
  stack: BackendStack,
  opts: { root: string; pkg?: string; app?: string; database?: BackendDatabase }
): WrittenFile[] {
  return loggingAssetFiles(stack, opts).map((file) => (file.createOnly ? writeOnce : writeSharedOnce)(join(opts.root, file.rel), file.content));
}
