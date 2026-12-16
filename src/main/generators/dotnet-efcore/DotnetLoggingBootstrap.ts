/**
 * Logging layer for a new .NET host (docs/backend/logging.md). Runs after the skeleton and the auth layer: the asset tree
 * (`logging/<Layer>/**`, `logging/providers/{relational,mongodb}/<Layer>/**`) and its unit tests (K).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import type { BackendDatabase } from '../../../shared/backendDatabase.js';
import { installLoggingAssets } from '../loggingAssets.js';
import { WrittenFile, applyAppTokens, dotnetAssetsDir, writeOnce } from './dotnetFiles.js';

/** Unit tests in `logging/tests/`, written once into `tests/<App>.Api.Tests/`. */
const LOGGING_TESTS = ['AuditLoggingTests.cs', 'AdminLogEndpointsTests.cs'];

export function bootstrapDotnetLogging(root: string, app: string, database: BackendDatabase): { files: WrittenFile[] } {
  const tests = LOGGING_TESTS.map((name) =>
    writeOnce(
      join(root, 'tests', `${app}.Api.Tests`, name),
      applyAppTokens(readFileSync(join(dotnetAssetsDir(), 'logging', 'tests', name), 'utf8'), app)
    )
  );
  return { files: [...installLoggingAssets('dotnet-ef', { root, app, database }), ...tests] };
}
