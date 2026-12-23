#!/usr/bin/env node
/**
 * Express ↔ .NET normal (mobile / public) API parity (plan python-normal-api §4, normal-api-parity-gaps).
 *
 * The same `normal-api` scenarios as Python ↔ .NET (`contract-parity.mjs --suite normal-api`), run between an Express
 * host and the .NET `models/` host, both generated from `fixtures/dotnet/models.json`:
 *  1. A new Express host in `out/express-normal/host` the app's way (`bootstrapExpressProject`, as
 *     `express-bootstrap.mjs`), then the fixture models through the model editor path (`createModel` →
 *     `loadModelForEditor` → the fixture's `api` → `generateBackend`). `Users` is the auth layer's model (locked fields);
 *     only its `api` is set from the fixture (the lock keeps `getOne` / `update`, as the contract drops `create` for `self`).
 *  2. `npm install`, `npm run build`.
 *  3. One Docker `mongo:7` for both hosts (separate databases). Express `node dist/index.js`; the token users (the
 *     auth middleware reads `sub` and the role from `users`) are inserted directly, as `dotnet-e2e` does for Python.
 *  4. The .NET `models/` host of a MongoDB regen (`out/dotnet/mongo/models`, `regen-dotnet.mjs mongo --db mongodb
 *     --id objectid`; `--dotnet-host <dir>` overrides) on the same Mongo.
 *  5. `contract-parity.mjs --suite normal-api` with `NORMAL_API_STACKS=express,dotnet`; scenario list in
 *     `out/express-normal/parity-normal-api.log`.
 *
 * Needs npm (registry or cache), Docker (OrbStack) and the .NET SDK.
 *
 *   node scripts/verify/express-normal-e2e.mjs [--keep] [--skip-build] [--dotnet-host <dir>]
 */
import { build } from 'esbuild';
import { spawn, spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { AUTH_TEST_ADMIN } from './auth-scenarios.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const keep = args.includes('--keep');
const skipBuild = args.includes('--skip-build');
const dotnetHost = args.includes('--dotnet-host') ? args[args.indexOf('--dotnet-host') + 1] : join(root, 'scripts/verify/out/dotnet/mongo/models');
const out = join(root, 'scripts/verify/out/express-normal');
const host = join(out, 'host');
const jwt = { JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-1234', JWT_ISSUER: 'e2e', JWT_AUDIENCE: 'e2e' };
const MONGO = 'gen-express-normal-mongo';
const MONGO_PORT = 27034;
const EXPRESS_PORT = 5201;
const DOTNET_PORT = 5202;
/** Token users inserted into the Express `users` collection (contract-parity `EXPRESS_NORMAL_*_ID`). */
const TOKEN_USERS = { admin: '65f0000000000000000000b1', user: '65f0000000000000000000b2' };
/** Fixture models in dependency order (references first). `Users` exists after the bootstrap. */
const MODELS = ['EventTypes', 'MembershipPlans', 'Documents', 'Templates', 'Reminders', 'UserNotes'];

const children = [];
let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failed++;
  return ok;
}
const tail = (text, n = 30) => `\n${String(text).trim().split('\n').slice(-n).join('\n')}`;

function run(cmd, cmdArgs, cwd, extraEnv = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd, encoding: 'utf8', env: { ...process.env, DOTNET_CLI_UI_LANGUAGE: 'en', ...extraEnv }, maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}`, stdout: r.stdout ?? '' };
}

function start(name, cmd, cmdArgs, opts) {
  const child = spawn(cmd, cmdArgs, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  children.push(child);
  return { child, output: () => output, name };
}

async function waitFor(fn, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await fn().catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function loadBundle() {
  const outfile = join(root, 'scripts/verify/out/.harness/express-normal-bundle.mjs');
  mkdirSync(dirname(outfile), { recursive: true });
  await build({
    entryPoints: [join(root, 'scripts/verify/_express-entry.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
    plugins: [
      {
        name: 'stub-electron',
        setup(api) {
          api.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub-electron' }));
          api.onLoad({ filter: /.*/, namespace: 'stub-electron' }, () => ({
            contents: 'export const app = { getAppPath: () => process.cwd(), isPackaged: false };',
            loader: 'js'
          }));
        }
      }
    ],
    logLevel: 'silent'
  });
  return import(pathToFileURL(outfile).href);
}

/**
 * The app's path for one fixture model (P3 of plans/normal-api-parity-gaps.md): `project:createModel` (model file +
 * manifest reconcile) → schema designer (`loadModelForEditor`, the user sets the fixture's `api` and field flags) →
 * Generate (`generateBackend`, then `writeWorkspaceManifest` stores the designer's model as the manifest row).
 * `existing` = the file of a model the host already has (`Users`).
 */
async function generateModel(api, fixture, existing) {
  let filePath = existing;
  if (!filePath) {
    const draft = { model: { ...fixture, fields: fixture.fields.filter((f) => f.name !== 'createdAt' && f.name !== 'updatedAt') } };
    const created = await api.createModel(host, 'nodejs-mongoose', draft);
    if (!check(`createModel ${fixture.entityName}`, created.success, created.error ?? '')) return false;
    filePath = created.filePath;
    const reconciled = api.reconcileModelFromDisk(host, filePath, 'nodejs-mongoose');
    check(`manifest reconcile ${fixture.entityName}`, reconciled.success, reconciled.error ?? '');
  }
  const loaded = api.loadModelForEditor(filePath, host, 'nodejs-mongoose');
  if (!check(`loadModelForEditor ${fixture.entityName}`, loaded.success, loaded.error ?? '')) return false;
  // What the user sets in the schema designer: the fixture's field flags (`access`, `reference` populate) and `api`.
  const byName = new Map(fixture.fields.map((f) => [f.name, f]));
  const fields = loaded.model.fields.map((f) => {
    const fx = byName.get(f.name);
    return fx ? { ...f, ...(fx.access ? { access: fx.access } : {}), ...(fx.reference ? { reference: { ...f.reference, ...fx.reference } } : {}) } : f;
  });
  const schema = { ...loaded.model, fields, api: fixture.api, ...(fixture.ownership ? { ownership: fixture.ownership } : {}) };
  if (!generate(api, schema, `generateBackend ${fixture.entityName}`)) return false;
  const saved = api.recordWorkspaceManifestUpsert(host, schema, api.toProjectRelativePath(host, filePath), 'generate');
  return check(`writeWorkspaceManifest ${fixture.entityName}`, saved.success, saved.error ?? '');
}

function generate(api, schema, label) {
  const cwd = process.cwd();
  process.chdir(host); // generator logs land in the host (gitignored there)
  let gen;
  try {
    // `isProtectedRoute: true` as the app's auth toggle; the generator still opens a `requiresAuth: false` model.
    gen = api.generateBackend(schema, host, true, 'nodejs-mongoose', true, undefined, true, true, undefined);
  } finally {
    process.chdir(cwd);
  }
  return check(label, gen.success, gen.error ?? '');
}

/**
 * Reopen + regenerate (P3): every model reloaded in the schema designer as stored (file + manifest row), nothing taken
 * from the fixture, generated again. The flags must have survived, or the parity run shows the loss.
 */
async function reopenAndRegenerate(api) {
  const files = { UserNotes: 'user-notes', Documents: 'documents', Templates: 'templates' };
  const flags = {
    UserNotes: (m) => m.fields.find((f) => f.name === 'pinned')?.access?.adminOnly === true && (m.fields.find((f) => f.name === 'userId')?.reference?.populate?.length ?? 0) > 0,
    Documents: (m) => m.fields.find((f) => f.name === 'content')?.access?.detailOnly === true,
    Templates: (m) => (m.fields.find((f) => f.name === 'eventTypeId')?.reference?.populate?.length ?? 0) > 0
  };
  for (const name of [...MODELS, 'Users']) {
    const kebab = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const filePath = join(host, `src/modules/${kebab}/${kebab}.model.ts`);
    const loaded = api.loadModelForEditor(filePath, host, 'nodejs-mongoose');
    if (!check(`reopen ${name}`, loaded.success, loaded.error ?? '')) return false;
    if (flags[name]) check(`reopen ${name}: flags kept (${files[name]})`, flags[name](loaded.model), JSON.stringify(loaded.model.fields.map((f) => ({ n: f.name, a: f.access, p: f.reference?.populate }))).slice(0, 400));
    if (!generate(api, loaded.model, `regenerate ${name} (as stored)`)) return false;
  }
  return true;
}

async function expressHost(api) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(host, { recursive: true });
  const boot = await api.bootstrapExpressProject(host, 'NormalParity', { modules: [], admin: AUTH_TEST_ADMIN });
  if (!check('bootstrapExpressProject', boot.success, boot.error ?? '')) return false;
  const fixtures = JSON.parse(readFileSync(join(root, 'scripts/verify/fixtures/dotnet/models.json'), 'utf8'));
  for (const name of MODELS) {
    if (!(await generateModel(api, fixtures.find((m) => m.entityName === name)))) return false;
  }
  const usersFile = join(host, 'src/modules/users/users.model.ts');
  if (!(await generateModel(api, fixtures.find((m) => m.entityName === 'Users'), usersFile))) return false;
  if (!(await reopenAndRegenerate(api))) return false;
  for (const name of [...MODELS, 'Users']) {
    const kebab = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    check(`normal mount path ${kebab}`, api.findNormalMountPath(host, kebab) === `/api/${kebab}` || !fixtures.find((m) => m.entityName === name).api?.normalOperations?.length, String(api.findNormalMountPath(host, kebab)));
  }
  return true;
}

function buildExpress() {
  const install = run('npm', ['install', '--no-audit', '--no-fund', '--silent'], host);
  if (!check('npm install', install.ok, install.ok ? '' : tail(install.output))) return false;
  const tsc = run('npm', ['run', '--silent', 'typecheck'], host);
  const errors = tsc.output.split('\n').filter((l) => l.includes('error TS'));
  check('npm run typecheck', tsc.ok && errors.length === 0, errors.slice(0, 15).join('\n'));
  const b = run('npm', ['run', '--silent', 'build'], host);
  return check('npm run build', b.ok, b.ok ? '' : tail(b.output));
}

function mongoEval(db, js) {
  return run('docker', ['exec', MONGO, 'mongosh', '--quiet', db, '--eval', js]);
}

async function startHosts() {
  if (!check('docker', run('docker', ['info']).ok, 'Docker çalışmıyor (OrbStack açık mı?)')) return false;
  run('docker', ['rm', '-f', MONGO]);
  const mongo = run('docker', ['run', '-d', '--name', MONGO, '-p', `${MONGO_PORT}:27017`, 'mongo:7']);
  if (!check('mongo:7 container', mongo.ok, mongo.output)) return false;
  await waitFor(async () => mongoEval('admin', 'db.runCommand({ ping: 1 }).ok').stdout.trim() === '1', 30000);

  const express = start('express', 'node', ['dist/index.js'], {
    cwd: host,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: 'development',
      PORT: String(EXPRESS_PORT),
      MONGODB_URI: `mongodb://localhost:${MONGO_PORT}/express_normal`,
      LOG_LEVEL: 'warn',
      ...jwt
    }
  });
  const expressUp = await waitFor(async () => (await (await fetch(`http://localhost:${EXPRESS_PORT}/api/health`)).json()).data?.mongoConnected === true, 60000);
  if (!check(`Express host on ${EXPRESS_PORT}`, expressUp, expressUp ? '' : tail(express.output()))) return false;
  const now = 'new Date()';
  const tokenUser = (id, role) =>
    `{ _id: ObjectId('${id}'), email: '${role}-token@e2e.test', name: '${role}', role: '${role}', status: 'active', emailVerified: true, provider: 'password', createdAt: ${now}, updatedAt: ${now} }`;
  const inserted = mongoEval('express_normal', `db.users.insertMany([${tokenUser(TOKEN_USERS.admin, 'admin')}, ${tokenUser(TOKEN_USERS.user, 'user')}]).acknowledged`);
  check('token users inserted (Express)', inserted.stdout.trim() === 'true', inserted.output);

  if (!check('.NET models host exists', existsSync(join(dotnetHost, 'SampleHost.slnx')), `${dotnetHost} yok: önce node scripts/verify/regen-dotnet.mjs mongo --db mongodb --id objectid`)) return false;
  const dotnetBuild = run('dotnet', ['build', '-nologo', '-v', 'q'], dotnetHost);
  if (!check('.NET models host build', dotnetBuild.ok, dotnetBuild.ok ? '' : tail(dotnetBuild.output))) return false;
  const dotnet = start('dotnet', 'dotnet', ['src/SampleHost.Api/bin/Debug/net10.0/SampleHost.Api.dll'], {
    cwd: dotnetHost,
    env: {
      ...process.env,
      ConnectionStrings__Default: `mongodb://localhost:${MONGO_PORT}/dotnet_normal`,
      Jwt__Secret: jwt.JWT_SECRET,
      Jwt__Issuer: jwt.JWT_ISSUER,
      Jwt__Audience: jwt.JWT_AUDIENCE,
      ASPNETCORE_URLS: `http://localhost:${DOTNET_PORT}`,
      ASPNETCORE_ENVIRONMENT: 'Development',
      Database__EnsureIndexesOnStartup: 'true',
      Localization__Cultures__0: 'en',
      Localization__Cultures__1: 'tr'
    }
  });
  const dotnetUp = await waitFor(async () => (await fetch(`http://localhost:${DOTNET_PORT}/api/health`)).ok, 90000);
  return check(`.NET host on ${DOTNET_PORT}`, dotnetUp, dotnetUp ? '' : tail(dotnet.output()));
}

function parity() {
  const r = run('node', [join(root, 'scripts/verify/contract-parity.mjs'), '--suite', 'normal-api'], root, {
    ...jwt,
    NORMAL_API_STACKS: 'express,dotnet',
    EXPRESS_BASE: `http://localhost:${EXPRESS_PORT}`,
    EXPRESS_NORMAL_ADMIN_ID: TOKEN_USERS.admin,
    EXPRESS_NORMAL_USER_ID: TOKEN_USERS.user,
    DOTNET_BASE: `http://localhost:${DOTNET_PORT}`,
    DOTNET_MISSING_ID: 'ffffffffffffffffffffffff'
  });
  writeFileSync(join(out, 'parity-normal-api.log'), r.output);
  const lines = r.stdout.trim().split('\n');
  const count = (p) => lines.filter((l) => l.startsWith(p)).length;
  console.log(lines.filter((l) => !l.startsWith('PASS')).join('\n'));
  check('contract-parity normal-api (express ↔ dotnet)', r.ok, `${count('PASS')} PASS, ${count('KNOWN')} KNOWN, ${count('FAIL')} FAIL → ${join(out, 'parity-normal-api.log')}`);
}

function cleanup() {
  for (const child of children) child.kill('SIGTERM');
  if (!keep) run('docker', ['rm', '-f', MONGO]);
}

try {
  const api = await loadBundle();
  if (await expressHost(api)) {
    if (skipBuild || buildExpress()) {
      if (await startHosts()) parity();
    }
  }
} catch (error) {
  check('unexpected error', false, error.stack ?? String(error));
} finally {
  cleanup();
}
console.log(failed ? `\n${failed} FAIL` : '\nall PASS');
process.exit(failed ? 1 : 0);
