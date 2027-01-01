import { useCallback, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { SearchScope } from '../types/library';
import { searchIbarat, syncFtsIndexFromDb, type IbaratSearchHit } from '../services/ftsEngine';
import { nowUtcIso } from '../utils/date';

const MAX_HISTORY_ITEMS = 50;

export function useSearch() {
  const [results, setResults] = useState<IbaratSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const history =
    useLiveQuery(() => db.search_history.orderBy('searched_at').reverse().limit(10).toArray(), []) ??
    [];
  const downloadedBooks =
    useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];

  const runSearch = useCallback(async (rawQuery: string, scope: SearchScope = 'all') => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setResults([]);
      setHasSearched(false);
      setError(null);
      return;
    }
    if (trimmed.length < 2) {
      setError('Masukkan minimal 2 karakter untuk mencari ibarat atau ayat.');
      setResults([]);
      setHasSearched(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      let res = searchIbarat(trimmed, { scope, limit: 30 });
      if (res.total === 0) {
        await syncFtsIndexFromDb();
        res = searchIbarat(trimmed, { scope, limit: 30 });
      }
      setResults(res.hits);
      setHasSearched(true);

      await db.search_history.add({
        query: trimmed,
        scope,
        searched_at: nowUtcIso(),
      });
      const count = await db.search_history.count();
      if (count > MAX_HISTORY_ITEMS) {
        const oldest = await db.search_history
          .orderBy('searched_at')
          .limit(count - MAX_HISTORY_ITEMS)
          .primaryKeys();
        await db.search_history.bulkDelete(oldest);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    results,
    loading,
    error,
    hasSearched,
    history,
    downloadedBooks,
    runSearch,
  };
}
