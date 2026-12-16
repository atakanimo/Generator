/**
 * Log maskeleme (docs/backend/logging.md "Maskeleme"); Python `core/logging/sanitize.py` ve .NET `LogSanitizer` aynı kuralı
 * uygular. Anahtar adı (harf duyarsız) bunlardan birini içeriyorsa değer gizlenir; `fcmToken` bu listeden önce ele alınır.
 */
const SENSITIVE_PARTS = [
  'password',
  'passwd',
  'secret',
  'token',
  'otp',
  'apikey',
  'api_key',
  'api-key',
  'privatekey',
  'private_key',
  'authorization',
  'cookie',
  'creditcard',
  'credit_card',
  'cvv',
  'iban'
];

function keyIsSensitive(key: string): boolean {
  const lowered = key.toLowerCase();
  return SENSITIVE_PARTS.some(part => lowered.includes(part));
}

const REDACTED = '[redacted]';
const MAX_DEPTH = 8;
const MAX_ARRAY = 30;
const MAX_STRING = 2000;

function maskEmail(value: string): string {
  const at = value.indexOf('@');
  if (at <= 0) {
    return '[redacted-email]';
  }
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const maskedLocal = local.length <= 1 ? '*' : `${local[0]}***`;
  return `${maskedLocal}@${domain}`;
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) {
    return '[max-depth]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    const slice = value.slice(0, MAX_ARRAY).map(v => sanitizeValue(v, depth + 1));
    if (value.length > MAX_ARRAY) {
      return [...slice, `[+${value.length - MAX_ARRAY} more]`];
    }
    return slice;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const lk = k.toLowerCase();
    if ((lk === 'fcmtokens' || lk === 'fcmtoken') && Array.isArray(v)) {
      out[k] = `[${v.length} fcm tokens]`;
      continue;
    }
    if (lk === 'fcmtoken' && typeof v === 'string') {
      out[k] = '[fcm token]';
      continue;
    }
    if (keyIsSensitive(k)) {
      out[k] = REDACTED;
      continue;
    }
    if (lk === 'email' && typeof v === 'string') {
      out[k] = maskEmail(v);
      continue;
    }
    out[k] = sanitizeValue(v, depth + 1);
  }
  return out;
}

/** Query / body JSON log için güvenli kopya. */
export function sanitizeForLog(value: unknown): unknown {
  return sanitizeValue(value, 0);
}

/** Bozuk yüzde kodlaması (`%zz`) hata fırlatmaz: ham ad kullanılır. */
function decodeKey(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

function hidesUrlParam(key: string): boolean {
  const lowered = key.toLowerCase();
  return lowered === 'code' || lowered === 'state' || keyIsSensitive(key);
}

/** Adı hassas olan route parametresinin (`/rsvp/:token`) yoldaki değerini gizler. */
export function sanitizePath(path: string, params: Record<string, unknown> | undefined): string {
  const secrets = Object.entries(params ?? {})
    .filter(([key, value]) => hidesUrlParam(key) && typeof value === 'string' && value !== '')
    .map(([, value]) => String(value));
  if (secrets.length === 0) return path;
  return path
    .split('/')
    .map(segment => (secrets.includes(segment) || secrets.includes(decodeKey(segment)) ? REDACTED : segment))
    .join('/');
}

/** URL'nin log hâli: hassas sorgu değerleri ve route parametreleri gizli. */
export function sanitizeUrl(url: string, params?: Record<string, unknown>): string {
  const queryAt = url.indexOf('?');
  if (queryAt < 0) return sanitizePath(url, params);
  const query = url
    .slice(queryAt + 1)
    .split('&')
    .filter(part => part.length > 0)
    .map(part => {
      const rawKey = part.split('=', 1)[0] ?? part;
      return hidesUrlParam(decodeKey(rawKey)) ? `${rawKey}=${REDACTED}` : part;
    });
  const path = sanitizePath(url.slice(0, queryAt), params);
  return query.length > 0 ? `${path}?${query.join('&')}` : path;
}
