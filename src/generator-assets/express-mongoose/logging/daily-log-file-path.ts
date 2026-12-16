import fs from 'fs';
import path from 'path';

/** Yerel takvim günü anahtarı (`process.env.TZ` / sistem saatine göre). */
export function getLocalDateKeyFor(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** `LOG_DIR` (varsayılan `logs`). Mutlak yol olduğu gibi, göreli yol çalışma dizinine göre. */
export function logDir(): string {
  const configured = process.env.LOG_DIR?.trim() || 'logs';
  return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
}

/** Yazma yolu: `{LOG_DIR}/app|jobs/YYYY-MM-DD.jsonl`. */
export function getDailyAppLogFilePathFor(date: Date): string {
  return path.join(logDir(), 'app', `${getLocalDateKeyFor(date)}.jsonl`);
}

export function getDailyJobLogFilePathFor(date: Date): string {
  return path.join(logDir(), 'jobs', `${getLocalDateKeyFor(date)}.jsonl`);
}

/** Okuma için: günün dosyası varsa yolu, yoksa `null`. */
export function resolveReadableDailyAppLogFilePathFor(date: Date): string | null {
  const file = getDailyAppLogFilePathFor(date);
  return fs.existsSync(file) ? file : null;
}

export function resolveReadableDailyJobLogFilePathFor(date: Date): string | null {
  const file = getDailyJobLogFilePathFor(date);
  return fs.existsSync(file) ? file : null;
}

export function getAppLogsDirs(): string[] {
  return [path.join(logDir(), 'app')];
}

export function getJobLogsDirs(): string[] {
  return [path.join(logDir(), 'jobs')];
}
