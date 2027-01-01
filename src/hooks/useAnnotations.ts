import { useCallback, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { AnnotationTargetType, Bookmark, Highlight, HighlightColor } from '../types/annotations';
import { nowUtcIso } from '../utils/date';

const HIGHLIGHT_CYCLE: HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

export function useAnnotations(targetType?: AnnotationTargetType) {
  const rawBookmarks =
    useLiveQuery(
      () =>
        targetType
          ? db.bookmarks
              .where('target_type')
              .equals(targetType)
              .filter((b) => b.is_deleted === 0)
              .toArray()
          : db.bookmarks.filter((b) => b.is_deleted === 0).toArray(),
      [targetType]
    ) ?? [];

  const rawHighlights =
    useLiveQuery(
      () =>
        targetType
          ? db.highlights
              .where('target_type')
              .equals(targetType)
              .filter((h) => h.is_deleted === 0)
              .toArray()
          : db.highlights.filter((h) => h.is_deleted === 0).toArray(),
      [targetType]
    ) ?? [];

  const bookmarkSet = useMemo(() => new Set(rawBookmarks.map((b) => b.id)), [rawBookmarks]);
  const highlightMap = useMemo(
    () => new Map<string, Highlight>(rawHighlights.map((h) => [h.id, h])),
    [rawHighlights]
  );

  const softDeleteBookmark = useCallback(async (id: string) => {
    const now = nowUtcIso();
    await db.bookmarks.update(id, {
      is_deleted: 1,
      deleted_at: now,
      updated_at: now,
    });
  }, []);

  const softDeleteHighlight = useCallback(async (id: string) => {
    const now = nowUtcIso();
    await db.highlights.update(id, {
      is_deleted: 1,
      deleted_at: now,
      updated_at: now,
    });
  }, []);

  const toggleBookmark = useCallback(
    async (params: {
      id: string;
      targetType: AnnotationTargetType;
      targetId: string;
      pageNumber: number;
      label: string;
    }) => {
      const existing = await db.bookmarks.get(params.id);
      const now = nowUtcIso();
      if (existing && existing.is_deleted === 0) {
        await softDeleteBookmark(params.id);
      } else {
        const next: Bookmark = {
          id: params.id,
          target_type: params.targetType,
          target_id: params.targetId,
          page_number: params.pageNumber,
          label: params.label,
          is_deleted: 0,
          deleted_at: null,
          created_at: existing?.created_at ?? now,
          updated_at: now,
        };
        await db.bookmarks.put(next);
      }
    },
    [softDeleteBookmark]
  );

  const cycleHighlight = useCallback(
    async (params: {
      id: string;
      targetType: AnnotationTargetType;
      targetId: string;
      pageNumber: number;
      quoteText: string;
    }): Promise<'created' | 'updated' | 'deleted'> => {
      const existing = await db.highlights.get(params.id);
      const now = nowUtcIso();

      if (!existing || existing.is_deleted === 1) {
        const next: Highlight = {
          id: params.id,
          target_type: params.targetType,
          target_id: params.targetId,
          page_number: params.pageNumber,
          start_offset: 0,
          end_offset: params.quoteText.length,
          quote_text: params.quoteText,
          color: 'yellow',
          is_deleted: 0,
          deleted_at: null,
          created_at: existing?.created_at ?? now,
          updated_at: now,
        };
        await db.highlights.put(next);
        return 'created';
      }

      const nextIdx = HIGHLIGHT_CYCLE.indexOf(existing.color) + 1;
      if (nextIdx >= HIGHLIGHT_CYCLE.length) {
        await softDeleteHighlight(params.id);
        return 'deleted';
      }

      await db.highlights.update(params.id, {
        color: HIGHLIGHT_CYCLE[nextIdx],
        updated_at: now,
      });
      return 'updated';
    },
    [softDeleteHighlight]
  );

  const saveHighlightNote = useCallback(async (id: string, note: string) => {
    await db.highlights.update(id, {
      note: note.trim() || undefined,
      updated_at: nowUtcIso(),
    });
  }, []);

  return {
    bookmarks: rawBookmarks,
    highlights: rawHighlights,
    bookmarkSet,
    highlightMap,
    toggleBookmark,
    cycleHighlight,
    softDeleteBookmark,
    softDeleteHighlight,
    saveHighlightNote,
  };
}
