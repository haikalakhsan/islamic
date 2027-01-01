import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  MessageCircle,
  Pencil,
  Save,
  Share2,
} from 'lucide-react';
import { db } from '../db';
import type {
  Bookmark as BookmarkRecord,
  Highlight,
  HighlightColor,
} from '../types/annotations';
import type { ReaderTheme } from '../types/preferences';
import { formatShareText, shareQuoteCard } from '../services/shareCanvas';
import { nowUtcIso } from '../utils/date';
import { stripAllHtml } from '../utils/sanitize';

interface BookReaderProps {
  bookId: string;
  initialPage?: number;
  theme: ReaderTheme;
  fontScale: number;
  onThemeChange: (next: ReaderTheme) => void;
  onFontScaleChange: (next: number) => void;
  onBack: () => void;
  onOpenAnnotations?: () => void;
}

const THEME_STYLES: Record<ReaderTheme, string> = {
  light: 'bg-slate-50 text-slate-900',
  sepia: 'bg-amber-50 text-amber-950',
  dark: 'bg-slate-950 text-slate-100',
};

const CARD_STYLES: Record<ReaderTheme, string> = {
  light: 'bg-white border-slate-200',
  sepia: 'bg-amber-100/60 border-amber-200',
  dark: 'bg-slate-900 border-slate-800',
};

const HIGHLIGHT_CLASSES: Record<ReaderTheme, Record<HighlightColor, string>> = {
  light: {
    yellow: 'bg-yellow-200/85 text-slate-900',
    green: 'bg-emerald-200/85 text-slate-900',
    blue: 'bg-sky-200/85 text-slate-900',
    pink: 'bg-pink-200/85 text-slate-900',
  },
  sepia: {
    yellow: 'bg-yellow-200/90 text-amber-950',
    green: 'bg-emerald-200/80 text-amber-950',
    blue: 'bg-sky-200/80 text-amber-950',
    pink: 'bg-pink-200/80 text-amber-950',
  },
  dark: {
    yellow: 'bg-yellow-500/25 text-slate-100',
    green: 'bg-emerald-500/25 text-slate-100',
    blue: 'bg-sky-500/25 text-slate-100',
    pink: 'bg-pink-500/25 text-slate-100',
  },
};

const COLORS: readonly HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

function openWhatsAppText(
  title: string,
  subtitle: string,
  textArabic: string,
  translation: string,
): void {
  const message = formatShareText({
    textArabic,
    translationId: translation,
    referenceLabel: `${title} (${subtitle})`,
  });
  window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}

function belongsToBook(targetId: string, id: string, bookId: string): boolean {
  return (
    targetId.startsWith(`${bookId}:`) ||
    id.startsWith(`book:${bookId}:`) ||
    id.startsWith(`hl:book:${bookId}:`)
  );
}

export function BookReader({
  bookId,
  initialPage = 1,
  theme,
  fontScale,
  onThemeChange,
  onFontScaleChange,
  onBack,
  onOpenAnnotations,
}: BookReaderProps) {
  const [pageNumber, setPageNumber] = useState(initialPage);
  const [jumpInput, setJumpInput] = useState(String(initialPage));
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  useEffect(() => {
    setPageNumber(initialPage);
    setJumpInput(String(initialPage));
    setEditingNoteId(null);
    setNoteDraft('');
    setNoticeMessage(null);
  }, [bookId, initialPage]);

  useEffect(() => {
    void db.books
      .update(bookId, { last_opened_at: nowUtcIso() })
      .catch(() => undefined);
  }, [bookId]);

  const book = useLiveQuery(() => db.books.get(bookId), [bookId]);
  const rawContents = useLiveQuery(
    () => db.book_contents.where('book_id').equals(bookId).toArray(),
    [bookId],
  );

  const allContents = useMemo(
    () =>
      [...(rawContents ?? [])].sort((a, b) =>
        a.page_number !== b.page_number
          ? a.page_number - b.page_number
          : (a.paragraph_index ?? 0) - (b.paragraph_index ?? 0),
      ),
    [rawContents],
  );

  const pageNumbers = useMemo(
    () => Array.from(new Set(allContents.map((c) => c.page_number))).sort((a, b) => a - b),
    [allContents],
  );

  const minPage = pageNumbers.length > 0 ? pageNumbers[0] : 1;
  const maxPage = pageNumbers.length > 0 ? pageNumbers[pageNumbers.length - 1] : 1;
  const currentPageIndex = pageNumbers.indexOf(pageNumber);

  const prevTargetPage = useMemo(() => {
    if (pageNumbers.length === 0) return null;
    if (currentPageIndex > 0) return pageNumbers[currentPageIndex - 1];
    if (currentPageIndex === -1) {
      const lower = pageNumbers.filter((p) => p < pageNumber);
      return lower.length > 0 ? lower[lower.length - 1] : null;
    }
    return null;
  }, [pageNumbers, currentPageIndex, pageNumber]);

  const nextTargetPage = useMemo(() => {
    if (pageNumbers.length === 0) return null;
    if (currentPageIndex >= 0 && currentPageIndex < pageNumbers.length - 1) {
      return pageNumbers[currentPageIndex + 1];
    }
    if (currentPageIndex === -1) {
      const higher = pageNumbers.find((p) => p > pageNumber);
      return higher ?? null;
    }
    return null;
  }, [pageNumbers, currentPageIndex, pageNumber]);

  const pageItems = useMemo(
    () => allContents.filter((c) => c.page_number === pageNumber),
    [allContents, pageNumber],
  );

  const rawBookmarks = useLiveQuery(
    () => db.bookmarks.where('target_type').equals('book').toArray(),
    [],
  );
  const rawHighlights = useLiveQuery(
    () => db.highlights.where('target_type').equals('book').toArray(),
    [],
  );

  const bookBookmarkByPage = useMemo(() => {
    const map = new Map<number, BookmarkRecord>();
    for (const bm of rawBookmarks ?? []) {
      if (bm.is_deleted === 0 && belongsToBook(bm.target_id, bm.id, bookId)) {
        map.set(bm.page_number, bm);
      }
    }
    return map;
  }, [rawBookmarks, bookId]);

  const highlightByTarget = useMemo(() => {
    const map = new Map<string, Highlight>();
    for (const hl of rawHighlights ?? []) {
      if (hl.is_deleted === 0 && belongsToBook(hl.target_id, hl.id, bookId)) {
        map.set(hl.target_id, hl);
      }
    }
    return map;
  }, [rawHighlights, bookId]);

  const cleanBookTitle = stripAllHtml(book?.title ?? 'Pembaca Kitab');
  const cleanBookAuthor = stripAllHtml(book?.author ?? '');

  const toggleBookmark = async (page: number, cleanChapterTitle: string) => {
    const now = nowUtcIso();
    const targetId = `${bookId}:${page}:1`;
    const label = `${stripAllHtml(book?.title ?? bookId)} · ${cleanChapterTitle}`;

    const matches = await db.bookmarks
      .where('target_type')
      .equals('book')
      .filter(
        (b) => belongsToBook(b.target_id, b.id, bookId) && b.page_number === page,
      )
      .toArray();

    const active = matches.filter((b) => b.is_deleted === 0);
    if (active.length > 0) {
      await db.transaction('rw', db.bookmarks, async () => {
        for (const bm of active) {
          await db.bookmarks.update(bm.id, {
            is_deleted: 1,
            deleted_at: now,
            updated_at: now,
          });
        }
      });
      return;
    }

    if (matches.length > 0) {
      const latest = [...matches].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      await db.bookmarks.update(latest.id, {
        page_number: page,
        label,
        is_deleted: 0,
        deleted_at: null,
        updated_at: now,
      });
      return;
    }

    await db.bookmarks.put({
      id: `book:${bookId}:${page}`,
      target_type: 'book',
      target_id: targetId,
      page_number: page,
      label,
      is_deleted: 0,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    });
  };

  const cycleHighlight = async (contentId: string, cleanExcerpt: string, page: number) => {
    const now = nowUtcIso();
    const quoteText = cleanExcerpt.slice(0, 120);

    const matches = await db.highlights
      .where('target_type')
      .equals('book')
      .filter((h) => h.target_id === contentId)
      .toArray();

    const active = matches
      .filter((h) => h.is_deleted === 0)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

    if (active.length > 0) {
      const current = active[0];
      const nextIdx = COLORS.indexOf(current.color) + 1;
      if (nextIdx >= COLORS.length) {
        await db.transaction('rw', db.highlights, async () => {
          for (const hl of active) {
            await db.highlights.update(hl.id, {
              is_deleted: 1,
              deleted_at: now,
              updated_at: now,
            });
          }
        });
        if (editingNoteId === current.id) {
          setEditingNoteId(null);
          setNoteDraft('');
        }
      } else {
        await db.highlights.update(current.id, {
          color: COLORS[nextIdx],
          updated_at: now,
        });
      }
      return;
    }

    if (matches.length > 0) {
      const latest = [...matches].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      await db.highlights.update(latest.id, {
        page_number: page,
        start_offset: 0,
        end_offset: quoteText.length,
        quote_text: quoteText,
        color: 'yellow',
        is_deleted: 0,
        deleted_at: null,
        updated_at: now,
      });
      return;
    }

    await db.highlights.put({
      id: `hl:book:${bookId}:${page}:${contentId}`,
      target_type: 'book',
      target_id: contentId,
      page_number: page,
      start_offset: 0,
      end_offset: quoteText.length,
      quote_text: quoteText,
      color: 'yellow',
      is_deleted: 0,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    });
  };

  const saveHighlightNote = async (highlightId: string) => {
    const cleanNote = stripAllHtml(noteDraft);
    await db.highlights.update(highlightId, {
      note: cleanNote || undefined,
      updated_at: nowUtcIso(),
    });
    setEditingNoteId(null);
    setNoteDraft('');
  };

  const handleShareCard = async (
    title: string,
    subtitle: string,
    textArabic: string,
    translation: string,
  ) => {
    try {
      const outcome = await shareQuoteCard({
        title,
        subtitle,
        textArabic,
        translation,
        theme,
      });
      if (outcome === 'downloaded') setNoticeMessage('Kartu kutipan berhasil diunduh.');
      else if (outcome === 'copied') setNoticeMessage('Teks kutipan disalin ke papan klip.');
    } catch {
      setNoticeMessage('Gagal membuat kartu kutipan.');
    }
  };

  const cycleTheme = () => {
    const order: ReaderTheme[] = ['light', 'sepia', 'dark'];
    onThemeChange(order[(order.indexOf(theme) + 1) % order.length]);
  };

  const goToPage = (target: number) => {
    const clamped = Math.max(minPage, Math.min(maxPage, target));
    setPageNumber(clamped);
    setJumpInput(String(clamped));
    setEditingNoteId(null);
    setNoteDraft('');
  };

  return (
    <div className={`min-h-screen p-4 pb-28 transition-colors ${THEME_STYLES[theme]}`}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali ke perpustakaan"
          className="rounded-xl border border-current/20 p-2"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-bold">{cleanBookTitle}</h1>
          {cleanBookAuthor && <p className="truncate text-[11px] opacity-70">{cleanBookAuthor}</p>}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onFontScaleChange(Math.max(0.8, Number((fontScale - 0.1).toFixed(1))))}
            className="rounded-lg border border-current/20 px-2 py-1 text-xs font-semibold"
          >
            A-
          </button>
          <button
            type="button"
            onClick={() => onFontScaleChange(Math.min(1.6, Number((fontScale + 0.1).toFixed(1))))}
            className="rounded-lg border border-current/20 px-2 py-1 text-xs font-semibold"
          >
            A+
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            className="rounded-lg border border-current/20 px-2 py-1 text-xs font-semibold capitalize"
          >
            {theme}
          </button>
          {onOpenAnnotations && (
            <button
              type="button"
              onClick={onOpenAnnotations}
              aria-label="Daftar bookmark dan highlight"
              className="rounded-lg border border-current/20 p-1.5"
            >
              <Bookmark className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {noticeMessage && <p className="mb-3 text-[11px] opacity-80">{noticeMessage}</p>}

      {pageNumbers.length > 0 && (
        <select
          value={pageNumbers.includes(pageNumber) ? pageNumber : ''}
          onChange={(e) => goToPage(Number(e.target.value))}
          className="mb-4 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
        >
          {!pageNumbers.includes(pageNumber) && (
            <option value="">Hal. {pageNumber} (tidak tersedia)</option>
          )}
          {pageNumbers.map((pn) => {
            const first = allContents.find((c) => c.page_number === pn);
            return (
              <option key={pn} value={pn}>
                Hal. {pn} — {stripAllHtml(first?.chapter_title ?? 'Bagian')}
              </option>
            );
          })}
        </select>
      )}

      <div className="space-y-4">
        {pageItems.map((item) => {
          const contentId = String(
            item.id ?? `${bookId}:${item.page_number}:${item.paragraph_index ?? 1}`,
          );
          const cleanChapter = stripAllHtml(item.chapter_title);
          const cleanSubchapter = item.subchapter_title ? stripAllHtml(item.subchapter_title) : '';
          const cleanArabic = stripAllHtml(item.text_arabic);
          const cleanTranslation = stripAllHtml(item.translation_id);
          const subtitleLabel = cleanSubchapter
            ? `${cleanChapter} · ${cleanSubchapter} · Hal. ${item.page_number}`
            : `${cleanChapter} · Hal. ${item.page_number}`;

          const bm = bookBookmarkByPage.get(item.page_number);
          const hl = highlightByTarget.get(contentId);

          return (
            <div key={contentId} className={`rounded-2xl border p-4 ${CARD_STYLES[theme]}`}>
              <div className="mb-3 flex items-center justify-between gap-2 text-xs opacity-80">
                <span className="truncate font-medium">{subtitleLabel}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleBookmark(item.page_number, cleanChapter)}
                    aria-label={bm ? 'Hapus bookmark halaman' : 'Bookmark halaman'}
                  >
                    <Bookmark
                      className={`h-4 w-4 ${bm ? 'fill-emerald-600 text-emerald-600' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void cycleHighlight(
                        contentId,
                        cleanTranslation || cleanArabic,
                        item.page_number,
                      )
                    }
                    aria-label="Highlight paragraf"
                  >
                    <Highlighter className={`h-4 w-4 ${hl ? 'text-amber-500' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsAppText(
                        cleanBookTitle,
                        subtitleLabel,
                        cleanArabic,
                        cleanTranslation,
                      )
                    }
                    aria-label="Bagikan ke WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleShareCard(
                        cleanBookTitle,
                        subtitleLabel,
                        cleanArabic,
                        cleanTranslation,
                      )
                    }
                    aria-label="Bagikan kartu gambar"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <p
                dir="rtl"
                style={{ fontSize: `${1.5 * fontScale}rem` }}
                className={`font-quran rounded-lg p-1.5 text-right leading-[2.2] ${hl ? HIGHLIGHT_CLASSES[theme][hl.color] : ''
                  }`}
              >
                {cleanArabic}
              </p>
              <p className="mt-3 text-sm leading-relaxed opacity-90">{cleanTranslation}</p>

              {hl && (
                <div className="mt-3 border-t border-current/15 pt-2 text-[11px]">
                  {editingNoteId === hl.id ? (
                    <div className="flex gap-1.5">
                      <input
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Catatan opsional untuk highlight ini..."
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => void saveHighlightNote(hl.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        <Save className="h-3 w-3" />
                        Simpan
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="italic opacity-80">
                        {hl.note
                          ? `Catatan: ${stripAllHtml(hl.note)}`
                          : 'Belum ada catatan highlight.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(hl.id);
                          setNoteDraft(hl.note ?? '');
                        }}
                        className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-600"
                      >
                        <Pencil className="h-3 w-3" />
                        {hl.note ? 'Edit' : 'Catatan'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {pageItems.length === 0 && (
          <div className={`rounded-2xl border p-6 text-center text-sm ${CARD_STYLES[theme]}`}>
            Konten halaman {pageNumber} belum tersedia di perangkat. Unduh kitab atau tambahkan via
            menu /admin.
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={prevTargetPage === null}
          onClick={() => prevTargetPage !== null && goToPage(prevTargetPage)}
          className="flex items-center gap-1 rounded-xl border border-current/20 px-3 py-2 text-xs font-semibold disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" />
          Sebelum
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            goToPage(Number(jumpInput) || minPage);
          }}
          className="flex items-center gap-1"
        >
          <span className="text-xs opacity-70">Hal:</span>
          <input
            type="number"
            min={minPage}
            max={maxPage}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center text-xs text-slate-900"
          />
          <span className="text-xs opacity-70">/ {maxPage}</span>
        </form>
        <button
          type="button"
          disabled={nextTargetPage === null}
          onClick={() => nextTargetPage !== null && goToPage(nextTargetPage)}
          className="flex items-center gap-1 rounded-xl border border-current/20 px-3 py-2 text-xs font-semibold disabled:opacity-40"
        >
          Berikut
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}