import { useCallback, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { RagResponse } from '../types/ai';
import type { SearchScope } from '../types/library';
import type { UserPreferences } from '../types/preferences';
import { syncFtsIndexFromDb } from '../services/ftsEngine';
import { askKitabWithLocalRag } from '../services/ragEngine';

export function useAskAi(prefs: UserPreferences) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RagResponse | null>(null);

  const downloadedBooks =
    useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];

  const ask = useCallback(
    async (question: string, scope: SearchScope = 'all') => {
      const trimmed = question.trim();
      if (!trimmed) return;
      setLoading(true);
      setError(null);
      try {
        await syncFtsIndexFromDb();
        const response = await askKitabWithLocalRag({
          question: trimmed,
          scope,
          provider: prefs.ai_provider,
          model: prefs.ai_model,
          apiKey: prefs.ai_api_key,
        });
        setResult(response);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memproses Tanya Kitab.');
      } finally {
        setLoading(false);
      }
    },
    [prefs.ai_provider, prefs.ai_model, prefs.ai_api_key]
  );

  return {
    loading,
    error,
    result,
    downloadedBooks,
    hasConfig: Boolean(prefs.ai_provider && prefs.ai_model?.trim() && prefs.ai_api_key?.trim()),
    ask,
  };
}
