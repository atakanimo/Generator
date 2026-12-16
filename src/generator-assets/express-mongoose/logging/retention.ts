/** `0` silmez. Boş değilse yalnız `0` veya pozitif tam sayı; değilse açılışta fırlatılır. */
export function readRetentionDays(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`${name} sayı olmalı (0 veya pozitif tam sayı), alınan: ${raw.trim()}`);
  }
  return Number(raw.trim());
}

/** Yavaş istek eşiği (ms, varsayılan 1000); admin trafik metriği okur. Kural retention ile aynı. */
export function readSlowRequestMs(): number {
  return readRetentionDays('SLOW_REQUEST_MS', 1000);
}

/** Hepsi açılışta okunur; geçersiz değer uygulamayı düşürür. */
export function assertLoggingEnv(): void {
  readRetentionDays('LOG_RETENTION_DAYS', 30);
  readRetentionDays('AUDIT_RETENTION_DAYS', 365);
  readSlowRequestMs();
}
