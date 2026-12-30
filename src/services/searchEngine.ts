import { db } from '../db';
import type { SearchResultItem } from '../types/library';
import { normalizeArabic } from '../utils/arabic';

const ARABIC_REGEX = /[\u0600-\u06FF]/;

const STOP_WORDS = new Set<string>([
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'pada', 'dengan',
  'adalah', 'atau', 'juga', 'dalam', 'akan', 'tentang', 'apa', 'apakah',
  'bagaimana', 'mengapa', 'kenapa', 'siapa', 'kapan', 'mana', 'bisa', 'dapat',
  'seperti', 'oleh', 'sebagai', 'karena', 'agar', 'supaya', 'tidak', 'bukan',
  'ada', 'jadi', 'lebih', 'sangat', 'nya', 'lah', 'kah', 'imam', 'kata', 'tolong',
  'jelaskan', 'sebutkan', 'cari', 'carikan', 'kitab', 'ayat',
]);

export function extractSearchKeywords(rawQuery: string): string[] {
  const cleaned = rawQuery.trim();
  if (!cleaned) return [];

  if (ARABIC_REGEX.test(cleaned)) {
    const normalized = normalizeArabic(cleaned);
    return normalized.split(/\s+/).filter((token) => token.length >= 2);
  }

  const latinTokens = cleaned
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));

  if (latinTokens.length > 0) return Array.from(new Set(latinTokens));

  return cleaned
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function computeScore(
  textNormalized: string,
  translationLower: string,
  chapterLower: string,
  rawQueryNorm: string,
  keywords: string[]
): number {
  let score = 0;

  if (rawQueryNorm.length >= 3) {
    if (textNormalized.includes(rawQueryNorm)) score += 6;
    if (translationLower.includes(rawQueryNorm)) score += 6;
    if (chapterLower.includes(rawQueryNorm)) score += 4;
  }

  for (const kw of keywords) {
    if (ARABIC_REGEX.test(kw)) {
      if (textNormalized.includes(kw)) score += 3;
    } else {
      if (translationLower.includes(kw)) score += 2;
      if (chapterLower.includes(kw)) score += 2;
    }
  }

  return score;
}

export async function searchIbarat(
  query: string,
  scope: string,
  saveHistory = true
): Promise<SearchResultItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const isArabic = ARABIC_REGEX.test(trimmed);
  const rawQueryNorm = isArabic ? normalizeArabic(trimmed) : trimmed.toLowerCase();
  const keywords = extractSearchKeywords(trimmed);

  const results: SearchResultItem[] = [];

  if (scope === 'all' || scope === 'quran') {
    const [surahs, verses] = await Promise.all([db.surahs.toArray(), db.verses.toArray()]);
    const surahMap = new Map(surahs.map((s) => [s.surah_number, s]));

    for (const v of verses) {
      const surah = surahMap.get(v.surah_number);
      const chapterLabel = surah ? `${surah.name_simple} ${surah.name_indonesian}` : '';
      const score = computeScore(
        v.text_normalized,
        v.translation_id.toLowerCase(),
        chapterLabel.toLowerCase(),
        rawQueryNorm,
        keywords
      );
      if (score > 0) {
        results.push({
          id: `quran:${v.verse_key}`,
          target_type: 'quran',
          target_id: v.verse_key,
          title: `QS. ${surah?.name_simple ?? v.surah_number}: ${v.ayah_number}`,
          subtitle: `Hal. ${v.page_number} · Juz ${v.juz_number}`,
          text_arabic: v.text_uthmani,
          translation_id: v.translation_id,
          page_number: v.page_number,
          surah_number: v.surah_number,
          score,
        });
      }
    }
  }

  if (scope !== 'quran') {
    const allBooks = await db.books.toArray();
    const bookMap = new Map(allBooks.map((b) => [b.book_id, b]));
    const contents =
      scope === 'all'
        ? await db.book_contents.toArray()
        : await db.book_contents.where('book_id').equals(scope).toArray();

    for (const row of contents) {
      const book = bookMap.get(row.book_id);
      if (scope === 'all' && book && book.is_downloaded === 0) continue;

      const score = computeScore(
        row.text_normalized,
        row.translation_id.toLowerCase(),
        row.chapter_title.toLowerCase(),
        rawQueryNorm,
        keywords
      );
      if (score > 0) {
        results.push({
          id: `book:${row.book_id}:${row.page_number}:${row.id ?? 0}`,
          target_type: 'book',
          target_id: `${row.book_id}:${row.page_number}`,
          title: book?.title ?? row.book_id,
          subtitle: `${row.chapter_title} · Hal. ${row.page_number}`,
          text_arabic: row.text_arabic,
          translation_id: row.translation_id,
          page_number: row.page_number,
          book_id: row.book_id,
          score,
        });
      }
    }
  }

  results.sort((a, b) => b.score - a.score || a.page_number - b.page_number);

  if (saveHistory) {
    await db.search_history.add({
      query: trimmed,
      scope,
      searched_at: new Date().toISOString(),
    });
  }

  return results;
}