import fs from 'fs';
import path from 'path';
import type { LogCategory, LogRecord } from './log-record';
import { getDailyAppLogFilePathFor, getDailyJobLogFilePathFor, getLocalDateKeyFor } from './daily-log-file-path';
import { readRetentionDays } from './retention';

type ActiveStream = {
  dateKey: string;
  stream: fs.WriteStream;
};

const activeByCategory = new Map<LogCategory, ActiveStream>();
const DATE_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
let writeErrorReported = false;

function getFilePathFor(category: LogCategory, date: Date): string {
  return category === 'job' ? getDailyJobLogFilePathFor(date) : getDailyAppLogFilePathFor(date);
}

function reportWriteError(error: unknown): void {
  if (writeErrorReported) return;
  writeErrorReported = true;
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`log dosyasına yazılamadı: ${message}\n`);
}

/** Açılışta ve gün değişiminde `{LOG_DIR}/{app|jobs}` altındaki eski `YYYY-MM-DD.jsonl` dosyalarını siler. */
export function pruneOldLogFiles(now = new Date()): void {
  const days = readRetentionDays('LOG_RETENTION_DAYS', 30);
  if (days === 0) return;
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffKey = getLocalDateKeyFor(cutoff);
  for (const category of ['app', 'job'] as const) {
    const dir = path.dirname(getFilePathFor(category, now));
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const match = DATE_FILE.exec(name);
      if (!match || match[1] >= cutoffKey) continue;
      try {
        fs.rmSync(path.join(dir, name), { force: true });
      } catch (error) {
        reportWriteError(error);
      }
    }
  }
}

function ensureStream(category: LogCategory, date: Date): fs.WriteStream | null {
  try {
    const dateKey = getLocalDateKeyFor(date);
    const current = activeByCategory.get(category);
    if (current && current.dateKey === dateKey) return current.stream;
    if (current) current.stream.end();
    pruneOldLogFiles(date);
    const filePath = getFilePathFor(category, date);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const stream = fs.createWriteStream(filePath, { flags: 'a' });
    stream.on('error', error => {
      reportWriteError(error);
      // Hatalı akış kapanır; sonraki satır dosyayı yeniden açmayı dener.
      if (activeByCategory.get(category)?.stream === stream) activeByCategory.delete(category);
    });
    activeByCategory.set(category, { dateKey, stream });
    return stream;
  } catch (error) {
    reportWriteError(error);
    return null;
  }
}

export function appendLogRecord(record: LogRecord): void {
  const parsed = new Date(record.ts);
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const stream = ensureStream(record.category, date);
  if (!stream) return;
  stream.write(`${JSON.stringify(record)}\n`);
}

try {
  pruneOldLogFiles();
} catch (error) {
  reportWriteError(error);
}
