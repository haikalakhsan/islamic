import Dexie, { type Table } from 'dexie';
import type { Surah, Verse } from '../types/quran';
import type { HifzProgress, QuizLog } from '../types/srs';
import type { Book, BookContent, SearchHistoryItem } from '../types/library';
import type { Bookmark, Highlight } from '../types/annotations';
import type {
  City,
  MetaEntry,
  PrayerTimesCache,
  PreferenceRow,
  SyncQueueItem,
  UserPreferences,
} from '../types/preferences';

export class HifzAppDatabase extends Dexie {
  surahs!: Table<Surah, number>;
  verses!: Table<Verse, string>;
  cities!: Table<City, string>;
  prayer_times_cache!: Table<PrayerTimesCache, string>;
  hifz_progress!: Table<HifzProgress, string>;
  quiz_logs!: Table<QuizLog, string>;
  sync_queue!: Table<SyncQueueItem, number>;
  preferences!: Table<PreferenceRow, string>;
  meta!: Table<MetaEntry, string>;
  books!: Table<Book, string>;
  book_contents!: Table<BookContent, string>;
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

    // Boolean tidak dapat diindeks di IndexedDB -> gunakan 0 | 1.
    // Kolom teks panjang (text_normalized) TIDAK diindeks di Dexie B-tree;
    // pencarian full-text ditangani oleh ftsEngine (MiniSearch).
    this.version(3)
      .stores({
        surahs: 'surah_number, revelation_place',
        verses: 'verse_key, surah_number, ayah_number, juz_number, page_number',
        cities: 'id, name, country_code',
        prayer_times_cache: 'date_local',
        hifz_progress: 'verse_key, status, next_review_date, introduced_date, updated_at',
        quiz_logs: 'client_event_id, verse_key, answered_at, synced',
        sync_queue: '++id, entity_type, entity_id, action, created_at',
        preferences: 'key',
        meta: 'key',
        books: 'book_id, category, author, is_downloaded, is_custom, last_opened_at',
        book_contents: 'id, [book_id+page_number], book_id, chapter_title',
        bookmarks: 'id, target_type, target_id, updated_at, is_deleted',
        highlights: 'id, target_type, target_id, color, updated_at, is_deleted',
        search_history: '++id, query, scope, searched_at',
      })
      .upgrade(async (tx) => {
        await tx
          .table<HifzProgress, string>('hifz_progress')
          .toCollection()
          .modify((item) => {
            if (item.last_applied_pause_id === undefined) {
              item.last_applied_pause_id = null;
            }
          });

        await tx
          .table<QuizLog, string>('quiz_logs')
          .toCollection()
          .modify((log) => {
            if (log.quality === undefined) {
              log.quality = log.is_correct ? 4 : 1;
            }
          });

        const prefRow = await tx.table<PreferenceRow, string>('preferences').get('user_preferences');
        if (prefRow && typeof prefRow.value === 'object' && prefRow.value !== null) {
          const oldPref = prefRow.value as Record<string, unknown>;
          const legacyScope = Array.isArray(oldPref.hifz_scope_juz)
            ? { type: 'juz' as const, ids: oldPref.hifz_scope_juz as number[] }
            : { type: 'juz' as const, ids: [30] };

          const upgraded: Partial<UserPreferences> = {
            ...(oldPref as Partial<UserPreferences>),
            location_mode: (oldPref.location_mode as 'gps' | 'city') ?? 'city',
            hifz_scope: (oldPref.hifz_scope as UserPreferences['hifz_scope']) ?? legacyScope,
            micro_quiz_timing: (oldPref.micro_quiz_timing as 'before' | 'after') ?? 'after',
            theme: (oldPref.theme as UserPreferences['theme']) ?? 'light',
            arabic_font_scale:
              typeof oldPref.arabic_font_scale === 'number' ? oldPref.arabic_font_scale : 1.0,
            ai_provider: (oldPref.ai_provider as UserPreferences['ai_provider']) ?? null,
            ai_model: (oldPref.ai_model as string | null) ?? null,
            ai_api_key: (oldPref.ai_api_key as string | null) ?? null,
            onboarding_completed: Boolean(oldPref.onboarding_completed),
            updated_at:
              typeof oldPref.updated_at === 'string'
                ? oldPref.updated_at
                : new Date().toISOString(),
          };
          await tx.table<PreferenceRow, string>('preferences').put({
            key: 'user_preferences',
            value: upgraded,
          });
        }
      });
  }
}

export const db = new HifzAppDatabase();
