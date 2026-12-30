import Dexie, { type Table } from 'dexie';
import type { Surah, Verse, City } from '../types/quran';
import type {
  Book,
  BookContent,
  Bookmark,
  Highlight,
  SearchHistoryItem,
} from '../types/library';
import type {
  HifzProgress,
  QuizLog,
  SyncQueueItem,
  PrayerTimesCache,
  PreferenceRow,
  MetaRow,
} from '../types/srs';

export class HifzAppDatabase extends Dexie {
  surahs!: Table<Surah, number>;
  verses!: Table<Verse, string>;
  cities!: Table<City, string>;
  prayer_times_cache!: Table<PrayerTimesCache, string>;
  hifz_progress!: Table<HifzProgress, string>;
  quiz_logs!: Table<QuizLog, string>;
  sync_queue!: Table<SyncQueueItem, number>;
  preferences!: Table<PreferenceRow, string>;
  meta!: Table<MetaRow, string>;

  // Tabel Revisi v3
  books!: Table<Book, string>;
  book_contents!: Table<BookContent, number>;
  bookmarks!: Table<Bookmark, string>;
  highlights!: Table<Highlight, string>;
  search_history!: Table<SearchHistoryItem, number>;

  constructor() {
    super('hifz_app_local_db');

    this.version(2).stores({
      surahs: 'surah_number, revelation_place',
      verses: 'verse_key, surah_number, ayah_number, juz_number, page_number',
      cities: 'id, name, country_code',
      prayer_times_cache: 'date_local',
      hifz_progress: 'verse_key, status, next_review_date, introduced_date, updated_at',
      quiz_logs: 'client_event_id, verse_key, answered_at, synced',
      sync_queue: '++id, entity_type, entity_id, action, created_at',
      preferences: 'key',
      meta: 'key',
    });

    this.version(3).stores({
      surahs: 'surah_number, revelation_place',
      verses: 'verse_key, surah_number, ayah_number, juz_number, page_number',
      cities: 'id, name, country_code',
      prayer_times_cache: 'date_local',
      hifz_progress: 'verse_key, status, next_review_date, introduced_date, updated_at',
      quiz_logs: 'client_event_id, verse_key, answered_at, synced',
      sync_queue: '++id, entity_type, entity_id, action, created_at',
      preferences: 'key',
      meta: 'key',
      books: 'book_id, category, author, is_downloaded',
      book_contents: '++id, [book_id+page_number], book_id, chapter_title, text_normalized',
      bookmarks: 'id, target_type, target_id, created_at',
      highlights: 'id, target_type, target_id, color, created_at',
      search_history: '++id, query, scope, searched_at',
    });
  }
}

export const db = new HifzAppDatabase();