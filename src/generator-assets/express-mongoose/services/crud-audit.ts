import { AsyncLocalStorage } from 'async_hooks';

/**
 * CRUD tabanı ile işlem kaydı arasındaki bağlantı (docs/backend/logging.md "Eylemi kim bildirir"). Bu dosya her projede
 * vardır, loglama katmanı olmayabilir: taban buraya bildirir, katman `onCrudWrite` ile dinler. Dinleyen yoksa etkisizdir.
 */
export type CrudWrite = { action: string; resource?: string; fields?: string[] };

export type CrudOperation = 'create' | 'update' | 'delete';

let listener: ((write: CrudWrite) => void) | undefined;
const insideCrud = new AsyncLocalStorage<true>();

export function onCrudWrite(listen: (write: CrudWrite) => void): void {
  listener = listen;
}

/**
 * `run` başarılıysa işlemi bildirir. İçinde (hook) başka CRUD çalışırsa o bildirmez: kayıt en dıştaki işlemindir.
 * `name` yoksa (üretilmemiş ya da loglaması kapalı modül) yalnız `run` çalışır.
 */
export async function trackCrud<T extends { isSuccess: boolean }>(
  name: string | undefined,
  operation: CrudOperation,
  run: () => Promise<T>,
  describe: (result: T) => Omit<CrudWrite, 'action'>
): Promise<T> {
  if (!name || !listener || insideCrud.getStore()) return run();
  const result = await insideCrud.run(true, run);
  if (result.isSuccess) listener({ action: `${name}.${operation}`, ...describe(result) });
  return result;
}
