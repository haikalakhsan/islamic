import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, ExternalLink, Search, Share2, Sparkles } from 'lucide-react';
import { db } from '../db';
import type { SearchResultItem } from '../types/library';
import { searchIbarat } from '../services/searchEngine';
import { shareQuoteCard } from '../services/shareCard';

interface SearchIbaratProps {
  initialQuery?: string;
  onBack: () => void;
  onOpenResult: (item: SearchResultItem) => void;
  onOpenAskAI: (query: string) => void;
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
  const [hasSearched, setHasSearched] = useState(false);

  const books = useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];
  const history =
    useLiveQuery(() => db.search_history.orderBy('searched_at').reverse().limit(6).toArray(), []) ?? [];

  const runSearch = useCallback(
    async (text: string, targetScope: string) => {
      if (!text.trim()) return;
      const list = await searchIbarat(text, targetScope, true);
      setResults(list);
      setHasSearched(true);
    },
    []
  );

  useEffect(() => {
    if (initialQuery.trim()) {
      void runSearch(initialQuery, scope);
    }
  }, [initialQuery, runSearch, scope]);

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between gap-2">
        <button onClick={onBack} className="rounded-xl border border-slate-300 bg-white p-2">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="flex-1 text-base font-bold text-slate-900">Cari Ibarat (Offline)</h1>
        <button
          onClick={() => onOpenAskAI(query)}
          className="flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Tanya AI
        </button>
      </div>

      <select
        value={scope}
        onChange={(e) => setScope(e.target.value)}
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
            placeholder="Ketik kata Arab / Indonesia (mis. kematian, niat)..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-emerald-700 px-4 text-xs font-semibold text-white"
        >
          Cari
        </button>
      </form>

      {history.length > 0 && !hasSearched && (
        <div className="flex flex-wrap gap-1.5">
          {history.map((h) => (
            <button
              key={h.id}
              onClick={() => {
                setQuery(h.query);
                setScope(h.scope);
                void runSearch(h.query, h.scope);
              }}
              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600"
            >
              {h.query}
            </button>
          ))}
        </div>
      )}

      {hasSearched && (
        <p className="text-xs font-semibold text-emerald-800">{results.length} ibarat ditemukan</p>
      )}

      <div className="space-y-3">
        {results.map((item, idx) => (
          <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-emerald-800">
              <span>
                Ibarat #{idx + 1} · {item.title}
              </span>
              <span className="text-slate-500">{item.subtitle}</span>
            </div>
            <p dir="rtl" className="font-quran text-right text-xl leading-[2.2] text-slate-900">
              {item.text_arabic}
            </p>
            <p className="mt-2 text-xs text-slate-700">{item.translation_id}</p>
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => onOpenResult(item)}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-50 py-2 text-xs font-semibold text-emerald-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Buka Halaman
              </button>
              <button
                onClick={() =>
                  void shareQuoteCard({
                    title: item.title,
                    subtitle: item.subtitle,
                    textArabic: item.text_arabic,
                    translation: item.translation_id,
                  })
                }
                className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <Share2 className="h-3.5 w-3.5" />
                Bagikan
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}