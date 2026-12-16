/** `AUTH_ENDPOINTS` (`GET` ve `refresh` hariç) + `POST /admin/set-password`. Ad `auth.<fn>`. */
export const AUDIT_AUTH_TABLE: readonly { method: string; path: string; action: string }[] = [
  { method: 'POST', path: '/login', action: 'auth.login' },
  { method: 'POST', path: '/logout', action: 'auth.logout' },
  { method: 'POST', path: '/change-password', action: 'auth.changePassword' },
  { method: 'POST', path: '/register', action: 'auth.register' },
  { method: 'POST', path: '/verify-email', action: 'auth.verifyEmail' },
  { method: 'POST', path: '/send-otp', action: 'auth.sendOtp' },
  { method: 'POST', path: '/forgot-password', action: 'auth.forgotPassword' },
  { method: 'POST', path: '/reset-password', action: 'auth.resetPassword' },
  { method: 'POST', path: '/google', action: 'auth.loginWithGoogle' },
  { method: 'POST', path: '/apple', action: 'auth.loginWithApple' },
  { method: 'POST', path: '/set-password', action: 'auth.setPassword' },
  { method: 'DELETE', path: '/account', action: 'auth.deleteAccount' },
  { method: 'POST', path: '/admin/set-password', action: 'auth.adminSetPassword' }
];

const ROUTE_WORDS = new Set(['admin', 'admin-crud', 'actions']);

const camelCase = (part: string): string => part.replace(/[-_.]+(\w)/g, (_, next: string) => next.toUpperCase());

/**
 * Route şablonundan eylem adı: `POST /api/notifications/admin/:id/read-all` → `notifications.readAll`. Parametreler, `/api`,
 * sürüm ve `ROUTE_WORDS` ada girmez; tek parça kalırsa yöntem eklenir (`PUT /api/favorites` → `favorites.put`).
 */
export function routeAction(method: string, route: string): string | undefined {
  const parts = route.split('/').filter(part => part && !part.startsWith(':') && !ROUTE_WORDS.has(part));
  if (parts[0] === 'api') parts.shift();
  if (/^v\d+$/.test(parts[0] ?? '')) parts.shift();
  if (parts.length === 0) return undefined;
  if (parts.length === 1) parts.push(method.toLowerCase());
  return parts.map(camelCase).join('.');
}

export type AuditDecision = { write: false } | { write: true; action: string };

/**
 * Sözleşmedeki sıra. `refresh` tabloda yoktur ve yazılmaz.
 * Testler bu fonksiyonu çağırır; middleware aynı kararı kullanır.
 */
export function decideAuditWrite(input: {
  method: string;
  path: string;
  /** Eşleşen route şablonu (`/api/orders/:id/approve`). */
  route?: string;
  statusCode: number;
  skipped: boolean;
  /** Ucun `setAudit` ile bildirdiği ad. */
  reportedAction?: string;
  /** Ortak CRUD tabanının bildirdiği ad. */
  crudAction?: string;
  userId?: string;
}): AuditDecision {
  const method = input.method.toUpperCase();
  const pathname = input.path.split('?')[0] ?? input.path;
  if (input.statusCode < 200 || input.statusCode >= 300) return { write: false };
  if (input.skipped) return { write: false };
  if (input.reportedAction) return { write: true, action: input.reportedAction };
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { write: false };
  if (method === 'POST' && pathname.endsWith('/auth/refresh')) return { write: false };
  const auth = AUDIT_AUTH_TABLE.find(row => row.method === method && pathname.endsWith(`/auth${row.path}`));
  if (auth) return { write: true, action: auth.action };
  if (method === 'POST' && (pathname.endsWith('/get-all') || pathname.endsWith('/export'))) return { write: false };
  if (input.crudAction) return { write: true, action: input.crudAction };
  if (input.userId) return { write: true, action: routeAction(method, input.route ?? '') ?? `http.${method}` };
  return { write: false };
}
