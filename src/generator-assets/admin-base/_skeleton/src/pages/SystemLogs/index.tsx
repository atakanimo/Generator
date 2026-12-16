import React from 'react';
import { AtaLogsPage } from '@atakanimo/ata-admin-base';

/** Teknik loglar (`{api}/admin/logs`): kategori, gün, seviye, event, arama, satır ayrıntısı. API kökü `AtaAdminProvider apiBase`. */
const Logs: React.FC = () => <AtaLogsPage />;

export default Logs;
