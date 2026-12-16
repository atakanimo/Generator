import fs from 'fs';
import path from 'path';
import { logDir } from '@core/logging/daily-log-file-path';

/** Admin log okuma (docs/backend/logging.md §7). Kaynak yalnız `{LOG_DIR}/app|jobs/YYYY-MM-DD.jsonl`. */
export const ADMIN_LOG_CATEGORIES = ['app', 'jobs'] as const;
export type AdminLogCategory = (typeof ADMIN_LOG_CATEGORIES)[number];

export const ADMIN_LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;

export const ADMIN_LOGS_DEFAULT_LIMIT = 100;
export const ADMIN_LOGS_MAX_LIMIT = 500;

const DATE_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

export type AdminLogsQuery = {
  category: AdminLogCategory;
  date: string;
  page?: number;
  limit?: number;
  level?: string;
  event?: string;
  q?: string;
};

export type AdminLogsPage = {
  items: Record<string, unknown>[];
  total: number;
  currentPage: number;
  currentLimit: number;
};

/** `YYYY-MM-DD` ve takvimde var olan bir gün. */
export function isLogDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function logCategoryDir(category: AdminLogCategory): string {
  return path.join(logDir(), category);
}

/** Dosyası olan günler, yeniden eskiye. Klasör yoksa boş. */
export function listLogDates(category: AdminLogCategory): string[] {
  const dir = logCategoryDir(category);
  if (!fs.existsSync(dir)) return [];
  const dates: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    const match = DATE_FILE.exec(name);
    if (match && isLogDate(match[1])) dates.push(match[1]);
  }
  return dates.sort().reverse();
}

/** Dosyanın satırları dosyadaki haliyle; bozuk satır atlanır, dosya yoksa boş. */
export function readLogRecords(category: AdminLogCategory, date: string): Record<string, unknown>[] {
  const file = path.join(logCategoryDir(category), `${date}.jsonl`);
  let content: string;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const records: Record<string, unknown>[] = [];
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) records.push(parsed as Record<string, unknown>);
    } catch {
      // bozuk satır
    }
  }
  return records;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.toLowerCase() : '');

/** `level` tam eşleşme; `event` ve `q` harf duyarsız içerir (`q`: `message` ve `url`). En yeni önce. */
export function filterLogRecords(records: Record<string, unknown>[], query: Pick<AdminLogsQuery, 'level' | 'event' | 'q'>): Record<string, unknown>[] {
  const event = query.event?.toLowerCase();
  const q = query.q?.toLowerCase();
  const out = records.filter(
    record =>
      (!query.level || record.level === query.level) &&
      (!event || text(record.event).includes(event)) &&
      (!q || text(record.message).includes(q) || text(record.url).includes(q))
  );
  return out.reverse();
}

export function queryLogs(query: AdminLogsQuery): AdminLogsPage {
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const limit = Math.min(ADMIN_LOGS_MAX_LIMIT, Math.max(1, Math.floor(query.limit ?? ADMIN_LOGS_DEFAULT_LIMIT)));
  const all = filterLogRecords(readLogRecords(query.category, query.date), query);
  const start = (page - 1) * limit;
  return { items: all.slice(start, start + limit), total: all.length, currentPage: page, currentLimit: limit };
}
