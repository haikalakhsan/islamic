export type HifzStatus = 'new' | 'learning' | 'review' | 'weak';
export type QuizMode = 'mcq' | 'ordering' | 'cloze' | 'audio';
export type QuizQuality = 0 | 1 | 2 | 3 | 4 | 5;

export interface HifzProgress {
  verse_key: string;
  status: HifzStatus;
  ease_factor: number;                // default 2.50, min 1.30
  interval_days: number;              // default 0
  repetitions: number;                // default 0
  lapse_count: number;                // default 0
  introduced_date: string | null;     // YYYY-MM-DD lokal
  last_reviewed_date: string | null;  // YYYY-MM-DD lokal
  next_review_date: string | null;    // YYYY-MM-DD lokal
  last_applied_pause_id: string | null;
  updated_at: string;                 // ISO UTC
}

export interface QuizLog {
  client_event_id: string;            // UUID v4
  verse_key: string;
  mode: QuizMode;
  is_correct: boolean;
  hint_used: boolean;
  is_due_review: boolean;
  quality: QuizQuality;
  response_time_ms: number;
  answered_at: string;                // ISO UTC
  synced: 0 | 1;
}

export interface QuizQuestion {
  targetVerse: import('./quran').Verse;
  promptVerses: import('./quran').Verse[];
  promptHeader: string | null;
  options: import('./quran').Verse[];
  correctVerseKey: string;
}
