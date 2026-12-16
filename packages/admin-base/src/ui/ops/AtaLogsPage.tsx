import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
  type SxProps,
  type Theme
} from '@mui/material';
import { DataGrid, type GridColDef, type GridPaginationModel } from '@mui/x-data-grid';
import dayjs from 'dayjs';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ATA_LOG_LEVELS, type AtaLogCategory, type AtaLogLevel, type AtaLogQuery, type AtaLogRecord } from '../../data/opsApi.js';
import { useAtaLogDates, useAtaLogs, type AtaOpsSource } from '../../react/opsHooks.js';
import { shortId } from '../format.js';
import { AtaAdminFill, AtaAdminPage } from '../layout/AtaAdminPage.js';
import { ataGridSx, useAtaGridLocaleText } from '../table/gridStyles.js';
import { useAdminTexts } from '../useAdminTexts.js';

const DEFAULT_PAGE_SIZE_OPTIONS = [50, 100, 200, 500];

/** §1 alan sırası; ayrıntıda önce bunlar, sonra satırdaki diğer alanlar, en sonda `meta`. */
const FIELD_ORDER = [
  'ts',
  'level',
  'category',
  'message',
  'service',
  'event',
  'requestId',
  'userId',
  'method',
  'url',
  'statusCode',
  'durationMs',
  'ip',
  'job',
  'correlationId',
  'channel'
];

type LogRow = AtaLogRecord & { __rowId: string };

interface LogFilters {
  level: AtaLogLevel | '';
  event: string;
  q: string;
}

const EMPTY_FILTERS: LogFilters = { level: '', event: '', q: '' };

export interface AtaLogsPageProps extends AtaOpsSource {
  /** Sayfa başlığı; `false` başlığı gizler (sekme içinde). Varsayılan `ataAdmin.logsTitle`. */
  title?: ReactNode | false;
  /** Varsayılan `['app', 'jobs']`; tek kategori verilirse sekme çizilmez. */
  categories?: readonly AtaLogCategory[];
  defaultCategory?: AtaLogCategory;
  /** Varsayılan `[50, 100, 200, 500]` (uç en çok 500). İlk değer başlangıç sayfa boyu. */
  pageSizeOptions?: number[];
  /** Ayrıntı penceresinin alt düğmeleri (ör. IP engelle); Kapat düğmesinden önce çizilir. */
  detailActions?: (row: AtaLogRecord, close: () => void) => ReactNode;
  /** Başlık satırının sağı (ör. projeye özgü bağlantılar). */
  headerActions?: ReactNode;
  sx?: SxProps<Theme>;
}

function levelColor(level: string): 'default' | 'info' | 'warning' | 'error' {
  if (level === 'error' || level === 'fatal') return 'error';
  if (level === 'warn') return 'warning';
  if (level === 'info') return 'info';
  return 'default';
}

function formatTs(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const d = dayjs(value);
  return d.isValid() ? d.format('DD.MM.YYYY HH:mm:ss') : value;
}

function dash(value: unknown): string {
  return value === undefined || value === null || value === '' ? '–' : String(value);
}

function detailEntries(row: AtaLogRecord): [string, unknown][] {
  const extras = Object.keys(row).filter(key => key !== 'meta' && key !== '__rowId' && !FIELD_ORDER.includes(key));
  return [...FIELD_ORDER, ...extras].filter(key => key in row).map(key => [key, row[key]]);
}

function withoutRowId(row: LogRow): AtaLogRecord {
  const { __rowId: _rowId, ...record } = row;
  return record;
}

function copyText(value: string) {
  void navigator.clipboard?.writeText(value).catch(() => undefined);
}

/**
 * Ortak teknik log ekranı (`docs/backend/logging.md` §7): kategori, gün (`/admin/logs/dates`), seviye, event,
 * arama, sunucu sayfalaması ve satır ayrıntısı (tüm alanlar + meta JSON).
 */
export function AtaLogsPage({
  apiBase,
  http,
  title,
  categories = ['app', 'jobs'],
  defaultCategory,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  detailActions,
  headerActions,
  sx
}: AtaLogsPageProps) {
  const { text } = useAdminTexts();
  const source = useMemo(() => ({ apiBase, http }), [apiBase, http]);
  const [category, setCategory] = useState<AtaLogCategory>(defaultCategory ?? categories[0] ?? 'app');
  const [date, setDate] = useState('');
  const [draft, setDraft] = useState<LogFilters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<LogFilters>(EMPTY_FILTERS);
  const [pagination, setPagination] = useState<GridPaginationModel>({ page: 0, pageSize: pageSizeOptions[0] ?? 100 });
  const [selected, setSelected] = useState<LogRow | null>(null);

  const dates = useAtaLogDates(category, source);
  const dateList = useMemo(() => dates.data ?? [], [dates.data]);

  // Kategori değişince ya da seçili gün listede yoksa en yeni gün seçilir.
  useEffect(() => {
    if (!dates.isSuccess) return;
    if (!date || !dateList.includes(date)) setDate(dateList[0] ?? '');
  }, [dates.isSuccess, dateList, date]);

  const query: AtaLogQuery = {
    category,
    date,
    page: pagination.page + 1,
    limit: pagination.pageSize,
    level: applied.level || undefined,
    event: applied.event.trim() || undefined,
    q: applied.q.trim() || undefined
  };
  const logs = useAtaLogs(query, source, { enabled: dates.isSuccess && dateList.includes(date) });
  const rows = useMemo<LogRow[]>(
    () => (logs.data?.items ?? []).map((item, index) => ({ ...item, __rowId: `${pagination.page}-${index}-${item.ts}` })),
    [logs.data, pagination.page]
  );
  const localeText = useAtaGridLocaleText(logs.isFetching);

  const firstPage = () => setPagination(prev => ({ ...prev, page: 0 }));
  const apply = () => {
    setApplied(draft);
    firstPage();
  };
  const reset = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    firstPage();
  };
  const changeCategory = (next: AtaLogCategory) => {
    setCategory(next);
    setDate('');
    firstPage();
  };
  const onEnter = (event: { key: string }) => {
    if (event.key === 'Enter') apply();
  };

  const columns = useMemo<GridColDef<LogRow>[]>(() => {
    const cell = (value: unknown, mono = false) => (
      <Typography noWrap variant='body2' sx={{ color: value == null || value === '' ? 'text.disabled' : undefined, ...(mono ? { fontFamily: 'monospace', fontSize: '0.8125rem' } : {}) }}>
        {dash(value)}
      </Typography>
    );
    const base: GridColDef<LogRow>[] = [
      { field: 'ts', headerName: text('logsTime'), width: 170, sortable: false, renderCell: p => cell(formatTs(p.row.ts)) },
      {
        field: 'level',
        headerName: text('logsLevel'),
        width: 96,
        sortable: false,
        renderCell: p => <Chip size='small' variant='outlined' label={p.row.level} color={levelColor(String(p.row.level))} />
      },
      {
        field: 'message',
        headerName: text('logsMessage'),
        flex: 2,
        minWidth: 240,
        sortable: false,
        renderCell: p => (
          <Tooltip title={p.row.message} placement='bottom-start'>
            <Typography noWrap variant='body2'>
              {p.row.message}
            </Typography>
          </Tooltip>
        )
      },
      { field: 'event', headerName: text('logsEvent'), width: 160, sortable: false, renderCell: p => cell(p.row.event) }
    ];
    const httpColumns: GridColDef<LogRow>[] = [
      { field: 'method', headerName: text('logsMethod'), width: 84, sortable: false, renderCell: p => cell(p.row.method) },
      { field: 'statusCode', headerName: text('logsStatus'), width: 80, sortable: false, renderCell: p => cell(p.row.statusCode) },
      {
        field: 'durationMs',
        headerName: text('logsDuration'),
        width: 96,
        sortable: false,
        renderCell: p => cell(p.row.durationMs != null ? `${p.row.durationMs} ms` : null)
      },
      { field: 'url', headerName: text('logsUrl'), flex: 1, minWidth: 200, sortable: false, renderCell: p => cell(p.row.url, true) },
      { field: 'userId', headerName: text('logsUser'), width: 120, sortable: false, renderCell: p => cell(p.row.userId ? shortId(p.row.userId) : null, true) },
      { field: 'ip', headerName: text('logsIp'), width: 130, sortable: false, renderCell: p => cell(p.row.ip, true) }
    ];
    const jobColumns: GridColDef<LogRow>[] = [{ field: 'job', headerName: text('logsJob'), width: 160, sortable: false, renderCell: p => cell(p.row.job) }];
    const tail: GridColDef<LogRow>[] = [
      {
        field: 'requestId',
        headerName: text('logsRequestId'),
        width: 130,
        sortable: false,
        renderCell: p => cell(p.row.requestId ? shortId(p.row.requestId) : p.row.correlationId ? shortId(p.row.correlationId) : null, true)
      }
    ];
    return [...base, ...(category === 'jobs' ? jobColumns : httpColumns), ...tail];
  }, [category, text]);

  const heading = title === undefined ? text('logsTitle') : title;
  const noDates = dates.isSuccess && dateList.length === 0;
  const failed = dates.isError || logs.isError;
  const selectedRecord = selected ? withoutRowId(selected) : null;

  return (
    <AtaAdminPage sx={sx}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ flexShrink: 0, alignItems: { sm: 'center' } }}>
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
          <Typography sx={{ fontSize: '0.875rem', color: 'text.secondary' }}>{text('total', { count: logs.data?.total ?? 0 })}</Typography>
        </Box>
        {headerActions}
      </Stack>

      {categories.length > 1 ? (
        <Tabs value={category} onChange={(_, next: AtaLogCategory) => changeCategory(next)} sx={{ flexShrink: 0, minHeight: 40 }} aria-label={text('logsCategory')}>
          {categories.map(item => (
            <Tab key={item} value={item} label={item === 'app' ? text('logsCategoryApp') : text('logsCategoryJobs')} sx={{ minHeight: 40, textTransform: 'none' }} />
          ))}
        </Tabs>
      ) : null}

      <Box
        sx={{
          flexShrink: 0,
          display: 'grid',
          gap: 1.5,
          alignItems: 'center',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', md: '170px 150px minmax(0, 1fr) minmax(0, 1.5fr) auto' }
        }}
      >
        <TextField
          select
          size='small'
          label={text('logsDate')}
          value={dateList.includes(date) ? date : ''}
          onChange={event => {
            setDate(event.target.value);
            firstPage();
          }}
          disabled={dateList.length === 0}
        >
          {dateList.map(item => (
            <MenuItem key={item} value={item}>
              {item}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size='small'
          label={text('logsLevel')}
          value={draft.level}
          onChange={event => {
            const level = event.target.value as AtaLogLevel | '';
            setDraft(prev => ({ ...prev, level }));
            setApplied(prev => ({ ...prev, level }));
            firstPage();
          }}
        >
          <MenuItem value=''>{text('all')}</MenuItem>
          {ATA_LOG_LEVELS.map(level => (
            <MenuItem key={level} value={level}>
              {level}
            </MenuItem>
          ))}
        </TextField>
        <TextField size='small' label={text('logsEvent')} value={draft.event} onChange={event => setDraft(prev => ({ ...prev, event: event.target.value }))} onKeyDown={onEnter} />
        <TextField size='small' label={text('logsSearch')} value={draft.q} onChange={event => setDraft(prev => ({ ...prev, q: event.target.value }))} onKeyDown={onEnter} />
        <Stack direction='row' spacing={1}>
          <Button variant='outlined' startIcon={<SearchOutlinedIcon />} onClick={apply}>
            {text('apply')}
          </Button>
          <Button variant='text' onClick={reset}>
            {text('reset')}
          </Button>
        </Stack>
      </Box>

      {noDates ? (
        <Alert severity='info' sx={{ flexShrink: 0 }}>
          {text('logsNoDates')}
        </Alert>
      ) : null}
      {failed ? (
        <Alert severity='error' sx={{ flexShrink: 0 }}>
          {text('logsLoadFailed')}
        </Alert>
      ) : null}

      <AtaAdminFill>
        <DataGrid<LogRow>
          rows={rows}
          columns={columns}
          getRowId={row => row.__rowId}
          rowCount={logs.data?.total ?? 0}
          paginationMode='server'
          paginationModel={pagination}
          onPaginationModelChange={setPagination}
          pageSizeOptions={pageSizeOptions}
          loading={logs.isFetching || dates.isFetching}
          onRowClick={params => setSelected(params.row)}
          disableRowSelectionOnClick
          disableColumnFilter
          disableColumnSorting
          localeText={localeText}
          sx={{ ...ataGridSx, flex: 1, minHeight: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
        />
      </AtaAdminFill>

      <Dialog open={selected !== null} onClose={() => setSelected(null)} maxWidth='md' fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1.5, fontSize: '1.125rem', fontWeight: 600 }}>
          <Box component='span' sx={{ flex: 1 }}>
            {text('logsDetailTitle')}
          </Box>
          <Tooltip title={text('logsCopyJson')}>
            <IconButton size='small' aria-label={text('logsCopyJson')} onClick={() => copyText(JSON.stringify(selectedRecord, null, 2))}>
              <ContentCopyIcon fontSize='small' />
            </IconButton>
          </Tooltip>
        </DialogTitle>
        <DialogContent dividers>
          {selectedRecord ? (
            <Stack spacing={2}>
              <Box
                component='table'
                sx={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  '& th, & td': { py: 0.75, px: 1, borderBottom: '1px solid', borderColor: 'divider', textAlign: 'left', verticalAlign: 'top', fontSize: '0.8125rem' },
                  '& th': { width: 140, color: 'text.secondary', fontWeight: 600, fontFamily: 'monospace' },
                  '& td': { wordBreak: 'break-word' }
                }}
              >
                <tbody>
                  {detailEntries(selectedRecord).map(([key, value]) => (
                    <tr key={key}>
                      <th>{key}</th>
                      <td>{key === 'ts' ? `${dash(value)} (${formatTs(value)})` : typeof value === 'object' && value !== null ? JSON.stringify(value) : dash(value)}</td>
                    </tr>
                  ))}
                </tbody>
              </Box>
              {selectedRecord.meta != null ? (
                <Box>
                  <Typography variant='subtitle2' sx={{ mb: 1 }}>
                    {text('logsMeta')}
                  </Typography>
                  <Box
                    component='pre'
                    sx={{
                      m: 0,
                      p: 1.5,
                      borderRadius: 1,
                      bgcolor: 'action.hover',
                      overflow: 'auto',
                      maxHeight: '50vh',
                      fontSize: '0.8125rem',
                      fontFamily: 'monospace',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word'
                    }}
                  >
                    {JSON.stringify(selectedRecord.meta, null, 2)}
                  </Box>
                </Box>
              ) : null}
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions>
          {selectedRecord && detailActions ? detailActions(selectedRecord, () => setSelected(null)) : null}
          <Button onClick={() => setSelected(null)}>{text('close')}</Button>
        </DialogActions>
      </Dialog>
    </AtaAdminPage>
  );
}
