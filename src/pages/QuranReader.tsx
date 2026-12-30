import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bookmark, ChevronLeft, ChevronRight, Eye, EyeOff, Highlighter, Share2, Volume2 } from 'lucide-react';
import { db } from '../db';
import { useQuran } from '../hooks/useQuran';
import type { HighlightColor, ReaderTheme } from '../types/library';
import { getHeatmapClass } from '../services/srsEngine';
import { shareQuoteCard } from '../services/shareCard';

interface QuranReaderProps {
  initialSurah?: number;
  initialPage?: number | null;
  theme: ReaderTheme;
  fontScale: number;
  onThemeChange: (next: ReaderTheme) => void;
  onFontScaleChange: (next: number) => void;
}

const THEME_BG: Record<ReaderTheme, string> = {
  light: 'bg-slate-50 text-slate-900',
  sepia: 'bg-amber-50 text-amber-950',
  dark: 'bg-slate-950 text-slate-100',
};

const HIGHLIGHT_CLASSES: Record<HighlightColor, string> = {
  yellow: 'ring-2 ring-yellow-400 bg-yellow-100/80 text-slate-900',
  green: 'ring-2 ring-emerald-400 bg-emerald-100/80 text-slate-900',
  blue: 'ring-2 ring-sky-400 bg-sky-100/80 text-slate-900',
  pink: 'ring-2 ring-pink-400 bg-pink-100/80 text-slate-900',
};

const COLORS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

export function QuranReader({
  initialSurah = 78,
  initialPage = null,
  theme,
  fontScale,
  onThemeChange,
  onFontScaleChange,
}: QuranReaderProps) {
  const [selectedSurah, setSelectedSurah] = useState<number>(initialSurah);
  const [mode, setMode] = useState<'surah' | 'page'>(initialPage ? 'page' : 'surah');
  const [pageNumber, setPageNumber] = useState<number>(initialPage ?? 582);
  const [jumpInput, setJumpInput] = useState<string>(String(initialPage ?? 582));
  const [isHifzBlur, setIsHifzBlur] = useState<boolean>(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (initialPage) {
      setMode('page');
      setPageNumber(initialPage);
      setJumpInput(String(initialPage));
    } else if (initialSurah) {
      setMode('surah');
      setSelectedSurah(initialSurah);
    }
  }, [initialSurah, initialPage]);

  const { surahs, verses: surahVerses, progressMap } = useQuran(selectedSurah);
  const pageVerses =
    useLiveQuery(
      () => db.verses.where('page_number').equals(pageNumber).sortBy('ayah_number'),
      [pageNumber]
    ) ?? [];
  const bookmarks =
    useLiveQuery(() => db.bookmarks.where('target_type').equals('quran').toArray(), []) ?? [];
  const highlights =
    useLiveQuery(() => db.highlights.where('target_type').equals('quran').toArray(), []) ?? [];

  const bookmarkSet = new Set(bookmarks.map((b) => b.id));
  const highlightMap = new Map(highlights.map((h) => [h.id, h]));
  const surahMap = new Map(surahs.map((s) => [s.surah_number, s]));

  const verses = mode === 'page' ? pageVerses : surahVerses;
  const currentSurah = surahs.find((s) => s.surah_number === selectedSurah);

  const toggleReveal = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleBookmark = async (verseKey: string, surahNum: number, pageNum: number, translation: string) => {
    const id = `quran:${verseKey}`;
    if (bookmarkSet.has(id)) {
      await db.bookmarks.delete(id);
    } else {
      const now = new Date().toISOString();
      const sName = surahMap.get(surahNum)?.name_simple ?? `Surat ${surahNum}`;
      await db.bookmarks.put({
        id,
        target_type: 'quran',
        target_id: verseKey,
        title: `QS. ${sName} (${verseKey})`,
        subtitle: translation.slice(0, 60),
        page_number: pageNum,
        surah_number: surahNum,
        created_at: now,
        updated_at: now,
      });
    }
  };

  const cycleHighlight = async (verseKey: string, surahNum: number, pageNum: number, translation: string) => {
    const id = `hl:quran:${verseKey}`;
    const existing = highlightMap.get(id);
    const now = new Date().toISOString();

    if (!existing) {
      await db.highlights.put({
        id,
        target_type: 'quran',
        target_id: verseKey,
        color: 'yellow',
        excerpt: translation.slice(0, 80),
        page_number: pageNum,
        surah_number: surahNum,
        created_at: now,
        updated_at: now,
      });
      return;
    }

    const nextIdx = COLORS.indexOf(existing.color) + 1;
    if (nextIdx >= COLORS.length) {
      await db.highlights.delete(id);
    } else {
      await db.highlights.put({ ...existing, color: COLORS[nextIdx], updated_at: now });
    }
  };

  const cycleTheme = () => {
    const order: ReaderTheme[] = ['light', 'sepia', 'dark'];
    onThemeChange(order[(order.indexOf(theme) + 1) % order.length]);
  };

  const goToPage = (target: number) => {
    const clamped = Math.max(1, Math.min(604, target));
    setMode('page');
    setPageNumber(clamped);
    setJumpInput(String(clamped));
  };

  return (
    <div className={`min-h-screen space-y-4 p-4 pb-24 transition-colors ${THEME_BG[theme]}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          value={selectedSurah}
          onChange={(e) => {
            setMode('surah');
            setSelectedSurah(Number(e.target.value));
            setRevealedKeys(new Set());
          }}
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900"
        >
          {surahs.map((s) => (
            <option key={s.surah_number} value={s.surah_number}>
              {s.surah_number}. {s.name_simple} ({s.name_indonesian})
            </option>
          ))}
        </select>

        <button
          onClick={() => onFontScaleChange(Math.max(0.8, Number((fontScale - 0.1).toFixed(1))))}
          className="rounded-lg border border-current/20 px-2 py-2 text-xs font-semibold"
        >
          A-
        </button>
        <button
          onClick={() => onFontScaleChange(Math.min(1.6, Number((fontScale + 0.1).toFixed(1))))}
          className="rounded-lg border border-current/20 px-2 py-2 text-xs font-semibold"
        >
          A+
        </button>
        <button
          onClick={cycleTheme}
          className="rounded-lg border border-current/20 px-2.5 py-2 text-xs font-semibold capitalize"
        >
          {theme}
        </button>
        <button
          onClick={() => setIsHifzBlur((b) => !b)}
          className={`flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold ${
            isHifzBlur ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-800'
          }`}
        >
          {isHifzBlur ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          Hifz
        </button>
      </div>

      {/* Header Basmalah terpisah dari teks ayat 1 selain Al-Fatihah (1) dan At-Taubah (9) */}
      {mode === 'surah' && currentSurah?.bismillah_pre && (
        <div
          dir="rtl"
          style={{ fontSize: `${1.5 * fontScale}rem` }}
          className="font-quran py-3 text-center leading-[2.2]"
        >
          بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
        </div>
      )}

      <div className="space-y-3">
        {verses.map((v) => {
          const prog = progressMap.get(v.verse_key);
          const blurred = isHifzBlur && !revealedKeys.has(v.verse_key);
          const bmKey = `quran:${v.verse_key}`;
          const hl = highlightMap.get(`hl:quran:${v.verse_key}`);
          const sName = surahMap.get(v.surah_number)?.name_simple ?? `Surat ${v.surah_number}`;

          const cardTheme =
            hl
              ? HIGHLIGHT_CLASSES[hl.color]
              : theme === 'dark'
              ? 'bg-slate-900 border-slate-800 text-slate-100'
              : theme === 'sepia'
              ? 'bg-amber-100/70 border-amber-200 text-amber-950'
              : getHeatmapClass(prog);

          return (
            <div
              key={v.verse_key}
              onClick={() => isHifzBlur && toggleReveal(v.verse_key)}
              className={`rounded-2xl border p-4 transition ${cardTheme} ${
                isHifzBlur ? 'cursor-pointer' : ''
              }`}
            >
              <div className="mb-2 flex items-center justify-between text-xs opacity-75">
                <span>
                  {sName} · {v.verse_key} · Hal {v.page_number}
                </span>
                <div
                  className="flex items-center gap-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() => void toggleBookmark(v.verse_key, v.surah_number, v.page_number, v.translation_id)}
                    aria-label="Bookmark ayat"
                  >
                    <Bookmark
                      className={`h-4 w-4 ${bookmarkSet.has(bmKey) ? 'fill-emerald-600 text-emerald-600' : ''}`}
                    />
                  </button>
                  <button
                    onClick={() => void cycleHighlight(v.verse_key, v.surah_number, v.page_number, v.translation_id)}
                    aria-label="Highlight ayat"
                  >
                    <Highlighter className={`h-4 w-4 ${hl ? 'text-amber-600' : ''}`} />
                  </button>
                  <button
                    onClick={() =>
                      void shareQuoteCard({
                        title: `QS. ${sName} : ${v.ayah_number}`,
                        subtitle: `Hal. ${v.page_number} · Juz ${v.juz_number}`,
                        textArabic: v.text_uthmani,
                        translation: v.translation_id,
                      })
                    }
                    aria-label="Bagikan ayat"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                  <Volume2 className="h-4 w-4" />
                </div>
              </div>

              <p
                dir="rtl"
                style={{ fontSize: `${1.5 * fontScale}rem` }}
                className={`font-quran text-right leading-[2.2] ${
                  blurred ? 'select-none blur-md' : ''
                }`}
              >
                {v.text_uthmani}
              </p>
              <p className="mt-2 text-xs opacity-85">{v.translation_id}</p>
            </div>
          );
        })}

        {verses.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs opacity-75">
            Belum ada data ayat pada halaman {pageNumber} di dataset sampel lokal. Muat dataset lengkap 604 halaman di `public/data/verses.json`.
          </div>
        )}
      </div>

      {/* Navigasi Jump-to-Page (1-604) */}
      <div className="flex items-center justify-between gap-2 pt-2">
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
          className="flex items-center gap-1.5"
        >
          <span className="text-xs opacity-70">Hal:</span>
          <input
            type="number"
            min={1}
            max={604}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center text-xs text-slate-900"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
          >
            Lompat
          </button>
        </form>
        <button
          disabled={pageNumber >= 604}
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