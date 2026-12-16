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

/** Cutover öncesi legacy path — yalnızca okuma fallback. */
export function getLegacyDailyAppLogFilePathFor(date: Date): string {
  return path.join(process.cwd(), 'system', 'logs', 'app', `${getLocalDateKeyFor(date)}.jsonl`);
}

export function getLegacyDailyJobLogFilePathFor(date: Date): string {
  return path.join(process.cwd(), 'system', 'logs', 'jobs', `${getLocalDateKeyFor(date)}.jsonl`);
}

/**
 * Okuma için: yeni path varsa onu, yoksa legacy `system/logs` dosyasını döner.
 * Yazma her zaman `getDaily*LogFilePathFor` kullanmalı.
 */
export function resolveReadableDailyAppLogFilePathFor(date: Date): string | null {
  const primary = getDailyAppLogFilePathFor(date);
  if (fs.existsSync(primary)) return primary;
  const legacy = getLegacyDailyAppLogFilePathFor(date);
  if (fs.existsSync(legacy)) return legacy;
  return null;
}

export function resolveReadableDailyJobLogFilePathFor(date: Date): string | null {
  const primary = getDailyJobLogFilePathFor(date);
  if (fs.existsSync(primary)) return primary;
  const legacy = getLegacyDailyJobLogFilePathFor(date);
  if (fs.existsSync(legacy)) return legacy;
  return null;
}

export function getAppLogsDirs(): string[] {
  return [path.join(logDir(), 'app'), path.join(process.cwd(), 'system', 'logs', 'app')];
}

export function getJobLogsDirs(): string[] {
  return [path.join(logDir(), 'jobs'), path.join(process.cwd(), 'system', 'logs', 'jobs')];
}
