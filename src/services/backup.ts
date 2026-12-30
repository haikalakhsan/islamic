import { db, DEFAULT_PREFERENCES } from '../db';
import type { BackupPayload, QuizLog, UserPreferences } from '../types/srs';
import { getLocalDateString } from '../utils/date';

const CURRENT_SCHEMA_VERSION = 3;

export async function exportBackupJson(prefs: UserPreferences): Promise<void> {
  const [hifz_progress, quiz_logs, bookmarks, highlights] = await Promise.all([
    db.hifz_progress.toArray(),
    db.quiz_logs.toArray(),
    db.bookmarks.toArray(),
    db.highlights.toArray(),
  ]);

  // Keamanan BYOK: ai_api_key wajib dikosongkan otomatis saat ekspor JSON
  const safePreferences: UserPreferences = {
    ...prefs,
    ai_api_key: null,
  };

  const payload: BackupPayload = {
    schema_version: CURRENT_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    preferences: safePreferences,
    hifz_progress,
    quiz_logs,
    bookmarks,
    highlights,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hifz-backup-${getLocalDateString(new Date(), prefs.timezone)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Validasi schema_version (mendukung impor v2 & v3) serta merge aman:
 * - Deduplikasi quiz_logs berdasarkan client_event_id
 * - Resolusi konflik hifz_progress, bookmarks, highlights berdasarkan updated_at terbaru
 * - Mempertahankan ai_api_key lokal jika berkas cadangan bernilai null
 */
export async function importBackupJson(file: File): Promise<UserPreferences> {
  const text = await file.text();
  const data = JSON.parse(text) as BackupPayload;

  if (
    !data ||
    typeof data.schema_version !== 'number' ||
    data.schema_version > CURRENT_SCHEMA_VERSION
  ) {
    throw new Error('Versi skema berkas cadangan tidak kompatibel.');
  }

  let mergedPrefs: UserPreferences = DEFAULT_PREFERENCES;

  await db.transaction(
    'rw',
    [db.preferences, db.hifz_progress, db.quiz_logs, db.bookmarks, db.highlights],
    async () => {
      const currentRow = await db.preferences.get('user_preferences');
      const currentPrefs = (currentRow?.value as Partial<UserPreferences> | undefined) ?? {};

      mergedPrefs = {
        ...DEFAULT_PREFERENCES,
        ...data.preferences,
        ai_api_key: data.preferences.ai_api_key ?? currentPrefs.ai_api_key ?? null,
      };
      await db.preferences.put({ key: 'user_preferences', value: mergedPrefs });

      for (const incoming of data.hifz_progress) {
        const existing = await db.hifz_progress.get(incoming.verse_key);
        if (!existing || incoming.updated_at > existing.updated_at) {
          await db.hifz_progress.put(incoming);
        }
      }

      const existingLogIds = new Set(await db.quiz_logs.toCollection().primaryKeys());
      const newLogs: QuizLog[] = data.quiz_logs.filter(
        (log) => !existingLogIds.has(log.client_event_id)
      );
      if (newLogs.length > 0) {
        await db.quiz_logs.bulkAdd(newLogs);
      }

      for (const bm of data.bookmarks ?? []) {
        const existing = await db.bookmarks.get(bm.id);
        if (!existing || bm.updated_at > existing.updated_at) {
          await db.bookmarks.put(bm);
        }
      }

      for (const hl of data.highlights ?? []) {
        const existing = await db.highlights.get(hl.id);
        if (!existing || hl.updated_at > existing.updated_at) {
          await db.highlights.put(hl);
        }
      }
    }
  );

  return mergedPrefs;
}