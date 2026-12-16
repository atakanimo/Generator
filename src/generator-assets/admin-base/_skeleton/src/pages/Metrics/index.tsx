import React from 'react';
import { AtaOpsMetrics } from '@atakanimo/ata-admin-base';

/**
 * Operasyon metrikleri (`{api}/admin/metrics/traffic`, `/users`): trafik, hata oranı, p95, en yavaş istekler, kullanıcı sayıları.
 * Projeye özgü kartlar: `cards` (üst şerit) ya da `children` (altta), kendi sorgularını yenilemek için `onRefresh`.
 */
const Metrics: React.FC = () => <AtaOpsMetrics />;

export default Metrics;
