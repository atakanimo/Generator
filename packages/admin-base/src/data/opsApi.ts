/**
 * Admin log ve metrik uçları — Generator `docs/backend/logging.md` §7 (satır alanları §1).
 * Üç stack'te aynı yol ve JSON; `{api}` Express / .NET `/api`, Python `/api/v1`.
 */
import type { AxiosRequestConfig } from 'axios';
import type { ApiResponse } from '../contract/api.js';
import type { AtaRequestFlags } from './axiosFlags.js';
import type { RequestOptions } from './dataProvider.js';
import { compactParams, type AtaHttp } from './restProvider.js';

/** Sorgudaki kategori = log klasörü (`{LOG_DIR}/app`, `{LOG_DIR}/jobs`). */
export type AtaLogCategory = 'app' | 'jobs';

export type AtaLogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export const ATA_LOG_LEVELS: readonly AtaLogLevel[] = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'];

/** §1 teknik log satırı. Satırdaki `category` API süreci için `app`, worker için `job`. */
export interface AtaLogRecord {
  ts: string;
  level: AtaLogLevel | string;
  category: 'app' | 'job' | string;
  message: string;
  service?: string | null;
  event?: string | null;
  requestId?: string | null;
  userId?: string | null;
  method?: string | null;
  url?: string | null;
  statusCode?: number | null;
  durationMs?: number | null;
  ip?: string | null;
  job?: string | null;
  correlationId?: string | null;
  channel?: string | null;
  meta?: Record<string, unknown> | null;
  [field: string]: unknown;
}

export interface AtaLogQuery {
  category: AtaLogCategory;
  /** `YYYY-MM-DD`, zorunlu. */
  date: string;
  /** 1 tabanlı. */
  page?: number;
  /** Varsayılan 100, en çok 500. */
  limit?: number;
  level?: AtaLogLevel;
  event?: string;
  /** `message` ve `url`'de, harf duyarsız. */
  q?: string;
}

export interface AtaLogList {
  items: AtaLogRecord[];
  total: number;
  currentPage: number;
  currentLimit: number;
}

export type AtaTrafficRange = '1h' | '2h' | '7d' | '1mo';

export const ATA_TRAFFIC_RANGES: readonly AtaTrafficRange[] = ['1h', '2h', '7d', '1mo'];

export interface AtaTrafficPoint {
  /** Dakikalık `HH:mm`, günlük `YYYY-MM-DD`. */
  label: string;
  count: number;
  /** `statusCode >= 500`. */
  errors: number;
  /** `durationMs >= slowThresholdMs`. */
  slow: number;
}

export interface AtaSlowRequest {
  ts: string;
  method: string;
  /** Sorgusuz. */
  url: string;
  statusCode: number;
  durationMs: number;
}

export interface AtaTrafficMetrics {
  range: AtaTrafficRange;
  points: AtaTrafficPoint[];
  todayTotal: number;
  todayErrors: number;
  todaySlow: number;
  /** 0–1. */
  errorRate: number;
  p95Ms: number | null;
  slowThresholdMs: number;
  slowest: AtaSlowRequest[];
  generatedAt: string;
}

/** Sağlayıcıya göre kullanıcı sayısı (`provider` alanı); üç anahtar her zaman döner. */
export interface AtaUserProviderCounts {
  password: number;
  google: number;
  apple: number;
}

export interface AtaUserMetrics {
  total: number;
  active: number;
  verified: number;
  new7d: number;
  new30d: number;
  byProvider: AtaUserProviderCounts;
  generatedAt: string;
}

/** `GET url?params` → zarfın `data`'sı. */
export type AtaGet = <T>(url: string, params?: Record<string, unknown>, opts?: RequestOptions) => Promise<T>;

export interface AtaOpsApi {
  logDates(category: AtaLogCategory, opts?: RequestOptions): Promise<string[]>;
  logs(query: AtaLogQuery, opts?: RequestOptions): Promise<AtaLogList>;
  traffic(range: AtaTrafficRange, opts?: RequestOptions): Promise<AtaTrafficMetrics>;
  users(opts?: RequestOptions): Promise<AtaUserMetrics>;
}

export const ATA_DEFAULT_API_BASE = '/api';

/** Host axios'undan `AtaGet`: istek `LocalResponse` zarfı döndürür (restProvider ile aynı kural). */
export function ataGetFromHttp(http: AtaHttp): AtaGet {
  return async <T>(url: string, params?: Record<string, unknown>, opts?: RequestOptions) => {
    const config: AxiosRequestConfig & AtaRequestFlags = {
      method: 'GET',
      url,
      params: compactParams(params),
      signal: opts?.signal,
      skipSuccessToast: true,
      skipLoading: opts?.background === true
    };
    const res = (await http.request(config)) as ApiResponse<T>;
    if (!res || res.isSuccess !== true) throw res;
    return res.data as T;
  };
}

export function createAtaOpsApi(get: AtaGet, apiBase: string = ATA_DEFAULT_API_BASE): AtaOpsApi {
  const base = apiBase.replace(/\/+$/, '');
  return {
    logDates: (category, opts) => get<string[]>(`${base}/admin/logs/dates`, { category }, opts),
    logs: (query, opts) => get<AtaLogList>(`${base}/admin/logs`, { ...query }, opts),
    traffic: (range, opts) => get<AtaTrafficMetrics>(`${base}/admin/metrics/traffic`, { range }, opts),
    users: opts => get<AtaUserMetrics>(`${base}/admin/metrics/users`, undefined, opts)
  };
}
