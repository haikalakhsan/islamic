import { z } from 'zod';
import { db } from '../db';
import type { Bookmark, Highlight } from '../types/annotations';
import type { Book, BookContent, SearchHistoryItem } from '../types/library';
import type { UserPreferences } from '../types/preferences';
import type { HifzProgress, QuizLog } from '../types/srs';
import { getLocalDateString, nowUtcIso } from '../utils/date';

export const CURRENT_BACKUP_SCHEMA_VERSION = 3;

export interface ExportBackupOptions {
  include_search_history?: boolean;
  include_custom_books?: boolean;
}

const BackupPayloadSchema = z.object({
  schema_version: z.number().int().min(1),
  exported_at: z.string(),
  preferences: z.record(z.string(), z.unknown()),
  hifz_progress: z.array(z.record(z.string(), z.unknown())).default([]),
  quiz_logs: z.array(z.record(z.string(), z.unknown())).default([]),
  bookmarks: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  highlights: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  search_history: z.array(z.record(z.string(), z.unknown())).optional(),
  custom_books: z
    .object({
      books: z.array(z.record(z.string(), z.unknown())).default([]),
      book_contents: z.array(z.record(z.string(), z.unknown())).default([]),
    })
    .optional(),
});

export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

function sanitizePreferencesForExport(prefs: UserPreferences): UserPreferences {
  return {
    ...prefs,
    ai_api_key: null,
  };
}

export async function exportBackupJson(
  prefs: UserPreferences,
  options: ExportBackupOptions = {},
): Promise<void> {
  const includeSearch = options.include_search_history ?? false;
  const includeCustomBooks = options.include_custom_books ?? true;

  const [hifz_progress, quiz_logs, bookmarks, highlights, searchHistory, customBooks] =
    await Promise.all([
      db.hifz_progress.toArray(),
      db.quiz_logs.toArray(),
      db.bookmarks.toArray(),
      db.highlights.toArray(),
      includeSearch ? db.search_history.toArray() : Promise.resolve(undefined),
      includeCustomBooks
        ? db.books.where('is_custom').equals(1).toArray()
        : Promise.resolve([]),
    ]);

  let customContents: BookContent[] = [];
  if (includeCustomBooks && customBooks.length > 0) {
    const ids = customBooks.map((b) => b.book_id);
    customContents = await db.book_contents.where('book_id').anyOf(ids).toArray();
  }

  const payload = {
    schema_version: CURRENT_BACKUP_SCHEMA_VERSION,
    exported_at: nowUtcIso(),
    preferences: sanitizePreferencesForExport(prefs),
    hifz_progress,
    quiz_logs,
    bookmarks,
    highlights,
    ...(includeSearch && searchHistory ? { search_history: searchHistory } : {}),
    ...(includeCustomBooks && customBooks.length > 0
      ? { custom_books: { books: customBooks, book_contents: customContents } }
      : {}),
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
 * Migrasi berurutan untuk cadangan dari schema_version < 3.
 */
export function migrateBackup(raw: BackupPayload): BackupPayload {
  let current = { ...raw };

  if (current.schema_version < 3) {
    const oldPrefs = current.preferences;
    const legacyJuz = Array.isArray(oldPrefs.hifz_scope_juz)
      ? { type: 'juz', ids: oldPrefs.hifz_scope_juz }
      : { type: 'juz', ids: [30] };

    current = {
      ...current,
      schema_version: 3,
      preferences: {
        ...oldPrefs,
        location_mode: oldPrefs.location_mode ?? 'city',
        hifz_scope: oldPrefs.hifz_scope ?? legacyJuz,
        micro_quiz_timing: oldPrefs.micro_quiz_timing ?? 'after',
        theme: oldPrefs.theme ?? 'light',
        arabic_font_scale: oldPrefs.arabic_font_scale ?? 1.0,
        ai_provider: oldPrefs.ai_provider ?? null,
        ai_model: oldPrefs.ai_model ?? null,
        ai_api_key: null,
        onboarding_completed: oldPrefs.onboarding_completed ?? true,
        updated_at: oldPrefs.updated_at ?? current.exported_at,
      },
      hifz_progress: current.hifz_progress.map((p) => ({
        ...p,
        last_applied_pause_id: p.last_applied_pause_id ?? null,
      })),
      bookmarks: current.bookmarks ?? [],
      highlights: current.highlights ?? [],
    };
  }

  return current;
}

/**
 * Validasi Zod, migrasi skema, penghormatan tombstone, dan proteksi ai_api_key lokal.
 */
export async function importBackupJson(file: File): Promise<UserPreferences> {
  const text = await file.text();
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(text);
  } catch {
    throw new Error('Berkas bukan JSON yang valid.');
  }

  const validated = BackupPayloadSchema.safeParse(parsedRaw);
  if (!validated.success) {
    throw new Error('Struktur berkas cadangan tidak valid.');
  }

  if (validated.data.schema_version > CURRENT_BACKUP_SCHEMA_VERSION) {
    throw new Error('Versi skema berkas cadangan lebih baru dari aplikasi ini.');
  }

  const migrated = migrateBackup(validated.data);
  const incomingPrefs = migrated.preferences as unknown as UserPreferences;

  let finalPrefs: UserPreferences = incomingPrefs;

  await db.transaction(
    'rw',
    [
      db.preferences,
      db.hifz_progress,
      db.quiz_logs,
      db.bookmarks,
      db.highlights,
      db.search_history,
      db.books,
      db.book_contents,
    ],
    async () => {
      const existingPrefRow = await db.preferences.get('user_preferences');
      const existingPrefs = existingPrefRow?.value as UserPreferences | undefined;

      // Jangan timpa ai_api_key lokal bila berkas impor bernilai null
      const preservedKey =
        incomingPrefs.ai_api_key !== null && incomingPrefs.ai_api_key !== undefined
          ? incomingPrefs.ai_api_key
          : existingPrefs?.ai_api_key ?? null;

      if (
        !existingPrefs ||
        !existingPrefs.updated_at ||
        incomingPrefs.updated_at >= existingPrefs.updated_at
      ) {
        finalPrefs = { ...incomingPrefs, ai_api_key: preservedKey };
        await db.preferences.put({ key: 'user_preferences', value: finalPrefs });
      } else {
        finalPrefs = existingPrefs;
      }

      for (const rawItem of migrated.hifz_progress) {
        const incoming = rawItem as unknown as HifzProgress;
        const existing = await db.hifz_progress.get(incoming.verse_key);
        if (!existing || incoming.updated_at > existing.updated_at) {
          await db.hifz_progress.put(incoming);
        }
      }

      const existingLogIds = new Set(await db.quiz_logs.toCollection().primaryKeys());
      const newLogs = (migrated.quiz_logs as unknown as QuizLog[]).filter(
        (log) => !existingLogIds.has(log.client_event_id),
      );
      if (newLogs.length > 0) {
        await db.quiz_logs.bulkAdd(newLogs);
      }

      for (const rawBm of migrated.bookmarks) {
        const incoming = rawBm as unknown as Bookmark;
        const existing = await db.bookmarks.get(incoming.id);
        if (!existing || incoming.updated_at > existing.updated_at) {
          await db.bookmarks.put(incoming);
        }
      }

      for (const rawHl of migrated.highlights) {
        const incoming = rawHl as unknown as Highlight;
        const existing = await db.highlights.get(incoming.id);
        if (!existing || incoming.updated_at > existing.updated_at) {
          await db.highlights.put(incoming);
        }
      }

      if (migrated.search_history && migrated.search_history.length > 0) {
        await db.search_history.bulkAdd(migrated.search_history as unknown as SearchHistoryItem[]);
      }

      if (migrated.custom_books) {
        const books = migrated.custom_books.books as unknown as Book[];
        const contents = migrated.custom_books.book_contents as unknown as BookContent[];
        if (books.length > 0) await db.books.bulkPut(books);
        if (contents.length > 0) await db.book_contents.bulkPut(contents);
      }
    },
  );

  return finalPrefs;
}
