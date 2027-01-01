import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  MessageCircle,
  Search,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { db } from '../db';
import type { SearchResultItem } from '../types/library';
import {
  isFtsIndexEmpty,
  searchIbarat,
  syncFtsIndexFromDb,
  type IbaratSearchHit,
} from '../services/ftsEngine';
import { formatShareText, shareQuoteCard } from '../services/shareCanvas';
import { nowUtcIso } from '../utils/date';

const MAX_SEARCH_HISTORY = 50;

interface SearchIbaratProps {
  initialQuery?: string;
  onBack: () => void;
  onOpenResult: (item: SearchResultItem) => void;
  onOpenAskAI: (query: string) => void;
}

function openWhatsAppShare(item: SearchResultItem): void {
  const text = formatShareText({
    textArabic: item.text_arabic,
    translationId: item.translation_id,
    referenceLabel: `${item.title} (${item.subtitle})`,
  });
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
}

async function saveSearchHistory(query: string, scope: string): Promise<void> {
  const latest = await db.search_history.orderBy('searched_at').reverse().first();
  if (latest && latest.query.toLowerCase() === query.toLowerCase() && latest.scope === scope) {
    return;
  }

  await db.search_history.add({
    query,
    scope,
    searched_at: nowUtcIso(),
  });

  const count = await db.search_history.count();
  if (count > MAX_SEARCH_HISTORY) {
    const oldest = await db.search_history
      .orderBy('searched_at')
      .limit(count - MAX_SEARCH_HISTORY)
      .toArray();
    const idsToDelete = oldest
      .map((item) => item.id)
      .filter((id): id is number => typeof id === 'number');
    if (idsToDelete.length > 0) {
      await db.search_history.bulkDelete(idsToDelete);
    }
  }
}

export function SearchIbarat({
  initialQuery = '',
  onBack,
  onOpenResult,
  onOpenAskAI,
}: SearchIbaratProps) {
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState('all');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);

  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const lastInitialRef = useRef<string | null>(null);

  const books = useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];
  const allBooks = useLiveQuery(() => db.books.toArray(), []) ?? [];
  const history =
    useLiveQuery(() => db.search_history.orderBy('searched_at').reverse().limit(6).toArray(), []) ??
    [];

  const bookTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of allBooks) {
      map.set(b.book_id, b.title);
    }
    return map;
  }, [allBooks]);

  const mapHitToResult = useCallback(
    (hit: IbaratSearchHit): SearchResultItem => {
      if (hit.target_type === 'quran') {
        return {
          id: `quran:${hit.source_id}`,
          target_type: 'quran',
          surah_number: hit.surah_number,
          ayah_number: hit.ayah_number,
          page_number: hit.page_number,
          title: hit.chapter_title,
          subtitle: `QS ${hit.source_id} · Hal ${hit.page_number}`,
          text_arabic: hit.text_arabic,
          translation_id: hit.translation_id,
        };
      }
      const bookTitle = (hit.book_id && bookTitleMap.get(hit.book_id)) || hit.book_id || 'Kitab';
      return {
        id: `book:${hit.source_id}`,
        target_type: 'book',
        book_id: hit.book_id,
        page_number: hit.page_number,
        title: bookTitle,
        subtitle: `${hit.chapter_title} · Hal ${hit.page_number}`,
        text_arabic: hit.text_arabic,
        translation_id: hit.translation_id,
      };
    },
    [bookTitleMap],
  );

  useEffect(() => {
    if (isFtsIndexEmpty()) {
      void syncFtsIndexFromDb().catch(() => undefined);
    }
  }, []);

  const runSearch = useCallback(
    async (text: string, targetScope: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setIsSearching(true);
      setErrorMsg(null);
      try {
        if (isFtsIndexEmpty()) {
          await syncFtsIndexFromDb();
        }
        const searchRes = searchIbarat(trimmed, { scope: targetScope, limit: 30 });
        if (searchRes.rejectedReason === 'TOO_SHORT') {
          setResults([]);
          setTotalMatches(0);
          setHasSearched(false);
          setErrorMsg('Masukkan minimal 2 karakter untuk mencari ibarat.');
          return;
        }
        if (searchRes.rejectedReason === 'EMPTY') {
          setResults([]);
          setTotalMatches(0);
          setHasSearched(false);
          return;
        }

        const mapped = searchRes.hits.map(mapHitToResult);
        setResults(mapped);
        setTotalMatches(searchRes.total);
        setHasSearched(true);
        await saveSearchHistory(trimmed, targetScope);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan pencarian offline.');
      } finally {
        setIsSearching(false);
      }
    },
    [mapHitToResult],
  );

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (!trimmed || lastInitialRef.current === trimmed) return;
    lastInitialRef.current = trimmed;
    setQuery(trimmed);
    void runSearch(trimmed, scopeRef.current);
  }, [initialQuery, runSearch]);

  const handleScopeChange = (nextScope: string) => {
    setScope(nextScope);
    if (hasSearched && query.trim()) {
      void runSearch(query, nextScope);
    }
  };

  const handleClear = () => {
    setQuery('');
    setResults([]);
    setTotalMatches(0);
    setHasSearched(false);
    setErrorMsg(null);
  };

  const handleShareCard = async (item: SearchResultItem) => {
    setSharingId(item.id);
    setErrorMsg(null);
    try {
      await shareQuoteCard({
        title: item.title,
        subtitle: item.subtitle,
        textArabic: item.text_arabic,
        translation: item.translation_id,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat kartu gambar ibarat.');
    } finally {
      setSharingId(null);
    }
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali"
          className="rounded-xl border border-slate-300 bg-white p-2"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="flex-1 text-base font-bold text-slate-900">Cari Ibarat (Offline)</h1>
        <button
          type="button"
          onClick={() => onOpenAskAI(query)}
          className="flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Tanya AI
        </button>
      </div>

      <select
        value={scope}
        onChange={(e) => handleScopeChange(e.target.value)}
        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
      >
        <option value="all">Semua Kitab Offline &amp; Al-Qur&apos;an</option>
        <option value="quran">Al-Qur&apos;an Saja</option>
        {books.map((b) => (
          <option key={b.book_id} value={b.book_id}>
            {b.title} ({b.author})
          </option>
        ))}
      </select>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(query, scope);
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik kata Arab / Indonesia (mis. sholat, niat)..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-8 text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Hapus kata kunci"
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={isSearching || !query.trim()}
          className="rounded-xl bg-emerald-700 px-4 text-xs font-semibold text-white disabled:opacity-50"
        >
          {isSearching ? 'Mencari...' : 'Cari'}
        </button>
      </form>

      {errorMsg && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Tutup pesan error"
            className="shrink-0 text-red-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {history.length > 0 && !hasSearched && !isSearching && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-slate-500">Riwayat Pencarian</p>
          <div className="flex flex-wrap gap-1.5">
            {history.map((h) => (
              <button
                key={h.id ?? `${h.query}-${h.searched_at}`}
                type="button"
                onClick={() => {
                  setQuery(h.query);
                  setScope(h.scope);
                  void runSearch(h.query, h.scope);
                }}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600 hover:border-emerald-400"
              >
                {h.query}
              </button>
            ))}
          </div>
        </div>
      )}

      {isSearching && (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
          Mencari ibarat di basis data lokal...
        </div>
      )}

      {!isSearching && hasSearched && (
        <p className="text-xs font-semibold text-emerald-800">
          {totalMatches} ibarat ditemukan
          {totalMatches > results.length ? ` (menampilkan ${results.length} teratas)` : ''}
        </p>
      )}

      {!isSearching && hasSearched && results.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-600">
          Tidak ditemukan ibarat yang cocok pada cakupan ini. Coba kata kunci lain atau ubah
          cakupan ke semua kitab offline.
        </div>
      )}

      {!isSearching && (
        <div className="space-y-3">
          {results.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-emerald-800">
                <span>
                  Ibarat #{idx + 1} · {item.title}
                </span>
                <span className="shrink-0 text-slate-500">{item.subtitle}</span>
              </div>
              <p dir="rtl" className="font-quran text-right text-xl leading-[2.2] text-slate-900">
                {item.text_arabic}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">{item.translation_id}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onOpenResult(item)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Buka Halaman
                </button>
                <button
                  type="button"
                  onClick={() => openWhatsAppShare(item)}
                  className="flex items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WA
                </button>
                <button
                  type="button"
                  disabled={sharingId === item.id}
                  onClick={() => void handleShareCard(item)}
                  className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  {sharingId === item.id ? 'Proses...' : 'Kartu'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}