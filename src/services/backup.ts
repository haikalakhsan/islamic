import { db } from '../db';
import type { BackupPayload, QuizLog, UserPreferences } from '../types/srs';
import { getLocalDateString } from '../utils/date';

const CURRENT_SCHEMA_VERSION = 2;

export async function exportBackupJson(prefs: UserPreferences): Promise<void> {
  const [hifz_progress, quiz_logs] = await Promise.all([
    db.hifz_progress.toArray(),
    db.quiz_logs.toArray(),
  ]);

  const payload: BackupPayload = {
    schema_version: CURRENT_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    preferences: prefs,
    hifz_progress,
    quiz_logs,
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
 * Validasi schema_version & merge aman:
 * - Deduplikasi quiz_logs berdasarkan client_event_id
 * - Resolusi konflik hifz_progress berdasarkan updated_at terbaru
 */
export async function importBackupJson(file: File): Promise<UserPreferences> {
  const text = await file.text();
  const data = JSON.parse(text) as BackupPayload;

  if (!data || typeof data.schema_version !== 'number' || data.schema_version > CURRENT_SCHEMA_VERSION) {
    throw new Error('Versi skema berkas cadangan tidak kompatibel.');
  }

  await db.transaction('rw', db.preferences, db.hifz_progress, db.quiz_logs, async () => {
    await db.preferences.put({ key: 'user_preferences', value: data.preferences });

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
  });

  return data.preferences;
}
