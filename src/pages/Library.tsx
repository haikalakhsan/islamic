import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { z } from 'zod';
import { db } from '../db';
import type { Book, BookCategory, BookContent } from '../types/library';
import { removeBookFromFts, upsertBookIntoFts } from '../services/ftsEngine';
import { fetchChecksumManifest, verifyChecksum } from '../services/checksum';
import { normalizeArabic, toImlaSearchText } from '../utils/arabic';
import { stripAllHtml } from '../utils/sanitize';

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

const RawBookContentSchema = z.object({
  id: z.string().min(1).optional(),
  book_id: z.string().min(1).optional(),
  page_number: z.number().int().positive().optional(),
  paragraph_index: z.number().int().positive().optional(),
  chapter_title: z.string().optional(),
  subchapter_title: z.string().optional(),
  text_arabic: z.string().trim().min(1),
  text_normalized: z.string().optional(),
  text_search_imla: z.string().optional(),
  translation_id: z.string().optional(),
});

const RawBookContentArraySchema = z.array(RawBookContentSchema).min(1);
const SAFE_BOOK_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const IS_ADMIN_ENABLED = import.meta.env.VITE_ENABLE_ADMIN === 'true';

function isRealSha256(hex: string | undefined): hex is string {
  if (!hex) return false;
  const trimmed = hex.trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(trimmed) && !/^0{64}$/.test(trimmed);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function Library({ onOpenBook, onOpenSearch, onOpenAskAI }: LibraryProps) {
  const [category, setCategory] = useState<'all' | BookCategory>('all');
  const [query, setQuery] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const books = useLiveQuery(() => db.books.orderBy('title').toArray(), []) ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books.filter((b) => {
      if (category !== 'all' && b.category !== category) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        (b.title_arabic?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [books, category, query]);

  const handleDownloadOffline = async (book: Book) => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (!SAFE_BOOK_ID_REGEX.test(book.book_id)) {
      setErrorMsg('ID kitab tidak valid untuk diunduh.');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorMsg('Perangkat sedang offline. Sambungkan internet untuk mengunduh kitab ini.');
      return;
    }

    setDownloadingId(book.book_id);
    try {
      const relativeKey = `books/${book.book_id}.json`;
      const url = `/data/${relativeKey}`;
      const res = await fetch(url);
      if (!res.ok) {
        const adminHint = IS_ADMIN_ENABLED ? ' Anda dapat mengimpornya melalui menu /admin.' : '';
        throw new Error(`Dataset "${book.title}" belum tersedia di berkas statis (${url}).${adminHint}`);
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        throw new Error(
          `Respons untuk "${book.title}" bukan JSON valid (terdeteksi fallback HTML).`
        );
      }

      const buffer = await res.arrayBuffer();

      // Verifikasi integritas SHA-256 (hash katalog diutamakan, cadangan checksums.json)
      let expectedHash: string | null = isRealSha256(book.sha256) ? book.sha256 : null;
      if (!expectedHash) {
        try {
          const manifest = await fetchChecksumManifest();
          const manifestHash = manifest.files[relativeKey];
          if (isRealSha256(manifestHash)) {
            expectedHash = manifestHash;
          }
        } catch {
          // Manifest tidak tersedia
        }
      }

      if (expectedHash) {
        const valid = await verifyChecksum(buffer, expectedHash);
        if (!valid) {
          throw new Error(
            `Verifikasi checksum SHA-256 gagal untuk "${book.title}". Unduhan dibatalkan demi keamanan data.`
          );
        }
      } else if (import.meta.env.DEV) {
        console.warn(
          `[Library] SHA-256 untuk ${relativeKey} belum diisi/masih placeholder; verifikasi ketat dilewati di mode dev.`
        );
      }

      const decoded = new TextDecoder('utf-8').decode(buffer);
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(decoded);
      } catch {
        throw new Error(`Isi dataset "${book.title}" bukan JSON yang valid.`);
      }

      const parsed = RawBookContentArraySchema.safeParse(rawJson);
      if (!parsed.success) {
        throw new Error(`Format isi kitab "${book.title}" tidak sesuai skema yang didukung.`);
      }

      const pageParagraphCounters = new Map<number, number>();
      const usedIds = new Set<string>();

      const normalizedRows: BookContent[] = parsed.data.map((record, i) => {
        const pageNumber = record.page_number ?? i + 1;
        const nextCounter = (pageParagraphCounters.get(pageNumber) ?? 0) + 1;
        let paragraphIndex = record.paragraph_index ?? nextCounter;
        let deterministicId = `${book.book_id}:${pageNumber}:${paragraphIndex}`;

        while (usedIds.has(deterministicId)) {
          paragraphIndex += 1;
          deterministicId = `${book.book_id}:${pageNumber}:${paragraphIndex}`;
        }

        usedIds.add(deterministicId);
        pageParagraphCounters.set(pageNumber, Math.max(nextCounter, paragraphIndex));

        const cleanChapter = stripAllHtml(record.chapter_title ?? `Bagian ${pageNumber}`);
        const cleanSubchapter = record.subchapter_title
          ? stripAllHtml(record.subchapter_title)
          : undefined;
        const cleanTranslation = stripAllHtml(record.translation_id ?? '');

        return {
          id: deterministicId,
          book_id: book.book_id,
          page_number: pageNumber,
          paragraph_index: paragraphIndex,
          chapter_title: cleanChapter || `Bagian ${pageNumber}`,
          ...(cleanSubchapter ? { subchapter_title: cleanSubchapter } : {}),
          text_arabic: record.text_arabic,
          text_normalized:
            record.text_normalized && record.text_normalized.trim().length > 0
              ? record.text_normalized.trim()
              : normalizeArabic(record.text_arabic),
          text_search_imla:
            record.text_search_imla && record.text_search_imla.trim().length > 0
              ? record.text_search_imla.trim()
              : toImlaSearchText(record.text_arabic),
          translation_id: cleanTranslation,
        };
      });

      const distinctPageCount = Math.max(1, new Set(normalizedRows.map((r) => r.page_number)).size);

      await db.transaction('rw', db.books, db.book_contents, async () => {
        await db.book_contents.where('book_id').equals(book.book_id).delete();
        await db.book_contents.bulkPut(normalizedRows);
        await db.books.update(book.book_id, {
          is_downloaded: 1,
          total_pages: distinctPageCount,
          size_bytes: buffer.byteLength,
        });
      });

      upsertBookIntoFts(normalizedRows);
      setStatusMsg(
        `"${book.title}" (${distinctPageCount} hal) berhasil diunduh offline dan masuk indeks Cari Ibarat.`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh kitab offline.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleRemoveOffline = async (book: Book) => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (book.is_custom === 1) {
      setErrorMsg('Kitab pribadi tidak dapat dihapus dari katalog agar data impor tidak hilang.');
      return;
    }

    const confirmed = window.confirm(
      `Hapus data offline kitab "${book.title}" dari perangkat? Bookmark dan highlight tidak akan terhapus.`
    );
    if (!confirmed) return;

    setRemovingId(book.book_id);
    try {
      await db.transaction('rw', db.books, db.book_contents, async () => {
        await db.book_contents.where('book_id').equals(book.book_id).delete();
        await db.books.update(book.book_id, { is_downloaded: 0 });
      });

      removeBookFromFts(book.book_id);
      setStatusMsg(`Unduhan offline "${book.title}" dihapus dari perangkat.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus unduhan kitab.');
    } finally {
      setRemovingId(null);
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
        <div
          role="status"
          className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
        >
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
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900"
        >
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
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) onOpenSearch(query.trim());
            }}
            aria-label="Cari judul kitab atau ibarat"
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
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium ${category === cat.id
                ? 'bg-emerald-700 text-white'
                : 'border border-slate-200 bg-white text-slate-600'
              }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((book) => {
          const isBusy = downloadingId === book.book_id || removingId === book.book_id;
          const sizeLabel = formatBytes(book.size_bytes);

          return (
            <div
              key={book.book_id}
              className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
            >
              <div className="flex gap-3">
                <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                  <BookOpen className="h-6 w-6 opacity-90" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-800">
                      {book.category}
                    </span>
                    {book.is_custom === 1 && (
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                        Kitab Pribadi
                      </span>
                    )}
                    <span className="text-[10px] text-slate-500">v{book.version}</span>
                    {sizeLabel && <span className="text-[10px] text-slate-500">· {sizeLabel}</span>}
                  </div>
                  <h2 className="mt-1 text-sm font-bold text-slate-900">{book.title}</h2>
                  {book.title_arabic && (
                    <p
                      dir="rtl"
                      className="font-quran text-right text-base leading-relaxed text-emerald-800"
                    >
                      {book.title_arabic}
                    </p>
                  )}
                  <p className="text-xs text-slate-500">{book.author}</p>
                  <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">{book.description}</p>
                  <p className="mt-1 text-[10px] text-slate-400">Lisensi: {book.license}</p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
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
                  <div className="flex items-center gap-1.5">
                    {book.is_custom !== 1 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRemoveOffline(book)}
                        aria-label={`Hapus unduhan ${book.title}`}
                        title="Hapus unduhan offline"
                        className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        {removingId === book.book_id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onOpenBook(book.book_id, 1)}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      Buka
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDownloadOffline(book)}
                    className="flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {downloadingId === book.book_id ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Mengunduh...
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5" />
                        Unduh
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
            {books.length === 0
              ? IS_ADMIN_ENABLED
                ? 'Katalog kitab masih kosong. Tambahkan public/data/books/index.json atau impor melalui menu /admin.'
                : 'Katalog kitab belum tersedia di perangkat ini.'
              : 'Tidak ada kitab pada filter atau kata kunci ini.'}
          </div>
        )}
      </div>
    </div>
  );
}