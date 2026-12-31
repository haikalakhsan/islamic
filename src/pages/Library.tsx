import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { db } from '../db';
import type { Book, BookCategory, BookContent } from '../types/library';
import { normalizeArabic } from '../utils/arabic';

interface LibraryProps {
  onOpenBook: (bookId: string, page?: number) => void;
  onOpenSearch: (initialQuery?: string) => void;
  onOpenAskAI: () => void;
}

const CATEGORIES: Array<{ id: 'all' | BookCategory; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'fiqih', label: 'Fiqih' },
  { id: 'hadits', label: 'Hadits' },
  { id: 'aqidah', label: 'Aqidah' },
  { id: 'tafsir', label: 'Tafsir' },
  { id: 'tasawuf', label: 'Tasawuf' },
];

export function Library({ onOpenBook, onOpenSearch, onOpenAskAI }: LibraryProps) {
  const [category, setCategory] = useState<'all' | BookCategory>('all');
  const [query, setQuery] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const books = useLiveQuery(() => db.books.orderBy('title').toArray(), []) ?? [];

  const filtered = books.filter((b) => {
    const matchCat = category === 'all' || b.category === category;
    const q = query.trim().toLowerCase();
    const matchQuery =
      !q ||
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      b.description.toLowerCase().includes(q);
    return matchCat && matchQuery;
  });

  const handleDownloadOffline = async (book: Book) => {
    setDownloadingId(book.book_id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const url = `/data/books/${book.book_id}.json`;
      const res = await fetch(url);
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error(
          `Dataset "${book.title}" belum tersedia di berkas statis (${url}). Anda dapat mengimpornya melalui menu /admin.`
        );
      }

      const raw: unknown = await res.json();
      if (!Array.isArray(raw) || raw.length === 0) {
        throw new Error(`Isi dataset "${book.title}" kosong atau format bukan array JSON.`);
      }

      const normalizedRows: BookContent[] = [];
      for (let i = 0; i < raw.length; i += 1) {
        const entry = raw[i];
        if (typeof entry !== 'object' || entry === null) continue;
        const record = entry as Partial<BookContent>;
        const textArabic = typeof record.text_arabic === 'string' ? record.text_arabic : '';
        const translationId =
          typeof record.translation_id === 'string' ? record.translation_id : '';
        if (!textArabic.trim() && !translationId.trim()) continue;

        const pageNumber =
          typeof record.page_number === 'number' && Number.isFinite(record.page_number) && record.page_number > 0
            ? record.page_number
            : i + 1;
        normalizedRows.push({
          id: `${book.book_id}:${pageNumber}:${i + 1}`,
          book_id: book.book_id,
          page_number: pageNumber,
          paragraph_index: i + 1,
          chapter_title:
            typeof record.chapter_title === 'string' && record.chapter_title.trim()
              ? record.chapter_title.trim()
              : `Bagian ${i + 1}`,
          text_arabic: textArabic,
          text_normalized:
            typeof record.text_normalized === 'string' && record.text_normalized.trim()
              ? record.text_normalized
              : normalizeArabic(textArabic),
          translation_id: translationId,
        });
      }

      if (normalizedRows.length === 0) {
        throw new Error(`Dataset "${book.title}" tidak memiliki baris konten yang valid.`);
      }

      await db.transaction('rw', db.books, db.book_contents, async () => {
        await db.book_contents.where('book_id').equals(book.book_id).delete();
        await db.book_contents.bulkAdd(normalizedRows);
        await db.books.update(book.book_id, {
          is_downloaded: 1,
          total_pages: normalizedRows.length,
        });
      });

      setStatusMsg(`"${book.title}" (${normalizedRows.length} halaman) berhasil diunduh offline.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh kitab offline.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-slate-900">Perpustakaan Kitab</h1>
        <button
          type="button"
          onClick={onOpenAskAI}
          className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Tanya AI
        </button>
      </div>

      {statusMsg && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label="Tutup status"
            className="shrink-0 text-emerald-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <div className="flex gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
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

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) onOpenSearch(query.trim());
            }}
            placeholder="Cari judul kitab atau ibarat..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => onOpenSearch(query.trim())}
          className="rounded-xl border border-emerald-600 px-3 text-xs font-semibold text-emerald-700"
        >
          Ibarat
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium ${
              category === cat.id
                ? 'bg-emerald-700 text-white'
                : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((book) => (
          <div
            key={book.book_id}
            className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
          >
            <div
              className="flex h-20 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white"
            >
              <BookOpen className="h-6 w-6 opacity-90" />
            </div>
            <div className="flex flex-1 flex-col justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{book.title}</h2>
                <p className="text-xs text-slate-500">
                  {book.author} · <span className="capitalize">{book.category}</span>
                </p>
                <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">{book.description}</p>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[11px] text-slate-500">
                  {book.is_downloaded === 1 ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Tersedia Offline ({book.total_pages} hal)
                    </>
                  ) : (
                    'Belum diunduh'
                  )}
                </span>
                {book.is_downloaded === 1 ? (
                  <button
                    type="button"
                    onClick={() => onOpenBook(book.book_id, 1)}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    Buka
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={downloadingId === book.book_id}
                    onClick={() => void handleDownloadOffline(book)}
                    className="flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {downloadingId === book.book_id ? 'Mengunduh...' : 'Unduh'}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-500">Tidak ada kitab pada filter ini.</p>
        )}
      </div>
    </div>
  );
}