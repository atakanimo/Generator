import { readSlowRequestMs } from '@core/logging/retention';
import { getLocalDateKeyFor } from '@core/logging/daily-log-file-path';
import { readLogRecords } from '@core/admin-ops/admin-logs';

/** Trafik metriği (docs/backend/logging.md §7): yalnız `app` dosyasındaki `http.response` satırları. */
export const TRAFFIC_RANGES = ['1h', '2h', '7d', '1mo'] as const;
export type TrafficRange = (typeof TRAFFIC_RANGES)[number];

export type TrafficPoint = { label: string; count: number; errors: number; slow: number };
export type SlowRequest = { ts: string; method: string | null; url: string | null; statusCode: number | null; durationMs: number };

export type TrafficMetrics = {
  range: TrafficRange;
  points: TrafficPoint[];
  todayTotal: number;
  todayErrors: number;
  todaySlow: number;
  errorRate: number;
  p95Ms: number | null;
  slowThresholdMs: number;
  slowest: SlowRequest[];
  generatedAt: string;
};

export type HttpLine = { ts: string; time: number; method: string | null; url: string | null; statusCode: number | null; durationMs: number | null };

const BUCKET_MS = 5 * 60_000;
const SLOWEST_COUNT = 10;

/** Yanlış ya da boş değer `7d`. */
export function normalizeTrafficRange(value: unknown): TrafficRange {
  return typeof value === 'string' && (TRAFFIC_RANGES as readonly string[]).includes(value) ? (value as TrafficRange) : '7d';
}

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Günün `http.response` satırları; `ts` okunamayan satır atlanır. */
export function readHttpLines(dateKey: string): HttpLine[] {
  const out: HttpLine[] = [];
  for (const record of readLogRecords('app', dateKey)) {
    if (record.event !== 'http.response' || typeof record.ts !== 'string') continue;
    const time = Date.parse(record.ts);
    if (Number.isNaN(time)) continue;
    out.push({
      ts: record.ts,
      time,
      method: str(record.method),
      url: str(record.url),
      statusCode: num(record.statusCode),
      durationMs: num(record.durationMs)
    });
  }
  return out;
}

/** Sıralı dizide en yakın sıra yöntemiyle yüzdelik. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

const pad = (n: number) => String(n).padStart(2, '0');
const minuteLabel = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

function tally(lines: HttpLine[], slowMs: number): Omit<TrafficPoint, 'label'> {
  let errors = 0;
  let slow = 0;
  for (const line of lines) {
    if (line.statusCode !== null && line.statusCode >= 500) errors += 1;
    if (line.durationMs !== null && line.durationMs >= slowMs) slow += 1;
  }
  return { count: lines.length, errors, slow };
}

const withoutQuery = (url: string | null) => (url === null ? null : url.split('?')[0]);

/**
 * `read` günün satırlarını verir (test için değiştirilebilir). `1h`: 12, `2h`: 24 adet 5 dakikalık kova; `7d` / `1mo`: 7 / 30 gün.
 * Kovalar eskiden yeniye, son kova şimdiyi içerir. Etiketler yerel saatle.
 */
export function computeTraffic(
  rangeInput: unknown,
  opts: { now?: Date; slowMs?: number; read?: (dateKey: string) => HttpLine[] } = {}
): TrafficMetrics {
  const range = normalizeTrafficRange(rangeInput);
  const now = opts.now ?? new Date();
  const slowMs = opts.slowMs ?? readSlowRequestMs();
  const cache = new Map<string, HttpLine[]>();
  const read = (dateKey: string) => {
    if (!cache.has(dateKey)) cache.set(dateKey, (opts.read ?? readHttpLines)(dateKey));
    return cache.get(dateKey) ?? [];
  };

  const todayKey = getLocalDateKeyFor(now);
  const today = read(todayKey);
  let points: TrafficPoint[];

  if (range === '1h' || range === '2h') {
    const buckets = range === '1h' ? 12 : 24;
    const lastStart = Math.floor(now.getTime() / BUCKET_MS) * BUCKET_MS;
    const firstStart = lastStart - (buckets - 1) * BUCKET_MS;
    const keys = new Set([getLocalDateKeyFor(new Date(firstStart)), todayKey]);
    const lines = [...keys].flatMap(read).filter(line => line.time >= firstStart && line.time < lastStart + BUCKET_MS);
    points = Array.from({ length: buckets }, (_, i) => {
      const start = firstStart + i * BUCKET_MS;
      const inBucket = lines.filter(line => line.time >= start && line.time < start + BUCKET_MS);
      return { label: minuteLabel(new Date(start)), ...tally(inBucket, slowMs) };
    });
  } else {
    const days = range === '1mo' ? 30 : 7;
    points = Array.from({ length: days }, (_, i) => {
      const key = getLocalDateKeyFor(addDays(now, i - (days - 1)));
      return { label: key, ...tally(read(key), slowMs) };
    });
  }

  const todayTally = tally(today, slowMs);
  const durations = today.map(line => line.durationMs).filter((ms): ms is number => ms !== null);
  const slowest = today
    .filter((line): line is HttpLine & { durationMs: number } => line.durationMs !== null)
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, SLOWEST_COUNT)
    .map(line => ({ ts: line.ts, method: line.method, url: withoutQuery(line.url), statusCode: line.statusCode, durationMs: line.durationMs }));

  return {
    range,
    points,
    todayTotal: todayTally.count,
    todayErrors: todayTally.errors,
    todaySlow: todayTally.slow,
    errorRate: todayTally.count === 0 ? 0 : todayTally.errors / todayTally.count,
    p95Ms: percentile(durations, 95),
    slowThresholdMs: slowMs,
    slowest,
    generatedAt: new Date().toISOString()
  };
}
