import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Highlighter,
  Loader2,
  MessageCircle,
  Pencil,
  Save,
  Share2,
  Trash2,
} from 'lucide-react';
import { db } from '../db';
import { useQuran } from '../hooks/useQuran';
import type {
  Bookmark as BookmarkRecord,
  Highlight,
  HighlightColor,
} from '../types/annotations';
import type { ReaderTheme } from '../types/preferences';
import type { Verse } from '../types/quran';
import { getHeatmapClass } from '../services/srsEngine';
import { formatShareText, shareQuoteCard } from '../services/shareCanvas';
import { AudioPlayer } from '../components/quran/AudioPlayer';
import {
  cacheSurahAudio,
  isSurahAudioCached,
  removeSurahAudioCache,
} from '../services/audioCache';
import { nowUtcIso } from '../utils/date';
import { stripAllHtml } from '../utils/sanitize';

interface QuranReaderProps {
  initialSurah?: number;
  initialPage?: number | null;
  theme: ReaderTheme;
  fontScale: number;
  onThemeChange: (next: ReaderTheme) => void;
  onFontScaleChange: (next: number) => void;
  onOpenAnnotations?: () => void;
}

const THEME_BG: Record<ReaderTheme, string> = {
  light: 'bg-slate-50 text-slate-900',
  sepia: 'bg-amber-50 text-amber-950',
  dark: 'bg-slate-950 text-slate-100',
};

const HIGHLIGHT_RING: Record<HighlightColor, string> = {
  yellow: 'ring-2 ring-yellow-400',
  green: 'ring-2 ring-emerald-500',
  blue: 'ring-2 ring-sky-500',
  pink: 'ring-2 ring-pink-500',
};

const HIGHLIGHT_TEXT_BG: Record<ReaderTheme, Record<HighlightColor, string>> = {
  light: {
    yellow: 'bg-yellow-100/90 text-slate-900',
    green: 'bg-emerald-100/90 text-slate-900',
    blue: 'bg-sky-100/90 text-slate-900',
    pink: 'bg-pink-100/90 text-slate-900',
  },
  sepia: {
    yellow: 'bg-yellow-200/80 text-amber-950',
    green: 'bg-emerald-200/75 text-amber-950',
    blue: 'bg-sky-200/75 text-amber-950',
    pink: 'bg-pink-200/75 text-amber-950',
  },
  dark: {
    yellow: 'bg-yellow-500/20 text-slate-100',
    green: 'bg-emerald-500/20 text-slate-100',
    blue: 'bg-sky-500/20 text-slate-100',
    pink: 'bg-pink-500/20 text-slate-100',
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

function sortVerses(list: Verse[]): Verse[] {
  return [...list].sort(
    (a, b) => a.surah_number - b.surah_number || a.ayah_number - b.ayah_number,
  );
}

export function QuranReader({
  initialSurah = 78,
  initialPage = null,
  theme,
  fontScale,
  onThemeChange,
  onFontScaleChange,
  onOpenAnnotations,
}: QuranReaderProps) {
  const [selectedSurah, setSelectedSurah] = useState<number>(initialSurah);
  const [selectedJuz, setSelectedJuz] = useState<number>(30);
  const [mode, setMode] = useState<'surah' | 'juz' | 'page'>(initialPage ? 'page' : 'surah');
  const [pageNumber, setPageNumber] = useState<number>(initialPage ?? 582);
  const [jumpInput, setJumpInput] = useState<string>(String(initialPage ?? 582));
  const [isHifzBlur, setIsHifzBlur] = useState<boolean>(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());

  const [audioCached, setAudioCached] = useState<boolean>(false);
  const [cachingAudio, setCachingAudio] = useState<boolean>(false);
  const [cacheProgress, setCacheProgress] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');

  useEffect(() => {
    if (initialPage) {
      setMode('page');
      setPageNumber(initialPage);
      setJumpInput(String(initialPage));
    } else if (initialSurah) {
      setMode('surah');
      setSelectedSurah(initialSurah);
    }
    setRevealedKeys(new Set());
    setEditingNoteId(null);
    setNoteDraft('');
  }, [initialSurah, initialPage]);

  const { surahs, verses: surahVerses, progressMap } = useQuran(selectedSurah);

  const rawPageVerses = useLiveQuery(
    () => db.verses.where('page_number').equals(pageNumber).toArray(),
    [pageNumber],
  );
  const rawJuzVerses = useLiveQuery(
    () => db.verses.where('juz_number').equals(selectedJuz).toArray(),
    [selectedJuz],
  );
  const rawBookmarks = useLiveQuery(
    () => db.bookmarks.where('target_type').equals('quran').toArray(),
    [],
  );
  const rawHighlights = useLiveQuery(
    () => db.highlights.where('target_type').equals('quran').toArray(),
    [],
  );

  const pageVerses = useMemo(() => sortVerses(rawPageVerses ?? []), [rawPageVerses]);
  const juzVerses = useMemo(() => sortVerses(rawJuzVerses ?? []), [rawJuzVerses]);

  const bookmarkByTarget = useMemo(() => {
    const map = new Map<string, BookmarkRecord>();
    for (const bm of rawBookmarks ?? []) {
      if (bm.is_deleted === 0) {
        map.set(bm.target_id, bm);
      }
    }
    return map;
  }, [rawBookmarks]);

  const highlightByTarget = useMemo(() => {
    const map = new Map<string, Highlight>();
    for (const hl of rawHighlights ?? []) {
      if (hl.is_deleted === 0) {
        map.set(hl.target_id, hl);
      }
    }
    return map;
  }, [rawHighlights]);

  const surahMap = useMemo(
    () => new Map(surahs.map((s) => [s.surah_number, s])),
    [surahs],
  );

  const verses = mode === 'page' ? pageVerses : mode === 'juz' ? juzVerses : surahVerses;
  const currentSurah = surahMap.get(selectedSurah);

  useEffect(() => {
    if (mode === 'surah' && surahVerses.length > 0) {
      const firstPage = surahVerses[0].page_number;
      setPageNumber(firstPage);
      setJumpInput(String(firstPage));
      setSelectedJuz(surahVerses[0].juz_number);
    } else if (mode === 'juz' && juzVerses.length > 0) {
      const firstPage = juzVerses[0].page_number;
      setPageNumber(firstPage);
      setJumpInput(String(firstPage));
    }
  }, [mode, selectedSurah, selectedJuz, surahVerses, juzVerses]);

  useEffect(() => {
    let cancelled = false;
    setNoticeMessage(null);
    if (mode !== 'surah' || surahVerses.length === 0) {
      setAudioCached(false);
      return;
    }

    void isSurahAudioCached(surahVerses).then((cached) => {
      if (!cancelled) setAudioCached(cached);
    });

    return () => {
      cancelled = true;
    };
  }, [mode, surahVerses]);

  const handleToggleSurahAudioCache = async () => {
    if (surahVerses.length === 0 || cachingAudio) return;
    setNoticeMessage(null);

    if (audioCached) {
      await removeSurahAudioCache(surahVerses);
      setAudioCached(false);
      setNoticeMessage('Cache audio surat dihapus.');
      return;
    }

    setCachingAudio(true);
    setCacheProgress(`0/${surahVerses.length}`);
    try {
      const result = await cacheSurahAudio(surahVerses, (done, total) => {
        setCacheProgress(`${done}/${total}`);
      });
      setAudioCached(result.failed === 0 && result.cached > 0);
      setNoticeMessage(
        result.failed === 0
          ? `${result.cached} audio ayat tersimpan offline.`
          : `${result.cached} tersimpan, ${result.failed} gagal dimuat.`,
      );
    } catch (err) {
      setNoticeMessage(err instanceof Error ? err.message : 'Gagal menyimpan cache audio.');
    } finally {
      setCachingAudio(false);
      setCacheProgress(null);
    }
  };

  const toggleReveal = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleBookmark = async (verseKey: string, surahNum: number, pageNum: number) => {
    const now = nowUtcIso();
    const sName = surahMap.get(surahNum)?.name_simple ?? `Surat ${surahNum}`;
    const label = stripAllHtml(`QS. ${sName} (${verseKey})`);

    const matches = await db.bookmarks
      .where('target_type')
      .equals('quran')
      .filter((b) => b.target_id === verseKey)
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
        page_number: pageNum,
        label,
        is_deleted: 0,
        deleted_at: null,
        updated_at: now,
      });
      return;
    }

    await db.bookmarks.put({
      id: `quran:${verseKey}`,
      target_type: 'quran',
      target_id: verseKey,
      page_number: pageNum,
      label,
      is_deleted: 0,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    });
  };

  const cycleHighlight = async (verseKey: string, pageNum: number, cleanTranslation: string) => {
    const now = nowUtcIso();
    const quoteText = cleanTranslation.slice(0, 120);

    const matches = await db.highlights
      .where('target_type')
      .equals('quran')
      .filter((h) => h.target_id === verseKey)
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
        page_number: pageNum,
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
      id: `hl:quran:${verseKey}`,
      target_type: 'quran',
      target_id: verseKey,
      page_number: pageNum,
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
    const clamped = Math.max(1, Math.min(604, target));
    setMode('page');
    setPageNumber(clamped);
    setJumpInput(String(clamped));
    setRevealedKeys(new Set());
    setEditingNoteId(null);
    setNoteDraft('');
  };

  return (
    <div className={`min-h-screen space-y-3 p-4 pb-24 transition-colors ${THEME_BG[theme]}`}>
      {/* Navigasi Surat & Juz */}
      <div className="flex gap-2">
        <select
          value={selectedSurah}
          onChange={(e) => {
            setMode('surah');
            setSelectedSurah(Number(e.target.value));
            setRevealedKeys(new Set());
            setEditingNoteId(null);
            setNoteDraft('');
          }}
          aria-label="Pilih surat"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900"
        >
          {surahs.map((s) => (
            <option key={s.surah_number} value={s.surah_number}>
              {s.surah_number}. {s.name_simple} ({s.name_indonesian})
            </option>
          ))}
        </select>

        <select
          value={selectedJuz}
          onChange={(e) => {
            setMode('juz');
            setSelectedJuz(Number(e.target.value));
            setRevealedKeys(new Set());
            setEditingNoteId(null);
            setNoteDraft('');
          }}
          aria-label="Pilih juz"
          className="w-24 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-medium text-slate-900"
        >
          {Array.from({ length: 30 }, (_, i) => i + 1).map((juz) => (
            <option key={juz} value={juz}>
              Juz {juz}
            </option>
          ))}
        </select>
      </div>

      {/* Kontrol Baca, Tema, Hifz, Audio Cache, & Daftar Anotasi */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onFontScaleChange(Math.max(0.8, Number((fontScale - 0.1).toFixed(1))))}
          className="rounded-lg border border-current/20 px-2 py-1.5 text-xs font-semibold"
        >
          A-
        </button>
        <button
          type="button"
          onClick={() => onFontScaleChange(Math.min(1.6, Number((fontScale + 0.1).toFixed(1))))}
          className="rounded-lg border border-current/20 px-2 py-1.5 text-xs font-semibold"
        >
          A+
        </button>
        <button
          type="button"
          onClick={cycleTheme}
          className="rounded-lg border border-current/20 px-2.5 py-1.5 text-xs font-semibold capitalize"
        >
          {theme}
        </button>
        <button
          type="button"
          onClick={() => setIsHifzBlur((b) => !b)}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${isHifzBlur ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-800'
            }`}
        >
          {isHifzBlur ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          Hifz
        </button>

        {mode === 'surah' && surahVerses.length > 0 && (
          <button
            type="button"
            disabled={cachingAudio}
            onClick={() => void handleToggleSurahAudioCache()}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${audioCached
                ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                : 'border-current/20'
              }`}
          >
            {cachingAudio ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {cacheProgress}
              </>
            ) : audioCached ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Offline
                <Trash2 className="ml-0.5 h-3 w-3 opacity-70" />
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                Audio
              </>
            )}
          </button>
        )}

        {onOpenAnnotations && (
          <button
            type="button"
            onClick={onOpenAnnotations}
            className="ml-auto flex items-center gap-1 rounded-lg border border-current/20 px-2.5 py-1.5 text-xs font-semibold"
          >
            <Bookmark className="h-3.5 w-3.5" />
            Daftar
          </button>
        )}
      </div>

      {noticeMessage && <p className="text-[11px] opacity-80">{noticeMessage}</p>}

      {/* Legenda Ringkas Heatmap */}
      <div className="flex flex-wrap items-center gap-2 text-[10px] opacity-80">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm border border-red-400 bg-red-300/70" /> Rawan
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm border border-amber-400 bg-amber-300/70" /> Dikuatkan
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm border border-emerald-400 bg-emerald-300/70" /> Mantap
        </span>
        {mode === 'page' && <span className="ml-auto font-semibold">Mode Hal. {pageNumber}</span>}
        {mode === 'juz' && <span className="ml-auto font-semibold">Mode Juz {selectedJuz}</span>}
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
        {verses.map((v, idx) => {
          const prog = progressMap.get(v.verse_key);
          const blurred = isHifzBlur && !revealedKeys.has(v.verse_key);
          const bm = bookmarkByTarget.get(v.verse_key);
          const hl = highlightByTarget.get(v.verse_key);
          const sInfo = surahMap.get(v.surah_number);
          const sName = sInfo?.name_simple ?? `Surat ${v.surah_number}`;
          const cleanTrans = stripAllHtml(v.translation_id);
          const showInlineSurahHeader =
            mode !== 'surah' && (idx === 0 || verses[idx - 1].surah_number !== v.surah_number);

          return (
            <div key={v.verse_key} className="space-y-2">
              {showInlineSurahHeader && (
                <div className="pt-2 text-center">
                  <div className="text-xs font-bold opacity-80">
                    QS. {v.surah_number}. {sName}
                  </div>
                  {sInfo?.bismillah_pre && v.ayah_number === 1 && (
                    <div
                      dir="rtl"
                      style={{ fontSize: `${1.35 * fontScale}rem` }}
                      className="font-quran py-2 leading-[2.1]"
                    >
                      بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                    </div>
                  )}
                </div>
              )}

              <div
                onClick={() => isHifzBlur && toggleReveal(v.verse_key)}
                className={`rounded-2xl border p-4 transition ${getHeatmapClass(prog, theme)} ${hl ? HIGHLIGHT_RING[hl.color] : ''
                  } ${isHifzBlur ? 'cursor-pointer' : ''}`}
              >
                <div className="mb-2 flex items-center justify-between gap-2 text-xs opacity-80">
                  <span className="truncate">
                    {sName} · {v.verse_key} · Hal {v.page_number}
                  </span>
                  <div
                    className="flex shrink-0 items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void toggleBookmark(v.verse_key, v.surah_number, v.page_number)}
                      aria-label={bm ? 'Hapus bookmark ayat' : 'Bookmark ayat'}
                    >
                      <Bookmark
                        className={`h-4 w-4 ${bm ? 'fill-emerald-600 text-emerald-600' : ''}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void cycleHighlight(v.verse_key, v.page_number, cleanTrans)}
                      aria-label="Highlight ayat"
                    >
                      <Highlighter className={`h-4 w-4 ${hl ? 'text-amber-500' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openWhatsAppText(
                          `QS. ${sName} : ${v.ayah_number}`,
                          `Hal. ${v.page_number} · Juz ${v.juz_number}`,
                          v.text_uthmani,
                          cleanTrans,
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
                          `QS. ${sName} : ${v.ayah_number}`,
                          `Hal. ${v.page_number} · Juz ${v.juz_number}`,
                          v.text_uthmani,
                          cleanTrans,
                        )
                      }
                      aria-label="Bagikan kartu gambar"
                    >
                      <Share2 className="h-4 w-4" />
                    </button>
                    <AudioPlayer audioUrlPath={v.audio_url_path} />
                  </div>
                </div>

                <p
                  dir="rtl"
                  style={{ fontSize: `${1.5 * fontScale}rem` }}
                  className={`font-quran rounded-lg p-1.5 text-right leading-[2.2] ${hl ? HIGHLIGHT_TEXT_BG[theme][hl.color] : ''
                    } ${blurred ? 'select-none blur-md' : ''}`}
                >
                  {v.text_uthmani}
                </p>
                <p className={`mt-2 text-xs opacity-90 ${blurred ? 'blur-sm' : ''}`}>
                  {cleanTrans}
                </p>

                {hl && (
                  <div
                    className="mt-2.5 border-t border-current/15 pt-2 text-[11px]"
                    onClick={(e) => e.stopPropagation()}
                  >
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
            </div>
          );
        })}

        {verses.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs opacity-75">
            {mode === 'juz'
              ? `Belum ada data ayat untuk Juz ${selectedJuz} di dataset lokal saat ini.`
              : `Belum ada data ayat pada halaman ${pageNumber} di dataset sampel lokal. Muat dataset lengkap 604 halaman di public/data/verses.json.`}
          </div>
        )}
      </div>

      {/* Navigasi Jump-to-Page (1-604) */}
      <div className="flex items-center justify-between gap-2 pt-2">
        <button
          type="button"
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
          type="button"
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