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
import type { Highlight, HighlightColor } from '../types/annotations';
import type { ReaderTheme } from '../types/preferences';
import { shareQuoteCard } from '../services/shareCard';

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

const HIGHLIGHT_CLASSES: Record<HighlightColor, string> = {
  yellow: 'bg-yellow-200/85 text-slate-900',
  green: 'bg-emerald-200/85 text-slate-900',
  blue: 'bg-sky-200/85 text-slate-900',
  pink: 'bg-pink-200/85 text-slate-900',
};

const COLORS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

function openWhatsAppText(title: string, subtitle: string, textArabic: string, translation: string): void {
  const message = `${title} (${subtitle})\n\n${textArabic}\n\n"${translation}"`;
  window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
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

  useEffect(() => {
    setPageNumber(initialPage);
    setJumpInput(String(initialPage));
    setEditingNoteId(null);
    setNoteDraft('');
  }, [bookId, initialPage]);

  useEffect(() => {
    void db.books.update(bookId, { last_opened_at: new Date().toISOString() });
  }, [bookId]);

  const book = useLiveQuery(() => db.books.get(bookId), [bookId]);
  const allContents =
    useLiveQuery(
      () => db.book_contents.where('book_id').equals(bookId).sortBy('page_number'),
      [bookId]
    ) ?? [];

  const pageNumbers = useMemo(
    () => Array.from(new Set(allContents.map((c) => c.page_number))).sort((a, b) => a - b),
    [allContents]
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

  const pageItems = allContents.filter((c) => c.page_number === pageNumber);

  const bookmarks =
    useLiveQuery(() => db.bookmarks.where('target_type').equals('book').toArray(), []) ?? [];
  const highlights =
    useLiveQuery(() => db.highlights.where('target_type').equals('book').toArray(), []) ?? [];

  const bookmarkSet = new Set(bookmarks.map((b) => b.id));
  const highlightMap = new Map<string, Highlight>(highlights.map((h) => [h.id, h]));

  const toggleBookmark = async (page: number, chapterTitle: string) => {
    const id = `book:${bookId}:${page}`;
    if (bookmarkSet.has(id)) {
      await db.bookmarks.delete(id);
    } else {
      const now = new Date().toISOString();
      await db.bookmarks.put({
        id,
        target_type: 'book',
        target_id: `${bookId}:${page}:1`,
        page_number: page,
        label: `${book?.title ?? bookId} · ${chapterTitle}`,
        is_deleted: 0,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      });
    }
  };

  const cycleHighlight = async (contentId: string | number, excerpt: string, page: number) => {
    const id = `hl:book:${bookId}:${page}:${contentId}`;
    const existing = highlightMap.get(id);
    const now = new Date().toISOString();

    if (!existing) {
      await db.highlights.put({
        id,
        target_type: 'book',
        target_id: String(contentId),
        page_number: page,
        start_offset: 0,
        end_offset: excerpt.length,
        quote_text: excerpt,
        color: 'yellow',
        is_deleted: 0,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      });
      return;
    }

    const nextIdx = COLORS.indexOf(existing.color) + 1;
    if (nextIdx >= COLORS.length) {
      await db.highlights.delete(id);
      if (editingNoteId === id) {
        setEditingNoteId(null);
        setNoteDraft('');
      }
    } else {
      await db.highlights.put({
        ...existing,
        color: COLORS[nextIdx],
        updated_at: now,
      });
    }
  };

  const saveHighlightNote = async (highlightId: string) => {
    await db.highlights.update(highlightId, {
      note: noteDraft.trim() || undefined,
      updated_at: new Date().toISOString(),
    });
    setEditingNoteId(null);
    setNoteDraft('');
  };

  const cycleTheme = () => {
    const order: ReaderTheme[] = ['light', 'sepia', 'dark'];
    onThemeChange(order[(order.indexOf(theme) + 1) % order.length]);
  };

  const goToPage = (target: number) => {
    const clamped = Math.max(minPage, Math.min(maxPage, target));
    setPageNumber(clamped);
    setJumpInput(String(clamped));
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
          <h1 className="truncate text-sm font-bold">{book?.title ?? 'Pembaca Kitab'}</h1>
          <p className="truncate text-[11px] opacity-70">{book?.author}</p>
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
                Hal. {pn} — {first?.chapter_title ?? 'Bagian'}
              </option>
            );
          })}
        </select>
      )}

      <div className="space-y-4">
        {pageItems.map((item) => {
          const cid = item.id ?? item.page_number;
          const bKey = `book:${bookId}:${item.page_number}`;
          const hKey = `hl:book:${bookId}:${item.page_number}:${cid}`;
          const hl = highlightMap.get(hKey);

          return (
            <div key={cid} className={`rounded-2xl border p-4 ${CARD_STYLES[theme]}`}>
              <div className="mb-3 flex items-center justify-between gap-2 text-xs opacity-80">
                <span className="truncate font-medium">
                  {item.chapter_title} · Hal. {item.page_number}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleBookmark(item.page_number, item.chapter_title)}
                    aria-label="Bookmark"
                  >
                    <Bookmark
                      className={`h-4 w-4 ${
                        bookmarkSet.has(bKey) ? 'fill-emerald-600 text-emerald-600' : ''
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void cycleHighlight(cid, item.translation_id.slice(0, 80), item.page_number)
                    }
                    aria-label="Highlight"
                  >
                    <Highlighter className={`h-4 w-4 ${hl ? 'text-amber-500' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsAppText(
                        book?.title ?? bookId,
                        `${item.chapter_title} · Hal. ${item.page_number}`,
                        item.text_arabic,
                        item.translation_id
                      )
                    }
                    aria-label="Bagikan ke WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void shareQuoteCard({
                        title: book?.title ?? bookId,
                        subtitle: `${item.chapter_title} · Hal. ${item.page_number}`,
                        textArabic: item.text_arabic,
                        translation: item.translation_id,
                      })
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
                className={`font-quran rounded-lg p-1.5 text-right leading-[2.2] ${
                  hl ? HIGHLIGHT_CLASSES[hl.color] : ''
                }`}
              >
                {item.text_arabic}
              </p>
              <p className="mt-3 text-sm leading-relaxed opacity-90">{item.translation_id}</p>

              {hl && (
                <div className="mt-3 border-t border-current/10 pt-2 text-[11px]">
                  {editingNoteId === hKey ? (
                    <div className="flex gap-1.5">
                      <input
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Catatan opsional untuk highlight ini..."
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => void saveHighlightNote(hKey)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        <Save className="h-3 w-3" />
                        Simpan
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="italic opacity-80">
                        {hl.note ? `Catatan: ${hl.note}` : 'Belum ada catatan highlight.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(hKey);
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