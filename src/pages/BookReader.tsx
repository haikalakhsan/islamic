import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Bookmark, ChevronLeft, ChevronRight, Highlighter, Share2 } from 'lucide-react';
import { db } from '../db';
import type { HighlightColor, ReaderTheme } from '../types/library';
import { shareQuoteCard } from '../services/shareCard';

interface BookReaderProps {
  bookId: string;
  initialPage?: number;
  theme: ReaderTheme;
  fontScale: number;
  onThemeChange: (next: ReaderTheme) => void;
  onFontScaleChange: (next: number) => void;
  onBack: () => void;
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
  yellow: 'bg-yellow-200/70 text-slate-900',
  green: 'bg-emerald-200/70 text-slate-900',
  blue: 'bg-sky-200/70 text-slate-900',
  pink: 'bg-pink-200/70 text-slate-900',
};

const COLORS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

export function BookReader({
  bookId,
  initialPage = 1,
  theme,
  fontScale,
  onThemeChange,
  onFontScaleChange,
  onBack,
}: BookReaderProps) {
  const [pageNumber, setPageNumber] = useState(initialPage);
  const [jumpInput, setJumpInput] = useState(String(initialPage));

  useEffect(() => {
    setPageNumber(initialPage);
    setJumpInput(String(initialPage));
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

  const pageNumbers = Array.from(new Set(allContents.map((c) => c.page_number))).sort((a, b) => a - b);
  const maxPage = pageNumbers.length > 0 ? pageNumbers[pageNumbers.length - 1] : 1;
  const pageItems = allContents.filter((c) => c.page_number === pageNumber);

  const bookmarks =
    useLiveQuery(() => db.bookmarks.where('target_type').equals('book').toArray(), []) ?? [];
  const highlights =
    useLiveQuery(() => db.highlights.where('target_type').equals('book').toArray(), []) ?? [];

  const bookmarkSet = new Set(bookmarks.map((b) => b.id));
  const highlightMap = new Map(highlights.map((h) => [h.id, h]));

  const toggleBookmark = async (page: number, chapterTitle: string) => {
    const id = `book:${bookId}:${page}`;
    if (bookmarkSet.has(id)) {
      await db.bookmarks.delete(id);
    } else {
      const now = new Date().toISOString();
      await db.bookmarks.put({
        id,
        target_type: 'book',
        target_id: `${bookId}:${page}`,
        title: book?.title ?? bookId,
        subtitle: `${chapterTitle} · Hal. ${page}`,
        page_number: page,
        book_id: bookId,
        created_at: now,
        updated_at: now,
      });
    }
  };

  const cycleHighlight = async (contentId: number, excerpt: string, page: number) => {
    const id = `hl:book:${bookId}:${page}:${contentId}`;
    const existing = highlightMap.get(id);
    const now = new Date().toISOString();

    if (!existing) {
      await db.highlights.put({
        id,
        target_type: 'book',
        target_id: `${bookId}:${page}`,
        color: 'yellow',
        excerpt,
        page_number: page,
        book_id: bookId,
        created_at: now,
        updated_at: now,
      });
      return;
    }

    const nextIdx = COLORS.indexOf(existing.color) + 1;
    if (nextIdx >= COLORS.length) {
      await db.highlights.delete(id);
    } else {
      await db.highlights.put({
        ...existing,
        color: COLORS[nextIdx],
        updated_at: now,
      });
    }
  };

  const cycleTheme = () => {
    const order: ReaderTheme[] = ['light', 'sepia', 'dark'];
    onThemeChange(order[(order.indexOf(theme) + 1) % order.length]);
  };

  const goToPage = (target: number) => {
    const clamped = Math.max(1, Math.min(maxPage, target));
    setPageNumber(clamped);
    setJumpInput(String(clamped));
  };

  return (
    <div className={`min-h-screen p-4 pb-28 transition-colors ${THEME_STYLES[theme]}`}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <button onClick={onBack} className="rounded-xl border border-current/20 p-2">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-bold">{book?.title ?? 'Pembaca Kitab'}</h1>
          <p className="truncate text-[11px] opacity-70">{book?.author}</p>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onFontScaleChange(Math.max(0.8, Number((fontScale - 0.1).toFixed(1))))}
            className="rounded-lg border border-current/20 px-2 py-1 text-xs font-semibold"
          >
            A-
          </button>
          <button
            onClick={() => onFontScaleChange(Math.min(1.6, Number((fontScale + 0.1).toFixed(1))))}
            className="rounded-lg border border-current/20 px-2 py-1 text-xs font-semibold"
          >
            A+
          </button>
          <button
            onClick={cycleTheme}
            className="rounded-lg border border-current/20 px-2 py-1 text-xs font-semibold capitalize"
          >
            {theme}
          </button>
        </div>
      </div>

      {pageNumbers.length > 0 && (
        <select
          value={pageNumber}
          onChange={(e) => goToPage(Number(e.target.value))}
          className="mb-4 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
        >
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
              <div className="mb-3 flex items-center justify-between text-xs opacity-75">
                <span className="font-medium">
                  {item.chapter_title} · Hal. {item.page_number}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void toggleBookmark(item.page_number, item.chapter_title)}
                    aria-label="Bookmark"
                  >
                    <Bookmark
                      className={`h-4 w-4 ${bookmarkSet.has(bKey) ? 'fill-emerald-600 text-emerald-600' : ''}`}
                    />
                  </button>
                  <button
                    onClick={() => void cycleHighlight(cid, item.translation_id.slice(0, 80), item.page_number)}
                    aria-label="Highlight"
                  >
                    <Highlighter className={`h-4 w-4 ${hl ? 'text-amber-500' : ''}`} />
                  </button>
                  <button
                    onClick={() =>
                      void shareQuoteCard({
                        title: book?.title ?? bookId,
                        subtitle: `${item.chapter_title} · Hal. ${item.page_number}`,
                        textArabic: item.text_arabic,
                        translation: item.translation_id,
                      })
                    }
                    aria-label="Bagikan"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <p
                dir="rtl"
                style={{ fontSize: `${1.5 * fontScale}rem` }}
                className={`font-quran rounded-lg p-1 text-right leading-[2.2] ${
                  hl ? HIGHLIGHT_CLASSES[hl.color] : ''
                }`}
              >
                {item.text_arabic}
              </p>
              <p className="mt-3 text-sm leading-relaxed opacity-90">{item.translation_id}</p>
            </div>
          );
        })}

        {pageItems.length === 0 && (
          <div className={`rounded-2xl border p-6 text-center text-sm ${CARD_STYLES[theme]}`}>
            Konten halaman {pageNumber} belum tersedia di perangkat. Unduh kitab atau tambahkan via menu /admin.
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-2">
        <button
          disabled={pageNumber <= 1}
          onClick={() => goToPage(pageNumber - 1)}
          className="flex items-center gap-1 rounded-xl border border-current/20 px-3 py-2 text-xs font-semibold disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" />
          Sebelum
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            goToPage(Number(jumpInput) || 1);
          }}
          className="flex items-center gap-1"
        >
          <span className="text-xs opacity-70">Hal:</span>
          <input
            type="number"
            min={1}
            max={maxPage}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center text-xs text-slate-900"
          />
          <span className="text-xs opacity-70">/ {maxPage}</span>
        </form>
        <button
          disabled={pageNumber >= maxPage}
          onClick={() => goToPage(pageNumber + 1)}
          className="flex items-center gap-1 rounded-xl border border-current/20 px-3 py-2 text-xs font-semibold disabled:opacity-40"
        >
          Berikut
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}