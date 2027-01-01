import { z } from 'zod';
import { db, DEFAULT_PREFERENCES } from '../db';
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

const HifzProgressRecordSchema = z.looseObject({
  verse_key: z.string().min(1),
});

const QuizLogRecordSchema = z.looseObject({
  client_event_id: z.string().min(1),
  verse_key: z.string().min(1),
});

const AnnotationRecordSchema = z.looseObject({
  id: z.string().min(1),
  target_type: z.enum(['quran', 'book']),
  target_id: z.string().min(1),
});

const BookRecordSchema = z.looseObject({
  book_id: z.string().min(1),
});

const BookContentRecordSchema = z.looseObject({
  id: z.string().min(1),
  book_id: z.string().min(1),
});

const SearchHistoryRecordSchema = z.looseObject({
  query: z.string().min(1),
});

const BackupPayloadSchema = z.object({
  schema_version: z.number().int().min(1),
  exported_at: z.string(),
  preferences: z.record(z.string(), z.unknown()),
  hifz_progress: z.array(HifzProgressRecordSchema).default([]),
  quiz_logs: z.array(QuizLogRecordSchema).default([]),
  bookmarks: z.array(AnnotationRecordSchema).optional().default([]),
  highlights: z.array(AnnotationRecordSchema).optional().default([]),
  search_history: z.array(SearchHistoryRecordSchema).optional(),
  custom_books: z
    .object({
      books: z.array(BookRecordSchema).default([]),
      book_contents: z.array(BookContentRecordSchema).default([]),
    })
    .optional(),
});

export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

function toUtcMs(value: unknown): number {
  if (typeof value !== 'string') return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

function normalizeFlag(value: unknown): 0 | 1 {
  return value === 1 || value === true ? 1 : 0;
}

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

  const sanitizedHistory = searchHistory?.map(({ query, scope, searched_at }) => ({
    query,
    scope,
    searched_at,
  }));

  const payload = {
    schema_version: CURRENT_BACKUP_SCHEMA_VERSION,
    exported_at: nowUtcIso(),
    preferences: sanitizePreferencesForExport(prefs),
    hifz_progress,
    quiz_logs,
    bookmarks,
    highlights,
    ...(includeSearch && sanitizedHistory ? { search_history: sanitizedHistory } : {}),
    ...(includeCustomBooks && customBooks.length > 0
      ? { custom_books: { books: customBooks, book_contents: customContents } }
      : {}),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hifz-backup-${getLocalDateString(new Date(), prefs.timezone)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Migrasi berurutan untuk cadangan dari schema_version < 3.
 */
export function migrateBackup(raw: BackupPayload): BackupPayload {
  let current: BackupPayload = { ...raw };

  if (current.schema_version < 3) {
    const oldPrefs = current.preferences;
    const legacyJuz =
      Array.isArray(oldPrefs.hifz_scope_juz) && oldPrefs.hifz_scope_juz.length > 0
        ? { type: 'juz', ids: oldPrefs.hifz_scope_juz }
        : DEFAULT_PREFERENCES.hifz_scope;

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
        updated_at: typeof p.updated_at === 'string' ? p.updated_at : current.exported_at,
      })),
      quiz_logs: current.quiz_logs.map((log) => ({
        ...log,
        quality:
          typeof log.quality === 'number'
            ? log.quality
            : log.is_correct
              ? log.hint_used
                ? 3
                : 4
              : 1,
        synced: normalizeFlag(log.synced),
      })),
      bookmarks: (current.bookmarks ?? []).map((bm) => {
        const isDeleted = normalizeFlag(bm.is_deleted);
        const updatedAt = typeof bm.updated_at === 'string' ? bm.updated_at : current.exported_at;
        return {
          ...bm,
          page_number: typeof bm.page_number === 'number' ? bm.page_number : 1,
          is_deleted: isDeleted,
          deleted_at: isDeleted === 1 ? (typeof bm.deleted_at === 'string' ? bm.deleted_at : updatedAt) : null,
          created_at: typeof bm.created_at === 'string' ? bm.created_at : updatedAt,
          updated_at: updatedAt,
        };
      }),
      highlights: (current.highlights ?? []).map((hl) => {
        const isDeleted = normalizeFlag(hl.is_deleted);
        const updatedAt = typeof hl.updated_at === 'string' ? hl.updated_at : current.exported_at;
        return {
          ...hl,
          page_number: typeof hl.page_number === 'number' ? hl.page_number : 1,
          start_offset: typeof hl.start_offset === 'number' ? hl.start_offset : 0,
          end_offset: typeof hl.end_offset === 'number' ? hl.end_offset : 0,
          quote_text: typeof hl.quote_text === 'string' ? hl.quote_text : '',
          is_deleted: isDeleted,
          deleted_at: isDeleted === 1 ? (typeof hl.deleted_at === 'string' ? hl.deleted_at : updatedAt) : null,
          created_at: typeof hl.created_at === 'string' ? hl.created_at : updatedAt,
          updated_at: updatedAt,
        };
      }),
    };
  }

  return current;
}

/**
 * Validasi Zod v4, migrasi skema, penghormatan tombstone UTC, dan proteksi ai_api_key lokal.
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
  const incomingPrefsRaw = migrated.preferences as Partial<UserPreferences>;
  let finalPrefs: UserPreferences = DEFAULT_PREFERENCES;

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

      // Jangan timpa ai_api_key lokal bila berkas impor bernilai null, undefined, atau kosong
      const incomingKey = incomingPrefsRaw.ai_api_key;
      const preservedKey =
        typeof incomingKey === 'string' && incomingKey.trim().length > 0
          ? incomingKey.trim()
          : (existingPrefs?.ai_api_key ?? null);

      const mergedIncoming: UserPreferences = {
        ...DEFAULT_PREFERENCES,
        ...incomingPrefsRaw,
        prayer_adjustments: {
          ...DEFAULT_PREFERENCES.prayer_adjustments,
          ...(incomingPrefsRaw.prayer_adjustments ?? {}),
        },
        ai_api_key: preservedKey,
        updated_at:
          typeof incomingPrefsRaw.updated_at === 'string'
            ? incomingPrefsRaw.updated_at
            : migrated.exported_at,
      };

      if (
        !existingPrefs ||
        toUtcMs(existingPrefs.updated_at) === 0 ||
        toUtcMs(mergedIncoming.updated_at) >= toUtcMs(existingPrefs.updated_at)
      ) {
        finalPrefs = mergedIncoming;
        await db.preferences.put({ key: 'user_preferences', value: finalPrefs });
      } else {
        finalPrefs = existingPrefs;
      }

      for (const rawItem of migrated.hifz_progress) {
        const incoming = rawItem as unknown as HifzProgress;
        const existing = await db.hifz_progress.get(incoming.verse_key);
        if (!existing || toUtcMs(incoming.updated_at) > toUtcMs(existing.updated_at)) {
          await db.hifz_progress.put(incoming);
        }
      }

      const existingLogIds = new Set(await db.quiz_logs.toCollection().primaryKeys());
      const seenLogIds = new Set<string>();
      const newLogs: QuizLog[] = [];
      for (const rawLog of migrated.quiz_logs) {
        const log = rawLog as unknown as QuizLog;
        if (existingLogIds.has(log.client_event_id) || seenLogIds.has(log.client_event_id)) {
          continue;
        }
        seenLogIds.add(log.client_event_id);
        newLogs.push({ ...log, synced: normalizeFlag(log.synced) });
      }
      if (newLogs.length > 0) {
        await db.quiz_logs.bulkAdd(newLogs);
      }

      for (const rawBm of migrated.bookmarks) {
        const bmRecord = rawBm as Record<string, unknown>;
        const isDeleted = normalizeFlag(bmRecord.is_deleted);
        const updatedAt =
          typeof bmRecord.updated_at === 'string' ? bmRecord.updated_at : migrated.exported_at;
        const incoming: Bookmark = {
          ...(rawBm as unknown as Bookmark),
          is_deleted: isDeleted,
          deleted_at:
            isDeleted === 1
              ? (typeof bmRecord.deleted_at === 'string' ? bmRecord.deleted_at : updatedAt)
              : null,
          updated_at: updatedAt,
        };
        const existing = await db.bookmarks.get(incoming.id);
        if (!existing || toUtcMs(incoming.updated_at) > toUtcMs(existing.updated_at)) {
          await db.bookmarks.put(incoming);
        }
      }

      for (const rawHl of migrated.highlights) {
        const hlRecord = rawHl as Record<string, unknown>;
        const isDeleted = normalizeFlag(hlRecord.is_deleted);
        const updatedAt =
          typeof hlRecord.updated_at === 'string' ? hlRecord.updated_at : migrated.exported_at;
        const incoming: Highlight = {
          ...(rawHl as unknown as Highlight),
          is_deleted: isDeleted,
          deleted_at:
            isDeleted === 1
              ? (typeof hlRecord.deleted_at === 'string' ? hlRecord.deleted_at : updatedAt)
              : null,
          updated_at: updatedAt,
        };
        const existing = await db.highlights.get(incoming.id);
        if (!existing || toUtcMs(incoming.updated_at) > toUtcMs(existing.updated_at)) {
          await db.highlights.put(incoming);
        }
      }

      if (migrated.search_history && migrated.search_history.length > 0) {
        const existingHistory = await db.search_history.toArray();
        const existingKeys = new Set(
          existingHistory.map((h) => `${h.query}|${h.scope}|${h.searched_at}`),
        );
        const toInsert: Omit<SearchHistoryItem, 'id'>[] = [];
        for (const rawHist of migrated.search_history) {
          const item = rawHist as Record<string, unknown>;
          const query = String(item.query);
          const scope = typeof item.scope === 'string' ? item.scope : 'all';
          const searched_at =
            typeof item.searched_at === 'string' ? item.searched_at : migrated.exported_at;
          const dedupKey = `${query}|${scope}|${searched_at}`;
          if (existingKeys.has(dedupKey)) continue;
          existingKeys.add(dedupKey);
          toInsert.push({ query, scope, searched_at });
        }
        if (toInsert.length > 0) {
          await db.search_history.bulkAdd(toInsert);
        }
      }

      if (migrated.custom_books) {
        const customBooks = (migrated.custom_books.books as unknown as Book[]).filter(
          (b) => normalizeFlag(b.is_custom) === 1,
        );
        const allowedBookIds = new Set(customBooks.map((b) => b.book_id));
        const contents = (migrated.custom_books.book_contents as unknown as BookContent[]).filter(
          (c) => allowedBookIds.has(c.book_id),
        );
        if (customBooks.length > 0) await db.books.bulkPut(customBooks);
        if (contents.length > 0) await db.book_contents.bulkPut(contents);
      }
    },
  );

  return finalPrefs;
}