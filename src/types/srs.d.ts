import type { Verse } from './quran';
import type { AiProvider, Bookmark, Highlight, ReaderTheme } from './library';

export type HifzStatus = 'new' | 'learning' | 'review' | 'weak';
export type QuizMode = 'mcq' | 'ordering' | 'cloze' | 'audio';
export type PrayerName = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type AdhanSound = 'default' | 'adhan_short' | 'silent_vibrate';

export interface HifzProgress {
  verse_key: string;
  status: HifzStatus;
  ease_factor: number; // default 2.50, min 1.30
  interval_days: number;
  repetitions: number;
  lapse_count: number;
  introduced_date: string | null; // YYYY-MM-DD (tanggal lokal)
  next_review_date: string | null; // YYYY-MM-DD (tanggal lokal)
  last_reviewed_date: string | null; // YYYY-MM-DD (tanggal lokal)
  last_applied_pause_id: string | null;
  updated_at: string; // ISO Timestamp
}

export interface QuizLog {
  client_event_id: string; // UUID
  verse_key: string;
  mode: QuizMode;
  is_correct: boolean;
  hint_used: boolean;
  is_due_review: boolean;
  quality: number; // 1, 3, 4, 5
  response_time_ms: number;
  answered_at: string; // ISO Timestamp
  synced: 0 | 1; // Boolean tidak dapat diindeks di IndexedDB
}

export interface SyncQueueItem {
  id?: number;
  entity_type: 'progress' | 'quiz_log' | 'preference';
  entity_id: string;
  action: 'upsert' | 'delete';
  payload: string; // JSON string
  created_at: string;
}

export interface PrayerAdjustments {
  fajr: number;
  sunrise: number;
  dhuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
}

export interface PrayerTimesCache {
  date_local: string; // YYYY-MM-DD
  fajr: string; // HH:mm
  sunrise: string;
  dhuhr: string;
  asr: string;
  maghrib: string;
  isha: string;
  city_id: string;
  calc_method: string;
}

export interface UserPreferences {
  calc_method: 'KEMENAG_RI';
  timezone: string;
  city_id: string;
  city_name: string;
  lat: number;
  lng: number;
  prayer_adjustments: PrayerAdjustments;
  adhan_enabled_prayers: Exclude<PrayerName, 'sunrise'>[];
  adhan_sound: AdhanSound;
  hifz_scope_juz: number[]; // Contoh: [30]
  daily_new_limit: number; // default 5
  daily_target_questions: number; // default 5
  micro_quiz_enabled: boolean;
  micro_quiz_prayers: Exclude<PrayerName, 'sunrise'>[];
  micro_quiz_offset_minutes: number; // >= 10 menit
  is_pause_mode: boolean;
  active_pause_session_id: string | null;
  pause_started_date: string | null;
  theme: ReaderTheme;
  arabic_font_scale: number;
  ai_provider: AiProvider;
  ai_api_key: string | null; // Dikecualikan (null) saat ekspor JSON
  onboarding_completed: boolean;
}

export interface PreferenceRow {
  key: string;
  value: unknown;
}

export interface MetaRow {
  key: string;
  value: string;
}

export interface BackupPayload {
  schema_version: number; // v3
  exported_at: string;
  preferences: UserPreferences;
  hifz_progress: HifzProgress[];
  quiz_logs: QuizLog[];
  bookmarks?: Bookmark[];
  highlights?: Highlight[];
}

export interface QuizQuestion {
  targetVerse: Verse;
  promptVerses: Verse[];
  promptHeader: string | null; // contoh: "Awal surat An-Naba' ..."
  options: Verse[];
  correctVerseKey: string;
}