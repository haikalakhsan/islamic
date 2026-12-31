export type PrayerName = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type AdhanPrayerName = Exclude<PrayerName, 'sunrise'>;
export type ReaderTheme = 'light' | 'sepia' | 'dark';
export type AiProvider = 'gemini' | 'groq';

export interface City {
  id: string;
  name: string;
  region: string;
  country_code: string;
  lat: number;
  lng: number;
  timezone: string;                   // IANA, contoh: "Asia/Jakarta"
}

export interface PrayerTimesCache {
  date_local: string;                 // YYYY-MM-DD
  timezone: string;
  city_id: string | null;
  lat: number;
  lng: number;
  calc_method: 'KEMENAG_RI';
  times_iso: Record<PrayerName, string>;
  computed_at: string;                // ISO UTC
}

export interface SyncQueueItem {
  id?: number;
  entity_type: 'hifz_progress' | 'quiz_log' | 'bookmark' | 'highlight' | 'preferences';
  entity_id: string;
  action: 'upsert' | 'delete';
  created_at: string;                 // ISO UTC
}

export interface MetaEntry {
  key: string;                        // contoh: 'dataset_version', 'fts_index_version'
  value: string;
  updated_at: string;                 // ISO UTC
}

export interface PreferenceRow {
  key: string;
  value: unknown;
}

export interface UserPreferences {
  calc_method: 'KEMENAG_RI';
  timezone: string;
  location_mode: 'gps' | 'city';
  city_id: string | null;
  city_name: string | null;
  lat: number | null;
  lng: number | null;
  prayer_adjustments: Record<PrayerName, number>; // default +2,-2,+2,+2,+2,+2
  adhan_enabled_prayers: AdhanPrayerName[];
  adhan_sound: 'default' | 'adhan_short' | 'silent_vibrate';
  hifz_scope: { type: 'juz' | 'surah'; ids: number[] };
  daily_new_limit: number;            // default 5
  daily_target_questions: number;     // default 5 (rentang 3..5 untuk notifikasi)
  micro_quiz_enabled: boolean;
  micro_quiz_prayers: AdhanPrayerName[];
  micro_quiz_timing: 'before' | 'after';
  micro_quiz_offset_minutes: number;  // min 10 menit
  theme: ReaderTheme;
  arabic_font_scale: number;          // default 1.0
  ai_provider: AiProvider | null;
  ai_model: string | null;            // dikonfigurasi pengguna
  ai_api_key: string | null;          // lokal saja; null saat ekspor JSON
  is_pause_mode: boolean;
  active_pause_session_id: string | null;
  pause_started_date: string | null;
  onboarding_completed: boolean;
  updated_at: string;                 // ISO UTC
}
