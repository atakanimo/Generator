import RefreshIcon from '@mui/icons-material/Refresh';
import { Alert, Box, Button, Stack, Typography, type SxProps, type Theme } from '@mui/material';
import dayjs from 'dayjs';
import { useMemo, useState, type ReactNode } from 'react';
import { ATA_TRAFFIC_RANGES, type AtaTrafficRange } from '../../data/opsApi.js';
import { useAtaTrafficMetrics, useAtaUserMetrics, useRefreshAtaOps, type AtaOpsSource } from '../../react/opsHooks.js';
import { AdminDashboard, type DashboardCard, type DashboardGraph, type DashboardTable } from '../dashboard/AdminDashboard.js';
import { AtaAdminPage } from '../layout/AtaAdminPage.js';
import type { AdminTextKey } from '../texts.js';
import { useAdminTexts } from '../useAdminTexts.js';

const RANGE_TEXT: Record<AtaTrafficRange, AdminTextKey> = {
  '1h': 'metricsRange1h',
  '2h': 'metricsRange2h',
  '7d': 'metricsRange7d',
  '1mo': 'metricsRange1mo'
};

export interface AtaOpsMetricsProps extends AtaOpsSource {
  /** Sayfa başlığı; `false` gizler. Varsayılan `ataAdmin.metricsTitle`. */
  title?: ReactNode | false;
  defaultRange?: AtaTrafficRange;
  /** `false`: kullanıcı sayıları bölümü çizilmez (auth'suz proje). */
  showUsers?: boolean;
  /** Bugünkü trafik kartlarının yanına eklenen projeye özgü kartlar. */
  cards?: DashboardCard[];
  /** Yenile düğmesinin yanı. */
  headerActions?: ReactNode;
  /** Yenile: ortak sorgular yenilenir, sonra bu çağrılır (projenin kendi sorguları). */
  onRefresh?: () => void;
  /** Projeye özgü bölümler: ortak metriklerin altında çizilir. */
  children?: ReactNode;
  sx?: SxProps<Theme>;
}

function formatInt(value: number | null | undefined): string {
  return value == null || Number.isNaN(value) ? '—' : value.toLocaleString();
}

function formatPercent(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return `${(value * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
}

function formatMs(value: number | null | undefined): string {
  return value == null || Number.isNaN(value) ? '—' : `${Math.round(value).toLocaleString()} ms`;
}

/** Günlük etiket `YYYY-MM-DD` → `MM-DD` (eksen dar). */
function shortLabel(label: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(label) ? label.slice(5) : label;
}

/**
 * Ortak operasyon metrikleri (`docs/backend/logging.md` §7): trafik grafiği (istek, 5xx, yavaş), bugünkü toplam /
 * hata oranı / p95 / yavaş sayısı, en yavaş 10 istek ve kullanıcı sayıları (sağlayıcı dağılımı dahil). Projeye özgü kartlar `cards` ya da `children`.
 */
export function AtaOpsMetrics({
  apiBase,
  http,
  title,
  defaultRange = '7d',
  showUsers = true,
  cards = [],
  headerActions,
  onRefresh,
  children,
  sx
}: AtaOpsMetricsProps) {
  const { text } = useAdminTexts();
  const source = useMemo(() => ({ apiBase, http }), [apiBase, http]);
  const [range, setRange] = useState<AtaTrafficRange>(defaultRange);
  const traffic = useAtaTrafficMetrics(range, source);
  const users = useAtaUserMetrics(source, { enabled: showUsers });
  const refreshOps = useRefreshAtaOps();
  const data = traffic.data;

  const kpiCards: DashboardCard[] = [
    { id: 'todayTotal', label: text('metricsTodayTotal'), value: formatInt(data?.todayTotal) },
    { id: 'errorRate', label: text('metricsErrorRate'), value: formatPercent(data?.errorRate) },
    { id: 'p95', label: text('metricsP95'), value: formatMs(data?.p95Ms) },
    { id: 'todaySlow', label: text('metricsTodaySlow', { ms: data?.slowThresholdMs ?? '…' }), value: formatInt(data?.todaySlow) },
    ...cards
  ];

  const points = data?.points ?? [];
  const graph: DashboardGraph = {
    id: 'ata-traffic',
    title: text('metricsTraffic'),
    type: 'line',
    fullWidth: true,
    labels: points.map(point => shortLabel(point.label)),
    series: [
      { label: text('metricsRequests'), data: points.map(point => point.count) },
      { label: text('metricsErrors'), data: points.map(point => point.errors) },
      { label: text('metricsSlow'), data: points.map(point => point.slow) }
    ],
    emptyMessage: traffic.isError
      ? text('metricsLoadFailed')
      : data && points.every(point => point.count === 0)
        ? text('metricsNoTraffic')
        : undefined,
    range: {
      value: range,
      onChange: value => setRange(value as AtaTrafficRange),
      options: ATA_TRAFFIC_RANGES.map(item => ({ value: item, label: text(RANGE_TEXT[item]) }))
    }
  };

  const slowest: DashboardTable = {
    id: 'ata-slowest',
    title: text('metricsSlowest'),
    columns: [
      { key: 'ts', label: text('logsTime') },
      { key: 'method', label: text('logsMethod') },
      { key: 'url', label: text('logsUrl') },
      { key: 'statusCode', label: text('logsStatus'), align: 'right' },
      { key: 'durationMs', label: text('logsDuration'), align: 'right' }
    ],
    rows: (data?.slowest ?? []).map(row => ({
      ts: dayjs(row.ts).isValid() ? dayjs(row.ts).format('HH:mm:ss') : row.ts,
      method: row.method,
      url: (
        <Box component='span' sx={{ fontFamily: 'monospace', fontSize: '0.8125rem' }}>
          {row.url}
        </Box>
      ),
      statusCode: row.statusCode,
      durationMs: formatMs(row.durationMs)
    }))
  };

  const userCards: DashboardCard[] = [
    { id: 'usersTotal', label: text('metricsUsersTotal'), value: formatInt(users.data?.total) },
    { id: 'usersActive', label: text('metricsUsersActive'), value: formatInt(users.data?.active) },
    { id: 'usersVerified', label: text('metricsUsersVerified'), value: formatInt(users.data?.verified) },
    { id: 'usersNew7d', label: text('metricsUsersNew7d'), value: formatInt(users.data?.new7d) },
    { id: 'usersNew30d', label: text('metricsUsersNew30d'), value: formatInt(users.data?.new30d) },
    { id: 'usersPassword', label: text('metricsUsersPassword'), value: formatInt(users.data?.byProvider?.password) },
    { id: 'usersGoogle', label: text('metricsUsersGoogle'), value: formatInt(users.data?.byProvider?.google) },
    { id: 'usersApple', label: text('metricsUsersApple'), value: formatInt(users.data?.byProvider?.apple) }
  ];

  const heading = title === undefined ? text('metricsTitle') : title;
  const generatedAt = data?.generatedAt && dayjs(data.generatedAt).isValid() ? dayjs(data.generatedAt).format('DD.MM.YYYY HH:mm:ss') : null;

  return (
    <AtaAdminPage fill={false} sx={[{ gap: 3 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {heading !== false ? (
            typeof heading === 'string' ? (
              <Typography component='h1' sx={{ fontSize: '1.25rem', fontWeight: 600 }}>
                {heading}
              </Typography>
            ) : (
              heading
            )
          ) : null}
          {generatedAt ? <Typography sx={{ fontSize: '0.875rem', color: 'text.secondary' }}>{text('metricsGeneratedAt', { time: generatedAt })}</Typography> : null}
        </Box>
        <Stack direction='row' spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          {headerActions}
          <Button
            variant='outlined'
            startIcon={<RefreshIcon />}
            onClick={() => {
              void refreshOps();
              onRefresh?.();
            }}
          >
            {text('metricsRefresh')}
          </Button>
        </Stack>
      </Stack>

      {traffic.isError ? <Alert severity='error'>{text('metricsLoadFailed')}</Alert> : null}

      <AdminDashboard cards={kpiCards} graphs={[graph]} tables={[slowest]} />

      {showUsers ? (
        <Box>
          <Typography variant='subtitle1' component='h2' sx={{ fontWeight: 650, mb: 1.5 }}>
            {text('metricsUsers')}
          </Typography>
          <AdminDashboard cards={userCards} />
        </Box>
      ) : null}

      {children}
    </AtaAdminPage>
  );
}
