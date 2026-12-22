import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';

export function useQuran(selectedSurah?: number) {
  const surahs = useLiveQuery(() => db.surahs.orderBy('surah_number').toArray(), []) ?? [];
  const verses =
    useLiveQuery(
      () =>
        selectedSurah
          ? db.verses.where('surah_number').equals(selectedSurah).sortBy('ayah_number')
          : db.verses.toArray(),
      [selectedSurah]
    ) ?? [];
  const progressMap = useLiveQuery(async () => {
    const list = await db.hifz_progress.toArray();
    return new Map(list.map((p) => [p.verse_key, p]));
  }, []);

  return {
    surahs,
    verses,
    progressMap: progressMap ?? new Map(),
  };
}
