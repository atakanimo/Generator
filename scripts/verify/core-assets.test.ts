/**
 * Core asset tests (plan 5 P2, P4). Pure asset modules + real mongoose / bson from Varlik360's node_modules.
 * Run: node scripts/verify/test-core-assets.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { extractListPagination, resolveListSort } from '../../src/generator-assets/express-mongoose/pagination/pagination.helper.ts';
import { toWire } from '../../src/generator-assets/express-mongoose/response/wire.ts';
import { resolveCrudProjection, stripHiddenFields } from '../../src/generator-assets/express-mongoose/services/crud-projection.ts';
import { applyAuthScope } from '../../src/generator-assets/express-mongoose/services/crud-scope.ts';
import { toMergePatch } from '../../src/generator-assets/express-mongoose/services/merge-patch.ts';
import { dateOnlyRangeFilter } from '../../src/generator-assets/express-mongoose/filters/filter-query.helper.ts';
import { mapListRows, mapOneRow, runAfterWrite } from '../../src/generator-assets/express-mongoose/services/service-hooks.ts';
import { sanitizeForLog, sanitizePath, sanitizeUrl } from '../../src/generator-assets/express-mongoose/logging/sanitize.ts';
import { auditResourceId, runWithAuditState, setAudit, skipAudit, type AuditState } from '../../src/generator-assets/express-mongoose/audit/audit-context.ts';
import { trackCrud } from '../../src/generator-assets/express-mongoose/services/crud-audit.ts';
import { decideAuditWrite, routeAction } from '../../src/generator-assets/express-mongoose/audit/audit-auth-actions.ts';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isLogDate, listLogDates, queryLogs } from '../../src/generator-assets/express-mongoose/admin-ops/admin-logs.ts';
import { computeTraffic, normalizeTrafficRange, percentile, type HttpLine } from '../../src/generator-assets/express-mongoose/admin-ops/admin-traffic.ts';
import { computeUserMetrics, toProviderCounts } from '../../src/generator-assets/express-mongoose/admin-ops/admin-users.ts';
import { assertLoggingEnv, readSlowRequestMs } from '../../src/generator-assets/express-mongoose/logging/retention.ts';
import { getLocalDateKeyFor } from '../../src/generator-assets/express-mongoose/logging/daily-log-file-path.ts';

const requireFromHost = createRequire(`${process.env.VARLIK360}/package.json`);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mongoose = requireFromHost('mongoose') as typeof import('mongoose');
const { ObjectId, Decimal128 } = mongoose.Types;

const json = (value: unknown) => JSON.parse(JSON.stringify(value));

describe('extractListPagination (K2)', () => {
  it('reads nested filters and pagination', () => {
    const body = { filters: { status: 'active' }, page: 2, limit: 25, sortBy: ' name ', sortOrder: 'asc' };
    assert.deepEqual(extractListPagination(body), {
      filters: { status: 'active' },
      page: 2,
      limit: 25,
      sortBy: 'name',
      sortOrder: 'asc'
    });
  });

  it('flat body keys are not filters anymore (hard switch, G1)', () => {
    assert.deepEqual(extractListPagination({ status: 'active' }).filters, {});
  });

  it('empty / invalid input', () => {
    assert.deepEqual(extractListPagination(undefined), { filters: {} });
    assert.deepEqual(extractListPagination({ filters: ['x'], page: 'a', sortOrder: 'up' }), {
      filters: {},
      page: undefined,
      limit: undefined,
      sortBy: undefined,
      sortOrder: undefined
    });
  });

  it('does not share the caller filters object', () => {
    const filters = { a: 1 };
    const out = extractListPagination({ filters });
    out.filters.b = 2;
    assert.deepEqual(filters, { a: 1 });
  });
});

describe('resolveListSort', () => {
  it('maps id to _id (K1)', () => {
    assert.deepEqual(resolveListSort('id', 'asc', { createdAt: -1, _id: -1 }), { _id: 1 });
  });
  it('keeps other fields and falls back', () => {
    assert.deepEqual(resolveListSort('name', 'desc', { createdAt: -1 }), { name: -1 });
    assert.deepEqual(resolveListSort('  ', 'asc', { createdAt: -1, _id: -1 }), { createdAt: -1, _id: -1 });
  });
});

describe('toWire (K1, K5)', () => {
  const userId = new ObjectId();
  const rowId = new ObjectId();
  const itemId = new ObjectId();

  it('lean document: _id → id, nested populate, subdoc arrays, ObjectId refs, Decimal128, Date, Map', () => {
    const lean = {
      _id: rowId,
      userId: { _id: userId, email: 'a@b.c' },
      symbolTypeId: userId,
      items: [{ _id: itemId, qty: 1 }],
      value: Decimal128.fromString('1234.56'),
      rates: new Map([['USDTRY', 46.6]]),
      createdAt: new Date('2026-10-16T00:00:00.000Z')
    };
    assert.deepEqual(json(toWire(lean)), {
      id: rowId.toString(),
      userId: { id: userId.toString(), email: 'a@b.c' },
      symbolTypeId: userId.toString(),
      items: [{ id: itemId.toString(), qty: 1 }],
      value: '1234.56',
      rates: { USDTRY: 46.6 },
      createdAt: '2026-10-16T00:00:00.000Z'
    });
  });

  it('keeps an existing id and drops _id', () => {
    assert.deepEqual(json(toWire({ _id: rowId, id: 'custom' })), { id: 'custom' });
  });

  it('mongoose document: goes through toJSON (model transforms kept)', () => {
    const schema = new mongoose.Schema(
      {
        email: String,
        password: String,
        value: mongoose.Schema.Types.Decimal128,
        rates: { type: Map, of: Number },
        limits: new mongoose.Schema({ watchList: Number })
      },
      {
        versionKey: false,
        toJSON: {
          transform(_doc, ret) {
            delete (ret as Record<string, unknown>).password;
            return ret;
          }
        }
      }
    );
    const Model = mongoose.models.WireTest ?? mongoose.model('WireTest', schema);
    const doc = new Model({ email: 'a@b.c', password: 'hash', value: '9.90', rates: { EURTRY: 50 }, limits: { watchList: 10 } });
    const wire = json(toWire(doc)) as Record<string, unknown>;
    assert.equal(wire.id, doc._id.toString());
    assert.equal('_id' in wire, false);
    assert.equal('password' in wire, false);
    assert.equal(wire.value, '9.90');
    assert.deepEqual(wire.rates, { EURTRY: 50 });
    assert.equal(typeof (wire.limits as Record<string, unknown>).id, 'string');
    assert.equal((wire.limits as Record<string, unknown>).watchList, 10);
  });

  it('primitives, null and arrays pass through', () => {
    assert.equal(toWire(null), null);
    assert.equal(toWire('x'), 'x');
    assert.deepEqual(toWire([1, { _id: 'a' }]), [1, { id: 'a' }]);
  });
});

describe('crud-projection (G2)', () => {
  const hidden = ['password', 'otpCode'] as const;

  it('resolveCrudProjection', () => {
    assert.equal(resolveCrudProjection(undefined, hidden), '-password -otpCode');
    assert.equal(resolveCrudProjection('email name', hidden), 'email name');
    assert.equal(resolveCrudProjection(undefined, []), undefined);
  });

  it('stripHiddenFields: plain objects and arrays', () => {
    assert.deepEqual(stripHiddenFields({ email: 'a', password: 'h', otpCode: '1' }, hidden), { email: 'a' });
    assert.deepEqual(stripHiddenFields([{ password: 'h', n: 1 }], hidden), [{ n: 1 }]);
  });

  it('stripHiddenFields never mutates a mongoose document', () => {
    const Model = mongoose.models.WireTest ?? mongoose.model('WireTest', new mongoose.Schema({}));
    const doc = new Model({ email: 'a@b.c', password: 'hash' });
    assert.equal(stripHiddenFields(doc, hidden), doc);
    assert.equal(doc.get('password'), 'hash');
  });
});

describe('merge-patch (contract §5 update null rule)', () => {
  it('null → $unset, omitted / undefined → unchanged, values → $set', () => {
    assert.deepEqual(toMergePatch({ name: 'a', description: null, note: undefined, tags: [] }), {
      $set: { name: 'a', tags: [] },
      $unset: { description: '' }
    });
  });

  it('no null → $set only (empty update stays a no-op)', () => {
    assert.deepEqual(toMergePatch({ isShow: false }), { $set: { isShow: false } });
    assert.deepEqual(toMergePatch({}), { $set: {} });
  });
});

describe('crud-scope (§2.1, G5)', () => {
  const uid = new ObjectId();
  const id = new ObjectId();

  it('false / no auth user: filter unchanged (copy)', () => {
    const filter = { name: 'a' };
    const out = applyAuthScope(filter, false, uid);
    assert.deepEqual(out, filter);
    assert.notEqual(out, filter);
    assert.deepEqual(applyAuthScope(filter, true, undefined), filter);
  });

  it('true: userId scope', () => {
    assert.deepEqual(applyAuthScope({ _id: id }, true, uid), { _id: id, userId: uid });
  });

  it("'self': own record, caller _id kept", () => {
    const scoped = applyAuthScope({}, 'self', uid);
    assert.deepEqual(scoped, { $and: [{}, { _id: uid }] });
    // getById / update / delete spread `{ _id: id, ...scoped }`: both conditions must hold.
    const byId = { _id: id, ...scoped } as Record<string, unknown>;
    assert.equal(byId._id, id);
    assert.deepEqual(byId.$and, [{}, { _id: uid }]);
  });
});

describe('dateOnlyRangeFilter (dateFormat: date)', () => {
  it('string bounds, inclusive', () => {
    assert.deepEqual(dateOnlyRangeFilter({ from: '2026-10-01', to: '2026-10-31' }), { $gte: '2026-10-01', $lte: '2026-10-31' });
    assert.deepEqual(dateOnlyRangeFilter('2026-10-22'), { $gte: '2026-10-22', $lte: '2026-10-22' });
  });

  it('ignores values that are not calendar days', () => {
    assert.equal(dateOnlyRangeFilter({ from: '2026-10-01T10:00:00Z' }), undefined);
    assert.equal(dateOnlyRangeFilter(new Date()), undefined);
    assert.equal(dateOnlyRangeFilter(null), undefined);
  });
});

describe('service-hooks (shared hook contract)', () => {
  const ok = <T>(data: T) => ({ isSuccess: true, data, uiMessage: 'ok', errorData: null });

  it('mapListRows: one call with the whole page, item with own `items` untouched elsewhere', async () => {
    let calls = 0;
    const page = ok({ items: [{ a: 1 }, { a: 2 }], total: 2, hasMore: false, currentPage: 1, currentLimit: 50 });
    const out = await mapListRows(page, rows => {
      calls++;
      return rows.map(r => ({ ...r, b: true }));
    });
    assert.equal(calls, 1);
    assert.deepEqual((out.data as { items: unknown[] }).items, [{ a: 1, b: true }, { a: 2, b: true }]);
  });

  it('mapOneRow: a record with its own `items` array is a single row', async () => {
    const out = await mapOneRow(ok({ items: [1, 2], name: 'x' }), rows => rows.map(r => ({ ...r, mapped: true })));
    assert.deepEqual(out.data, { items: [1, 2], name: 'x', mapped: true });
  });

  it('no hook / failed response → unchanged', async () => {
    const failed = { isSuccess: false, data: null, uiMessage: null, errorData: { message: 'x' } };
    assert.equal(await mapListRows(failed, rows => rows), failed);
    const page = ok({ items: [] });
    assert.equal(await mapListRows(page, undefined), page);
  });

  it('runAfterWrite: runs on success, a throw becomes the error response', async () => {
    const seen: unknown[] = [];
    const written = ok({ _id: '1' });
    assert.equal(await runAfterWrite(written, row => void seen.push(row), 'ctx'), written);
    assert.deepEqual(seen, [{ _id: '1' }]);
    const broken = await runAfterWrite(written, () => { throw new Error('boom'); }, 'm.afterCreate');
    assert.equal(broken.isSuccess, false);
    assert.equal(broken.errorData?.message, 'boom');
  });
});


describe('sanitize (logging)', () => {
  it('redacts a key that contains password or token, and keeps the fcm summary', () => {
    const out = sanitizeForLog({ passwordHash: 'secret', resetToken: 'abc', fcmToken: 'xyz', note: 'ok' }) as Record<string, string>;
    assert.equal(out.passwordHash, '[redacted]');
    assert.equal(out.resetToken, '[redacted]');
    assert.equal(out.fcmToken, '[fcm token]');
    assert.equal(out.note, 'ok');
  });

  it('masks email and sanitizes url query values', () => {
    const out = sanitizeForLog({ email: 'ada@example.com' }) as { email: string };
    assert.equal(out.email, 'a***@example.com');
    assert.equal(sanitizeUrl('/api/x?token=abc&page=1&code=9'), '/api/x?token=[redacted]&page=1&code=[redacted]');
  });

  it('keeps a malformed percent encoding instead of throwing (runs in `finish`, a throw would end the process)', () => {
    assert.equal(sanitizeUrl('/api/x?%zz=1&token=abc'), '/api/x?%zz=1&token=[redacted]');
    assert.equal(sanitizePath('/api/%zz/abc', { token: 'abc' }), '/api/%zz/[redacted]');
  });

  it('hides a route parameter with a sensitive name', () => {
    assert.equal(sanitizeUrl('/api/rsvp/abc?page=1', { token: 'abc' }), '/api/rsvp/[redacted]?page=1');
    assert.equal(sanitizeUrl('/api/orders/abc', { id: 'abc' }), '/api/orders/abc');
  });
});

describe('auditResourceId', () => {
  it('prefers id, then _id, as text', () => {
    assert.equal(auditResourceId({ id: 12, _id: 'a' }), '12');
    assert.equal(auditResourceId({ _id: 'abc' }), 'abc');
    assert.equal(auditResourceId({ name: 'x' }), undefined);
  });
});

describe('decideAuditWrite (T1 section 2)', () => {
  const base = { method: 'POST', path: '/api/orders/create', statusCode: 200, skipped: false };
  it('skips non-writes, errors, skipAudit, get-all, export, refresh, and anonymous traffic', () => {
    assert.equal(decideAuditWrite({ ...base, method: 'GET' }).write, false);
    assert.equal(decideAuditWrite({ ...base, statusCode: 400 }).write, false);
    assert.equal(decideAuditWrite({ ...base, statusCode: 401 }).write, false);
    assert.equal(decideAuditWrite({ ...base, statusCode: 403 }).write, false);
    assert.equal(decideAuditWrite({ ...base, statusCode: 404 }).write, false);
    assert.equal(decideAuditWrite({ ...base, skipped: true }).write, false);
    assert.equal(decideAuditWrite({ ...base, path: '/api/orders/get-all', userId: 'u' }).write, false);
    assert.equal(decideAuditWrite({ ...base, path: '/api/orders/export', userId: 'u' }).write, false);
    assert.equal(decideAuditWrite({ ...base, path: '/api/auth/refresh', userId: 'u' }).write, false);
    assert.equal(decideAuditWrite(base).write, false);
  });
  it('writes a reported action, an auth action, or http.METHOD for a signed-in user', () => {
    assert.deepEqual(decideAuditWrite({ ...base, reportedAction: 'orders.create' }), { write: true, action: 'orders.create' });
    assert.deepEqual(decideAuditWrite({ ...base, method: 'GET', reportedAction: 'quotes.overview' }), { write: true, action: 'quotes.overview' });
    assert.equal(decideAuditWrite({ ...base, method: 'GET', reportedAction: 'quotes.overview', statusCode: 404 }).write, false);
    assert.deepEqual(decideAuditWrite({ ...base, path: '/api/auth/login' }), { write: true, action: 'auth.login' });
    const approve = { ...base, path: '/api/orders/1/approve', userId: 'u' };
    assert.deepEqual(decideAuditWrite({ ...approve, route: '/api/orders/:id/approve' }), { write: true, action: 'orders.approve' });
    assert.deepEqual(decideAuditWrite(approve), { write: true, action: 'http.POST' });
    assert.equal(decideAuditWrite({ ...approve, route: '/api/orders/:id/approve', userId: undefined }).write, false);
  });
  it('routeAction names an endpoint from its route template', () => {
    assert.equal(routeAction('POST', '/api/users/device'), 'users.device');
    assert.equal(routeAction('POST', '/api/notifications/admin/:id/actions/read-all'), 'notifications.readAll');
    assert.equal(routeAction('POST', '/api/v1/admin-crud/event_types/rebuild'), 'eventTypes.rebuild');
    assert.equal(routeAction('POST', '/api/symbols/claimMissing'), 'symbols.claimMissing');
    assert.equal(routeAction('PUT', '/api/favorites/:id'), 'favorites.put');
    assert.equal(routeAction('POST', '/api/:id'), undefined);
    assert.equal(routeAction('POST', '/api/users/device/'), 'users.device');
    assert.equal(routeAction('POST', '/api/v1/admin'), undefined);
    assert.equal(routeAction('POST', ''), undefined);
  });
  it('the CRUD base comes after the endpoint and the auth table, and only on writes', () => {
    const crud = { ...base, userId: 'u', crudAction: 'stocks.update' };
    assert.deepEqual(decideAuditWrite(crud), { write: true, action: 'stocks.update' });
    assert.deepEqual(decideAuditWrite({ ...crud, reportedAction: 'orders.approve' }), { write: true, action: 'orders.approve' });
    assert.deepEqual(decideAuditWrite({ ...crud, path: '/api/auth/register' }), { write: true, action: 'auth.register' });
    assert.equal(decideAuditWrite({ ...crud, method: 'GET' }).write, false);
    assert.equal(decideAuditWrite({ ...crud, skipped: true }).write, false);
  });
});

describe('trackCrud (shared CRUD base → audit)', () => {
  const ok = async () => ({ isSuccess: true });
  const inRequest = async (run: () => Promise<unknown>): Promise<AuditState> => {
    const state: AuditState = { skipped: false };
    await runWithAuditState(state, run);
    return state;
  };
  it('reports a successful write with its resource and fields', async () => {
    const state = await inRequest(() => trackCrud('orders', 'update', ok, () => ({ resource: '1', fields: ['title'] })));
    assert.deepEqual(state.crud, { action: 'orders.update', resource: '1', fields: ['title'] });
  });
  it('a failed write and a module without a name report nothing', async () => {
    assert.equal((await inRequest(() => trackCrud('orders', 'create', async () => ({ isSuccess: false }), () => ({})))).crud, undefined);
    assert.equal((await inRequest(() => trackCrud(undefined, 'create', ok, () => ({})))).crud, undefined);
  });
  it('a write inside another is part of the outer one; of two in a row the first stays', async () => {
    const nested = await inRequest(() =>
      trackCrud('orders', 'create', async () => trackCrud('stocks', 'update', ok, () => ({ resource: 's' })), () => ({ resource: 'o' }))
    );
    assert.deepEqual(nested.crud, { action: 'orders.create', resource: 'o' });
    const row = await inRequest(async () => {
      await trackCrud('orders', 'create', ok, () => ({ resource: 'o' }));
      await trackCrud('stocks', 'update', ok, () => ({ resource: 's' }));
    });
    assert.equal(row.crud?.action, 'orders.create');
  });
  it('a named write inside an unnamed one reports (same on the three stacks)', async () => {
    const state = await inRequest(() => trackCrud(undefined, 'create', async () => trackCrud('stocks', 'update', ok, () => ({ resource: 's' })), () => ({})));
    assert.deepEqual(state.crud, { action: 'stocks.update', resource: 's' });
  });
  it('the endpoint keeps its own name whether it speaks before or after the write', async () => {
    for (const before of [true, false]) {
      const state = await inRequest(async () => {
        if (before) setAudit({ action: 'orders.approve' });
        await trackCrud('orders', 'update', ok, () => ({ resource: '1' }));
        if (!before) setAudit({ action: 'orders.approve' });
      });
      assert.equal(state.action, 'orders.approve');
    }
    assert.equal((await inRequest(async () => { await trackCrud('orders', 'update', ok, () => ({})); skipAudit(); })).skipped, true);
  });
  it('outside a request it only runs the write', async () => {
    assert.deepEqual(await trackCrud('orders', 'create', ok, () => ({})), { isSuccess: true });
  });
});

describe('admin logs (logging.md section 7)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-logs-'));
  const previous = process.env.LOG_DIR;
  const line = (record: Record<string, unknown>) => JSON.stringify(record);
  process.env.LOG_DIR = dir;
  mkdirSync(join(dir, 'app'), { recursive: true });
  writeFileSync(join(dir, 'app', '2026-12-01.jsonl'), '');
  writeFileSync(join(dir, 'app', 'notes.txt'), 'x');
  writeFileSync(
    join(dir, 'app', '2026-12-02.jsonl'),
    [
      line({ ts: '2026-12-02T10:00:00.000Z', level: 'info', message: 'GET /api/orders', event: 'http.response', url: '/api/orders?x=1' }),
      '{broken',
      line({ ts: '2026-12-02T10:01:00.000Z', level: 'error', message: 'boom', event: 'audit.write-failed', url: null }),
      line({ ts: '2026-12-02T10:02:00.000Z', level: 'info', message: 'POST /api/Payments', event: 'http.response', url: '/api/payments' }),
      ''
    ].join('\n')
  );

  it('dates: only YYYY-MM-DD.jsonl, newest first; missing folder is an empty list', () => {
    assert.deepEqual(listLogDates('app'), ['2026-12-02', '2026-12-01']);
    assert.deepEqual(listLogDates('jobs'), []);
  });

  it('list: file order reversed, broken line skipped, records as written', () => {
    const page = queryLogs({ category: 'app', date: '2026-12-02' });
    assert.equal(page.total, 3);
    assert.deepEqual(page.items.map(item => item.message), ['POST /api/Payments', 'boom', 'GET /api/orders']);
    assert.equal(page.items[2].url, '/api/orders?x=1');
    assert.deepEqual([page.currentPage, page.currentLimit], [1, 100]);
  });

  it('missing file is an empty page, not an error', () => {
    assert.deepEqual(queryLogs({ category: 'jobs', date: '2026-12-02', page: 2, limit: 10 }), { items: [], total: 0, currentPage: 2, currentLimit: 10 });
  });

  it('level exact; event and q case-insensitive contains; q searches message and url', () => {
    assert.equal(queryLogs({ category: 'app', date: '2026-12-02', level: 'error' }).total, 1);
    assert.equal(queryLogs({ category: 'app', date: '2026-12-02', level: 'err' }).total, 0);
    assert.equal(queryLogs({ category: 'app', date: '2026-12-02', event: 'HTTP.RESP' }).total, 2);
    assert.equal(queryLogs({ category: 'app', date: '2026-12-02', q: 'payments' }).total, 1);
    assert.equal(queryLogs({ category: 'app', date: '2026-12-02', q: 'x=1' }).total, 1);
  });

  it('paging and the 500 cap', () => {
    const page = queryLogs({ category: 'app', date: '2026-12-02', page: 2, limit: 2 });
    assert.deepEqual(page.items.map(item => item.message), ['GET /api/orders']);
    assert.equal(queryLogs({ category: 'app', date: '2026-12-02', limit: 9999 }).currentLimit, 500);
  });

  it('isLogDate rejects impossible days', () => {
    assert.equal(isLogDate('2026-02-28'), true);
    assert.equal(isLogDate('2026-02-30'), false);
    assert.equal(isLogDate('2026-2-3'), false);
  });

  it('cleanup', () => {
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.LOG_DIR;
    else process.env.LOG_DIR = previous;
  });
});

describe('admin traffic (logging.md section 7)', () => {
  const now = new Date(2026, 11, 17, 14, 7, 30);
  const at = (d: Date, statusCode: number, durationMs: number, url = '/api/x?y=1'): HttpLine => ({
    ts: d.toISOString(),
    time: d.getTime(),
    method: 'GET',
    url,
    statusCode,
    durationMs
  });
  const today = getLocalDateKeyFor(now);
  const yesterdayDate = new Date(2026, 11, 16, 23, 0, 0);
  const files: Record<string, HttpLine[]> = {
    [today]: [
      at(new Date(2026, 11, 17, 14, 6, 0), 200, 20),
      at(new Date(2026, 11, 17, 14, 1, 0), 500, 1500, '/api/slow?token=[redacted]'),
      at(new Date(2026, 11, 17, 13, 10, 0), 503, 999),
      at(new Date(2026, 11, 17, 9, 0, 0), 404, 1000)
    ],
    [getLocalDateKeyFor(yesterdayDate)]: [at(yesterdayDate, 200, 5)]
  };
  const read = (key: string) => files[key] ?? [];
  const opts = { now, slowMs: 1000, read };

  it('range falls back to 7d', () => {
    assert.equal(normalizeTrafficRange('5m'), '7d');
    assert.equal(normalizeTrafficRange(undefined), '7d');
    assert.equal(computeTraffic('nope', opts).range, '7d');
  });

  it('1h: 12 five-minute buckets, oldest first, the last holds now', () => {
    const t = computeTraffic('1h', opts);
    assert.equal(t.points.length, 12);
    assert.equal(t.points[11].label, '14:05');
    assert.equal(t.points[0].label, '13:10');
    assert.deepEqual(t.points[11], { label: '14:05', count: 1, errors: 0, slow: 0 });
    assert.deepEqual(t.points[10], { label: '14:00', count: 1, errors: 1, slow: 1 });
    assert.deepEqual(t.points[0], { label: '13:10', count: 1, errors: 1, slow: 0 });
  });

  it('2h: 24 buckets', () => {
    const t = computeTraffic('2h', opts);
    assert.equal(t.points.length, 24);
    assert.equal(t.points[0].label, '12:10');
  });

  it('7d and 1mo: local days, oldest first', () => {
    const week = computeTraffic('7d', opts);
    assert.equal(week.points.length, 7);
    assert.equal(week.points[6].label, today);
    assert.deepEqual(week.points[5], { label: '2026-12-16', count: 1, errors: 0, slow: 0 });
    assert.deepEqual(week.points[6], { label: today, count: 4, errors: 2, slow: 2 });
    assert.equal(computeTraffic('1mo', opts).points.length, 30);
    assert.equal(computeTraffic('1mo', opts).points[0].label, '2026-11-18');
  });

  it('today totals, error rate, p95, threshold and slowest (url without query)', () => {
    const t = computeTraffic('1h', opts);
    assert.deepEqual([t.todayTotal, t.todayErrors, t.todaySlow], [4, 2, 2]);
    assert.equal(t.errorRate, 0.5);
    assert.equal(t.p95Ms, 1500);
    assert.equal(t.slowThresholdMs, 1000);
    assert.deepEqual(t.slowest.map(row => row.durationMs), [1500, 1000, 999, 20]);
    assert.deepEqual(t.slowest[0], { ts: files[today][1].ts, method: 'GET', url: '/api/slow', statusCode: 500, durationMs: 1500 });
  });

  it('no requests: zero rate, null p95, empty slowest', () => {
    const t = computeTraffic('7d', { ...opts, read: () => [] });
    assert.deepEqual([t.todayTotal, t.errorRate, t.p95Ms, t.slowest.length], [0, 0, null, 0]);
  });

  it('slowest keeps ten', () => {
    const many = Array.from({ length: 15 }, (_, i) => at(new Date(2026, 11, 17, 10, i), 200, i));
    const t = computeTraffic('7d', { ...opts, read: key => (key === today ? many : []) });
    assert.equal(t.slowest.length, 10);
    assert.equal(t.slowest[0].durationMs, 14);
  });

  it('percentile is nearest-rank', () => {
    assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95), 95);
    assert.equal(percentile([7], 95), 7);
    assert.equal(percentile([], 95), null);
  });
});

describe('SLOW_REQUEST_MS (logging.md section 4)', () => {
  const previous = process.env.SLOW_REQUEST_MS;
  const restore = () => {
    if (previous === undefined) delete process.env.SLOW_REQUEST_MS;
    else process.env.SLOW_REQUEST_MS = previous;
  };
  it('defaults to 1000, reads a number, rejects invalid at startup', () => {
    delete process.env.SLOW_REQUEST_MS;
    assert.equal(readSlowRequestMs(), 1000);
    process.env.SLOW_REQUEST_MS = '250';
    assert.equal(readSlowRequestMs(), 250);
    for (const bad of ['-1', 'abc', '1.5']) {
      process.env.SLOW_REQUEST_MS = bad;
      assert.throws(() => assertLoggingEnv(), /SLOW_REQUEST_MS/);
    }
    restore();
  });
});

describe('user metrics (logging.md section 7)', () => {
  it('byProvider always has the three keys; unknown providers are not counted', () => {
    assert.deepEqual(toProviderCounts([]), { password: 0, google: 0, apple: 0 });
    assert.deepEqual(
      toProviderCounts([
        { _id: 'password', count: 3 },
        { _id: 'google', count: 2 },
        { _id: 'github', count: 9 },
        { _id: null, count: 1 }
      ]),
      { password: 3, google: 2, apple: 0 }
    );
  });

  it('computeUserMetrics returns counts, byProvider and generatedAt', async () => {
    const now = new Date('2026-12-17T10:00:00.000Z');
    const queries: unknown[] = [];
    (globalThis as Record<string, unknown>).__usersStub = {
      countDocuments: async (query: Record<string, unknown>) => {
        queries.push(query);
        if ('status' in query) return 4;
        if ('emailVerified' in query) return 3;
        if ('createdAt' in query) {
          const since = (query.createdAt as { $gte: Date }).$gte.getTime();
          return now.getTime() - since === 7 * 24 * 60 * 60_000 ? 1 : 2;
        }
        return 5;
      },
      aggregate: async () => [
        { _id: 'password', count: 4 },
        { _id: 'apple', count: 1 }
      ]
    };
    try {
      assert.deepEqual(await computeUserMetrics(now), {
        total: 5,
        active: 4,
        verified: 3,
        new7d: 1,
        new30d: 2,
        byProvider: { password: 4, google: 0, apple: 1 },
        generatedAt: now.toISOString()
      });
      assert.equal(queries.length, 5);
    } finally {
      delete (globalThis as Record<string, unknown>).__usersStub;
    }
  });
});

describe('jsonl-writer (logging.md section 1)', () => {
  it('reopens the day file when its folder is deleted while the stream is open', async () => {
    const previous = process.env.LOG_DIR;
    const dir = mkdtempSync(join(tmpdir(), 'jsonl-writer-'));
    process.env.LOG_DIR = dir;
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    try {
      const { appendLogRecord } = await import('../../src/generator-assets/express-mongoose/logging/jsonl-writer.ts');
      const line = (message: string) =>
        ({ ts: new Date().toISOString(), level: 'info', category: 'app', message }) as Parameters<typeof appendLogRecord>[0];
      const file = join(dir, 'app', `${getLocalDateKeyFor(new Date())}.jsonl`);
      appendLogRecord(line('first'));
      await wait(100);
      assert.match(readFileSync(file, 'utf8'), /first/);
      rmSync(join(dir, 'app'), { recursive: true, force: true });
      await wait(1100);
      appendLogRecord(line('second'));
      await wait(100);
      assert.ok(existsSync(file), 'day file is recreated');
      assert.match(readFileSync(file, 'utf8'), /second/);
    } finally {
      if (previous === undefined) delete process.env.LOG_DIR;
      else process.env.LOG_DIR = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
