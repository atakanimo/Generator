import { Users } from '@modules/users/users.model';

/** Kullanıcı sayısı sağlayıcıya göre; üç anahtar her zaman döner (docs/backend/logging.md §7). */
export type UserProviderCounts = { password: number; google: number; apple: number };

/** Kullanıcı sayıları (docs/backend/logging.md §7), auth sözleşmesindeki alanlardan. */
export type UserMetrics = {
  total: number;
  active: number;
  verified: number;
  new7d: number;
  new30d: number;
  byProvider: UserProviderCounts;
  generatedAt: string;
};

const DAY_MS = 24 * 60 * 60_000;

/** `$group` sonucunu (`{ _id: provider, count }`) sabit anahtarlı sayılara çevirir; bilinmeyen sağlayıcı sayılmaz. */
export function toProviderCounts(rows: ReadonlyArray<{ _id: unknown; count: number }>): UserProviderCounts {
  const counts: UserProviderCounts = { password: 0, google: 0, apple: 0 };
  for (const row of rows) {
    const key = typeof row._id === 'string' ? row._id.toLowerCase() : '';
    if (key === 'password' || key === 'google' || key === 'apple') counts[key] += row.count;
  }
  return counts;
}

export async function computeUserMetrics(now = new Date()): Promise<UserMetrics> {
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const [total, active, verified, new7d, new30d, providerRows] = await Promise.all([
    Users.countDocuments({}),
    Users.countDocuments({ status: 'active' }),
    Users.countDocuments({ emailVerified: true }),
    Users.countDocuments({ createdAt: { $gte: since(7) } }),
    Users.countDocuments({ createdAt: { $gte: since(30) } }),
    Users.aggregate<{ _id: unknown; count: number }>([{ $group: { _id: '$provider', count: { $sum: 1 } } }])
  ]);
  return { total, active, verified, new7d, new30d, byProvider: toProviderCounts(providerRows), generatedAt: now.toISOString() };
}
