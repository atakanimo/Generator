import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import {
  ATA_DEFAULT_API_BASE,
  ataGetFromHttp,
  createAtaOpsApi,
  type AtaGet,
  type AtaLogCategory,
  type AtaLogQuery,
  type AtaOpsApi,
  type AtaTrafficRange
} from '../data/opsApi.js';
import type { AtaHttp } from '../data/restProvider.js';
import { useAtaAdmin } from './context.js';

/** Ekran prop'ları: verilmezse `AtaAdminProvider`'ın `apiBase`'i ve `dataProvider.get`'i kullanılır. */
export interface AtaOpsSource {
  /** `{api}`: Express / .NET `/api`, Python `/api/v1`. */
  apiBase?: string;
  /** `dataProvider.get` yoksa (özel provider) host axios'u. */
  http?: AtaHttp;
}

/** Ortak log / metrik sorguları `['ata-admin', '__ops', …]` altında. */
export const opsKeys = {
  all: ['ata-admin', '__ops'] as const,
  logDates: (base: string, category: AtaLogCategory) => ['ata-admin', '__ops', base, 'log-dates', category] as const,
  logs: (base: string, query: AtaLogQuery) => ['ata-admin', '__ops', base, 'logs', query] as const,
  traffic: (base: string, range: AtaTrafficRange) => ['ata-admin', '__ops', base, 'traffic', range] as const,
  users: (base: string) => ['ata-admin', '__ops', base, 'users'] as const
};

const missingGet: AtaGet = () =>
  Promise.reject(new Error('[admin-base] Log / metrik ekranı için dataProvider.get ya da `http` prop\'u gerekli.'));

export function useAtaOpsApi(source: AtaOpsSource = {}): { api: AtaOpsApi; base: string } {
  const { dataProvider, apiBase } = useAtaAdmin();
  const base = (source.apiBase ?? apiBase ?? ATA_DEFAULT_API_BASE).replace(/\/+$/, '');
  const { http } = source;
  const api = useMemo(() => {
    const get: AtaGet = http ? ataGetFromHttp(http) : dataProvider.get ? dataProvider.get.bind(dataProvider) : missingGet;
    return createAtaOpsApi(get, base);
  }, [http, dataProvider, base]);
  return { api, base };
}

export function useAtaLogDates(category: AtaLogCategory, source?: AtaOpsSource) {
  const { api, base } = useAtaOpsApi(source);
  return useQuery({
    queryKey: opsKeys.logDates(base, category),
    queryFn: ({ signal }) => api.logDates(category, { signal, background: true })
  });
}

export function useAtaLogs(query: AtaLogQuery, source?: AtaOpsSource, options?: { enabled?: boolean }) {
  const { api, base } = useAtaOpsApi(source);
  return useQuery({
    queryKey: opsKeys.logs(base, query),
    queryFn: ({ signal }) => api.logs(query, { signal }),
    placeholderData: keepPreviousData,
    enabled: (options?.enabled ?? true) && Boolean(query.date)
  });
}

export function useAtaTrafficMetrics(range: AtaTrafficRange, source?: AtaOpsSource) {
  const { api, base } = useAtaOpsApi(source);
  return useQuery({
    queryKey: opsKeys.traffic(base, range),
    queryFn: ({ signal }) => api.traffic(range, { signal, background: true }),
    placeholderData: keepPreviousData
  });
}

export function useAtaUserMetrics(source?: AtaOpsSource, options?: { enabled?: boolean }) {
  const { api, base } = useAtaOpsApi(source);
  return useQuery({
    queryKey: opsKeys.users(base),
    queryFn: ({ signal }) => api.users({ signal, background: true }),
    enabled: options?.enabled
  });
}

/** Ortak log / metrik sorgularını yeniler. */
export function useRefreshAtaOps() {
  const queryClient = useQueryClient();
  return useCallback(() => queryClient.invalidateQueries({ queryKey: opsKeys.all }), [queryClient]);
}
