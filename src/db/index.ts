import { db } from './schema';
import { removeBookFromFts } from '../services/ftsEngine';

export { db };
export { ensureDatabaseSeeded, DEFAULT_PREFERENCES } from './seed';

export interface StorageUsageSummary {
  usageBytes: number;
  quotaBytes: number;
  persisted: boolean;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}

export async function getStorageUsageSummary(): Promise<StorageUsageSummary> {
  const persisted = navigator.storage?.persisted
    ? await navigator.storage.persisted()
    : false;
  if (!navigator.storage?.estimate) {
    return { usageBytes: 0, quotaBytes: 0, persisted };
  }
  const estimate = await navigator.storage.estimate();
  return {
    usageBytes: estimate.usage ?? 0,
    quotaBytes: estimate.quota ?? 0,
    persisted,
  };
}

export async function deleteDownloadedBook(bookId: string): Promise<void> {
  await db.transaction('rw', db.books, db.book_contents, async () => {
    await db.book_contents.where('book_id').equals(bookId).delete();
    await db.books.update(bookId, { is_downloaded: 0 });
  });
  removeBookFromFts(bookId);
}

export async function clearSearchHistory(): Promise<void> {
  await db.search_history.clear();
}

export async function clearAudioCacheForSurah(surahNumber: number): Promise<number> {
  if (!('caches' in window)) return 0;
  const cacheNames = await caches.keys();
  const padded = String(surahNumber).padStart(3, '0');
  let removed = 0;

  for (const name of cacheNames) {
    if (!name.includes('audio')) continue;
    const cache = await caches.open(name);
    const requests = await cache.keys();
    for (const req of requests) {
      if (req.url.includes(`/${padded}`) || req.url.includes(`surah=${surahNumber}`)) {
        const deleted = await cache.delete(req);
        if (deleted) removed += 1;
      }
    }
  }
  return removed;
}
