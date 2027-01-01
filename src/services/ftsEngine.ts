import MiniSearch, { type SearchResult } from 'minisearch';
import { db } from '../db';
import type { AnnotationTargetType } from '../types/annotations';
import type { BookContent, SearchScope } from '../types/library';
import type { Verse } from '../types/quran';
import { isArabicText, normalizeArabic, toImlaSearchText } from '../utils/arabic';
import { normalizeIndonesianText, tokenizeIndonesianQuery } from '../utils/textId';

interface FtsDocument {
  id: string; // prefix unik: quran:<verse_key> | book:<BookContent.id>
  source_id: string;
  target_type: AnnotationTargetType;
  book_id: string; // '' untuk al-quran
  surah_number: number; // 0 untuk kitab
  ayah_number: number; // 0 untuk kitab
  page_number: number;
  chapter_title: string;
  text_normalized: string;
  text_search_imla: string;
  translation_norm: string;
  chapter_norm: string;
  text_arabic: string; // asli bertashkil (display only)
  translation_id: string; // asli (display only)
}

export interface IbaratSearchHit {
  source_id: string;
  target_type: AnnotationTargetType;
  book_id?: string;
  surah_number?: number;
  ayah_number?: number;
  page_number: number;
  chapter_title: string;
  text_arabic: string;
  translation_id: string;
  score: number;
}

export interface SearchIbaratOptions {
  scope?: SearchScope;
  limit?: number;
  minScore?: number;
}

export interface SearchIbaratResult {
  query: string;
  total: number;
  hits: IbaratSearchHit[];
  rejectedReason?: 'EMPTY' | 'TOO_SHORT';
}

function createIndex(): MiniSearch<FtsDocument> {
  return new MiniSearch<FtsDocument>({
    fields: ['chapter_norm', 'text_normalized', 'text_search_imla', 'translation_norm'],
    storeFields: [
      'source_id',
      'target_type',
      'book_id',
      'surah_number',
      'ayah_number',
      'page_number',
      'chapter_title',
      'text_arabic',
      'translation_id',
    ],
    tokenize: (text) => text.split(/\s+/).filter(Boolean),
    processTerm: (term) => term,
  });
}

let searchIndex: MiniSearch<FtsDocument> = createIndex();
const docMap = new Map<string, FtsDocument>();

function verseToDoc(verse: Verse, surahLabel: string): FtsDocument {
  return {
    id: `quran:${verse.verse_key}`,
    source_id: verse.verse_key,
    target_type: 'quran',
    book_id: '',
    surah_number: verse.surah_number,
    ayah_number: verse.ayah_number,
    page_number: verse.page_number,
    chapter_title: surahLabel,
    text_normalized: verse.text_normalized || normalizeArabic(verse.text_uthmani),
    text_search_imla: verse.text_search_imla || toImlaSearchText(verse.text_uthmani),
    translation_norm: normalizeIndonesianText(verse.translation_id),
    chapter_norm: normalizeIndonesianText(surahLabel),
    text_arabic: verse.text_uthmani,
    translation_id: verse.translation_id,
  };
}

function bookContentToDoc(chunk: BookContent): FtsDocument {
  const titleParts = chunk.subchapter_title
    ? `${chunk.chapter_title} ${chunk.subchapter_title}`
    : chunk.chapter_title;
  return {
    id: `book:${chunk.id}`,
    source_id: chunk.id,
    target_type: 'book',
    book_id: chunk.book_id,
    surah_number: 0,
    ayah_number: 0,
    page_number: chunk.page_number,
    chapter_title: titleParts,
    text_normalized: chunk.text_normalized || normalizeArabic(chunk.text_arabic),
    text_search_imla: chunk.text_search_imla || toImlaSearchText(chunk.text_arabic),
    translation_norm: normalizeIndonesianText(chunk.translation_id),
    chapter_norm: normalizeIndonesianText(titleParts),
    text_arabic: chunk.text_arabic,
    translation_id: chunk.translation_id,
  };
}

export function isFtsIndexEmpty(): boolean {
  return docMap.size === 0;
}

export function rebuildFtsIndex(
  verses: ReadonlyArray<{ verse: Verse; surahLabel: string }>,
  bookContents: ReadonlyArray<BookContent>,
): void {
  searchIndex = createIndex();
  docMap.clear();
  const docs: FtsDocument[] = [];
  for (const item of verses) {
    const doc = verseToDoc(item.verse, item.surahLabel);
    docMap.set(doc.id, doc);
    docs.push(doc);
  }
  for (const chunk of bookContents) {
    const doc = bookContentToDoc(chunk);
    docMap.set(doc.id, doc);
    docs.push(doc);
  }
  searchIndex.addAll(docs);
}

export function upsertBookIntoFts(bookContents: ReadonlyArray<BookContent>): void {
  if (bookContents.length === 0) return;
  const bookId = bookContents[0].book_id;
  removeBookFromFts(bookId);
  const docs = bookContents.map(bookContentToDoc);
  for (const doc of docs) {
    docMap.set(doc.id, doc);
  }
  searchIndex.addAll(docs);
}

export function removeBookFromFts(bookId: string): void {
  const prefix = `book:${bookId}:`;
  for (const [id, doc] of docMap.entries()) {
    if (id.startsWith(prefix) || doc.book_id === bookId) {
      if (searchIndex.has(id)) {
        searchIndex.discard(id);
      }
      docMap.delete(id);
    }
  }
}

function buildProcessedQuery(rawQuery: string): string {
  const trimmed = rawQuery.trim();
  if (isArabicText(trimmed)) {
    const norm = normalizeArabic(trimmed);
    const imla = toImlaSearchText(trimmed);
    const combined = new Set([...norm.split(' '), ...imla.split(' ')].filter(Boolean));
    return Array.from(combined).join(' ');
  }
  return tokenizeIndonesianQuery(trimmed, true).join(' ');
}

function mapResultToHit(res: SearchResult): IbaratSearchHit | null {
  const doc = docMap.get(String(res.id));
  if (!doc) return null;
  return {
    source_id: doc.source_id,
    target_type: doc.target_type,
    book_id: doc.book_id || undefined,
    surah_number: doc.surah_number || undefined,
    ayah_number: doc.ayah_number || undefined,
    page_number: doc.page_number,
    chapter_title: doc.chapter_title,
    text_arabic: doc.text_arabic,
    translation_id: doc.translation_id,
    score: res.score,
  };
}

export function searchIbarat(
  rawQuery: string,
  options: SearchIbaratOptions = {},
): SearchIbaratResult {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { query: '', total: 0, hits: [], rejectedReason: 'EMPTY' };
  }
  if (trimmed.length < 2) {
    return { query: trimmed, total: 0, hits: [], rejectedReason: 'TOO_SHORT' };
  }

  const processedQuery = buildProcessedQuery(trimmed);
  if (!processedQuery) {
    return { query: trimmed, total: 0, hits: [], rejectedReason: 'TOO_SHORT' };
  }

  const scope = options.scope ?? 'all';
  const minScore = options.minScore ?? 0;
  const limit = options.limit ?? 30;
  const arabicMode = isArabicText(trimmed);

  const rawResults = searchIndex.search(processedQuery, {
    boost: {
      chapter_norm: 2.5,
      text_normalized: 2.0,
      text_search_imla: 1.8,
      translation_norm: 1.5,
    },
    prefix: true,
    fuzzy: arabicMode ? 0 : 0.2,
    combineWith: 'OR',
    filter: (res) => {
      if (scope === 'all') return true;
      const doc = docMap.get(String(res.id));
      if (!doc) return false;
      if (scope === 'quran') return doc.target_type === 'quran';
      return doc.target_type === 'book' && doc.book_id === scope;
    },
  });

  const allHits: IbaratSearchHit[] = [];
  for (const res of rawResults) {
    if (res.score < minScore) continue;
    const hit = mapResultToHit(res);
    if (hit) allHits.push(hit);
  }

  return {
    query: trimmed,
    total: allHits.length,
    hits: allHits.slice(0, limit),
  };
}

export async function syncFtsIndexFromDb(): Promise<void> {
  const [surahs, verses, bookContents] = await Promise.all([
    db.surahs.toArray(),
    db.verses.toArray(),
    db.book_contents.toArray(),
  ]);
  const surahMap = new Map(
    surahs.map((s) => [s.surah_number, `${s.name_simple} (${s.name_indonesian})`]),
  );
  const verseEntries = verses.map((verse) => ({
    verse,
    surahLabel: surahMap.get(verse.surah_number) ?? `Surat ${verse.surah_number}`,
  }));
  rebuildFtsIndex(verseEntries, bookContents);
}