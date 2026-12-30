import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, CheckCircle2, Download, Search, Sparkles } from 'lucide-react';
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
    try {
      const res = await fetch(`/data/books/${book.book_id}.json`);
      if (res.ok) {
        const items = (await res.json()) as Array<Omit<BookContent, 'id' | 'text_normalized'>>;
        const normalizedRows: BookContent[] = items.map((item) => ({
          ...item,
          book_id: book.book_id,
          text_normalized: normalizeArabic(item.text_arabic),
        }));
        await db.book_contents.where('book_id').equals(book.book_id).delete();
        await db.book_contents.bulkAdd(normalizedRows);
      } else {
        const existingCount = await db.book_contents.where('book_id').equals(book.book_id).count();
        if (existingCount === 0) {
          const sampleArabic = 'بَابُ الطَّهَارَةِ وَأَحْكَامِ الْمِيَاهِ';
          await db.book_contents.add({
            book_id: book.book_id,
            page_number: 1,
            chapter_title: 'Muqaddimah & Bab 1',
            text_arabic: sampleArabic,
            text_normalized: normalizeArabic(sampleArabic),
            translation_id: `Contoh konten offline untuk ${book.title}. Unggah teks lengkap melalui menu /admin untuk mengganti isi kitab.`,
          });
        }
      }
      await db.books.update(book.book_id, { is_downloaded: 1 });
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-slate-900">Perpustakaan Kitab</h1>
        <button
          onClick={onOpenAskAI}
          className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Tanya AI
        </button>
      </div>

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
              className="flex h-20 w-14 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: book.cover_color }}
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
              <div className="mt-2 flex items-center justify-between">
                <span className="flex items-center gap-1 text-[11px] text-slate-500">
                  {book.is_downloaded === 1 ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Tersedia Offline
                    </>
                  ) : (
                    'Online / Sampel'
                  )}
                </span>
                {book.is_downloaded === 1 ? (
                  <button
                    onClick={() => onOpenBook(book.book_id, 1)}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Buka
                  </button>
                ) : (
                  <button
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