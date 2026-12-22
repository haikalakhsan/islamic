import Dexie, { type Table } from 'dexie';
import type { Surah, Verse, City } from '../types/quran';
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
  }
}

export const db = new HifzAppDatabase();
