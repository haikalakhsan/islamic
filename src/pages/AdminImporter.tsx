import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  BookOpen,
  Download,
  Edit3,
  Plus,
  Save,
  ScanText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../db';
import type { Book, BookCategory, BookContent } from '../types/library';
import { normalizeArabic } from '../utils/arabic';

interface EditablePage {
  page_number: number;
  chapter_title: string;
  text_arabic: string;
  translation_id: string;
}

interface TesseractWorker {
  recognize: (image: File) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
}

interface TesseractModule {
  createWorker?: (langs?: string) => Promise<TesseractWorker>;
  recognize?: (image: File, lang: string) => Promise<{ data: { text: string } }>;
}

function parseCsvRows(rawInput: string): string[][] {
  const input = rawInput.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

function buildSafeSlug(rawId: string, fallbackTitle: string): string {
  return (rawId.trim() || fallbackTitle)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function triggerJsonDownload(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AdminImporter({ onBack }: { onBack: () => void }) {
  const [bookId, setBookId] = useState('');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [category, setCategory] = useState<BookCategory>('fiqih');
  const [description, setDescription] = useState('');
  const [pages, setPages] = useState<EditablePage[]>([
    { page_number: 1, chapter_title: 'Bab 1', text_arabic: '', translation_id: '' },
  ]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const savedBooks = useLiveQuery(() => db.books.orderBy('title').toArray(), []) ?? [];

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setStatusMsg(null);
    const lowerName = file.name.toLowerCase();

    try {
      const raw = await file.text();
      let nextPages: EditablePage[] = [];

      if (lowerName.endsWith('.json')) {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          throw new Error('File JSON harus berupa array halaman yang tidak kosong.');
        }
        nextPages = parsed.map((entry, idx) => {
          const item = (typeof entry === 'object' && entry !== null ? entry : {}) as Partial<EditablePage>;
          const pgNum = Number(item.page_number);
          return {
            page_number: Number.isFinite(pgNum) && pgNum > 0 ? pgNum : idx + 1,
            chapter_title:
              typeof item.chapter_title === 'string' && item.chapter_title.trim()
                ? item.chapter_title
                : `Bab ${idx + 1}`,
            text_arabic: typeof item.text_arabic === 'string' ? item.text_arabic : '',
            translation_id: typeof item.translation_id === 'string' ? item.translation_id : '',
          };
        });
      } else if (lowerName.endsWith('.csv')) {
        const rows = parseCsvRows(raw);
        if (rows.length === 0) {
          throw new Error('File CSV kosong.');
        }
        const firstRowJoined = rows[0].join(' ').toLowerCase();
        const hasHeader =
          firstRowJoined.includes('page') ||
          firstRowJoined.includes('chapter') ||
          firstRowJoined.includes('arabic') ||
          firstRowJoined.includes('terjemah');
        const dataRows = hasHeader ? rows.slice(1) : rows;
        if (dataRows.length === 0) {
          throw new Error('File CSV tidak memiliki baris isi setelah header.');
        }
        nextPages = dataRows.map((cols, idx) => {
          const pgNum = Number(cols[0]);
          return {
            page_number: Number.isFinite(pgNum) && pgNum > 0 ? pgNum : idx + 1,
            chapter_title: cols[1] || `Bab ${idx + 1}`,
            text_arabic: cols[2] || '',
            translation_id: cols[3] || '',
          };
        });
      } else {
        const blocks = raw
          .replace(/^\uFEFF/, '')
          .split(/\r?\n\s*\r?\n/)
          .map((b) => b.trim())
          .filter(Boolean);
        if (blocks.length === 0) {
          throw new Error('File teks kosong.');
        }
        nextPages = blocks.map((block, idx) => ({
          page_number: idx + 1,
          chapter_title: `Halaman ${idx + 1}`,
          text_arabic: block,
          translation_id: '',
        }));
      }

      setPages(nextPages);
      setStatusMsg(`Berhasil memuat ${nextPages.length} halaman dari ${file.name}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Format file tidak valid. Gunakan JSON array, CSV, atau TXT.'
      );
    }
  };

  const handleOptionalOcr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isOcrRunning) return;

    setIsOcrRunning(true);
    setErrorMsg(null);
    setStatusMsg('Menjalankan OCR lokal (tesseract.js)...');
    let worker: TesseractWorker | null = null;

    try {
      const moduleName = 'tesseract.js';
      const mod = (await import(/* @vite-ignore */ moduleName)) as Partial<TesseractModule>;
      let recognizedText = '';

      if (typeof mod.createWorker === 'function') {
        worker = await mod.createWorker('ara');
        const result = await worker.recognize(file);
        recognizedText = result.data.text.trim();
      } else if (typeof mod.recognize === 'function') {
        const result = await mod.recognize(file, 'ara');
        recognizedText = result.data.text.trim();
      } else {
        throw new Error('API createWorker/recognize tesseract.js tidak ditemukan.');
      }

      if (!recognizedText) {
        setStatusMsg('OCR selesai, tetapi tidak ada teks Arab yang terbaca dari gambar.');
      } else {
        setPages((prev) => [
          ...prev,
          {
            page_number: prev.length + 1,
            chapter_title: 'Hasil OCR',
            text_arabic: recognizedText,
            translation_id: '',
          },
        ]);
        setStatusMsg('OCR selesai. Periksa harakat dan lengkapi terjemahan.');
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setStatusMsg(null);
      setErrorMsg(
        `OCR gagal dijalankan: ${detail}. Pastikan paket tesseract.js sudah terpasang ("npm install tesseract.js") dan aset worker/bahasa Arab dapat diakses (pada build produksi Vite, gunakan import statis di package.json).`
      );
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {
          // Abaikan error penutupan worker
        }
      }
      setIsOcrRunning(false);
    }
  };

  const saveToIndexedDb = async () => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (!title.trim()) {
      setErrorMsg('Judul kitab wajib diisi.');
      return;
    }

    const slug = buildSafeSlug(bookId, title);
    if (!slug) {
      setErrorMsg(
        'ID / slug kitab tidak valid (judul non-Latin memerlukan pengisian ID unik huruf/angka, contoh: riyadhus-shalihin).'
      );
      return;
    }

    const validPages = pages.filter((p) => p.text_arabic.trim() || p.translation_id.trim());
    if (validPages.length === 0) {
      setErrorMsg('Tambahkan minimal 1 halaman yang memiliki teks Arab atau terjemahan.');
      return;
    }

    try {
      await db.transaction('rw', db.books, db.book_contents, async () => {
        const existing = await db.books.get(slug);
        const rows: BookContent[] = validPages.map((p, idx) => ({
          id: `${slug}:${p.page_number}:${idx + 1}`,
          book_id: slug,
          page_number: p.page_number,
          paragraph_index: idx + 1,
          chapter_title: p.chapter_title.trim() || `Halaman ${p.page_number}`,
          text_arabic: p.text_arabic,
          text_normalized: normalizeArabic(p.text_arabic),
          translation_id: p.translation_id,
        }));
        const serializedSize = new TextEncoder().encode(JSON.stringify(rows)).length;
        await db.books.put({
          book_id: slug,
          title: title.trim(),
          author: author.trim() || 'Anonim',
          category,
          description: description.trim(),
          total_pages: validPages.length,
          version: existing?.version ?? '1.0.0',
          size_bytes: serializedSize,
          sha256: existing?.sha256 ?? '0'.repeat(64),
          license: existing?.license ?? 'Impor Lokal /admin',
          is_downloaded: 1,
          is_custom: 1,
          last_opened_at: existing?.last_opened_at ?? null,
        });

        await db.book_contents.where('book_id').equals(slug).delete();
        await db.book_contents.bulkAdd(rows);
      });

      setBookId(slug);
      setStatusMsg(`Kitab "${title.trim()}" (${validPages.length} halaman) berhasil disimpan ke IndexedDB.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan kitab ke IndexedDB.');
    }
  };

  const loadBookForEdit = async (book: Book) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const contentRows = await db.book_contents
        .where('book_id')
        .equals(book.book_id)
        .sortBy('page_number');

      setBookId(book.book_id);
      setTitle(book.title);
      setAuthor(book.author);
      setCategory(book.category);
      setDescription(book.description);
      setPages(
        contentRows.length > 0
          ? contentRows.map((c) => ({
              page_number: c.page_number,
              chapter_title: c.chapter_title,
              text_arabic: c.text_arabic,
              translation_id: c.translation_id,
            }))
          : [{ page_number: 1, chapter_title: 'Bab 1', text_arabic: '', translation_id: '' }]
      );
      setStatusMsg(`Kitab "${book.title}" dimuat ke editor (${contentRows.length} halaman).`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data kitab.');
    }
  };

  const deleteSavedBook = async (targetBookId: string, targetTitle: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await db.transaction('rw', db.books, db.book_contents, async () => {
        await db.book_contents.where('book_id').equals(targetBookId).delete();
        await db.books.delete(targetBookId);
      });
      setConfirmDeleteId(null);
      setStatusMsg(`Kitab "${targetTitle}" dihapus dari penyimpanan lokal.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus kitab.');
    }
  };

  const exportStaticJson = () => {
    const slug = buildSafeSlug(bookId, title) || 'kitab-baru';
    triggerJsonDownload(`${slug}.json`, pages);
    setErrorMsg(null);
    setStatusMsg(`File ${slug}.json diunduh. Simpan di folder public/data/books/.`);
  };

  const exportCatalogJson = () => {
    const slug = buildSafeSlug(bookId, title);
    if (!slug || !title.trim()) {
      setErrorMsg('Isi judul dan ID/slug kitab sebelum mengekspor katalog.');
      return;
    }
    const validPages = pages.filter((p) => p.text_arabic.trim() || p.translation_id.trim());
    const catalogEntry: Book = {
      book_id: slug,
      title: title.trim(),
      author: author.trim() || 'Anonim',
      category,
      description: description.trim(),
      total_pages: validPages.length || pages.length,
      version: '1.0.0',
      size_bytes: new TextEncoder().encode(JSON.stringify(validPages)).length,
      sha256: '0'.repeat(64),
      license: 'Dataset Statis (/admin)',
      is_downloaded: 0,
      is_custom: 1,
      last_opened_at: null,
    };
    const mergedCatalog = [
      ...savedBooks.filter((b) => b.book_id !== slug),
      catalogEntry,
    ];
    triggerJsonDownload('books.json', mergedCatalog);
    setErrorMsg(null);
    setStatusMsg('File books.json diunduh. Simpan di folder public/data/books.json.');
  };

  const updatePage = (idx: number, patch: Partial<EditablePage>) => {
    setPages((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const removePage = (idx: number) => {
    setPages((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali"
          className="rounded-xl border border-slate-300 bg-white p-2"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-base font-bold text-slate-900">Admin / Importer Kitab Lokal</h1>
          <p className="text-[11px] text-slate-500">100% sisi klien tanpa server berbayar</p>
        </div>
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

      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-800">1. Metadata Kitab</h2>
        <input
          value={bookId}
          onChange={(e) => setBookId(e.target.value)}
          placeholder="ID unik / slug Latin (contoh: riyadhus-shalihin)"
          className="w-full rounded-xl border border-slate-300 p-2 text-sm"
        />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Judul Kitab"
          className="w-full rounded-xl border border-slate-300 p-2 text-sm"
        />
        <input
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          placeholder="Nama Penulis / Muallif"
          className="w-full rounded-xl border border-slate-300 p-2 text-sm"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as BookCategory)}
          className="w-full rounded-xl border border-slate-300 p-2 text-sm"
        >
          <option value="fiqih">Fiqih</option>
          <option value="hadits">Hadits</option>
          <option value="aqidah">Aqidah</option>
          <option value="tafsir">Tafsir</option>
          <option value="tasawuf">Tasawuf</option>
        </select>
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Deskripsi singkat kitab"
          className="w-full rounded-xl border border-slate-300 p-2 text-sm"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-800">
          <Upload className="h-4 w-4" />
          Upload JSON/CSV/TXT
          <input
            type="file"
            accept=".json,.csv,.txt"
            className="hidden"
            onChange={(e) => void handleFileUpload(e)}
          />
        </label>
        <label
          className={`flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-800 ${
            isOcrRunning ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
          }`}
        >
          <ScanText className="h-4 w-4" />
          {isOcrRunning ? 'Memindai...' : 'OCR Gambar (Opsional)'}
          <input
            type="file"
            accept="image/*"
            disabled={isOcrRunning}
            className="hidden"
            onChange={(e) => void handleOptionalOcr(e)}
          />
        </label>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">
            2. Sunting Konten ({pages.length} Hal)
          </h2>
          <button
            type="button"
            onClick={() =>
              setPages((prev) => [
                ...prev,
                {
                  page_number: prev.length + 1,
                  chapter_title: `Bab ${prev.length + 1}`,
                  text_arabic: '',
                  translation_id: '',
                },
              ])
            }
            className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Hal
          </button>
        </div>

        {pages.map((p, idx) => (
          <div key={idx} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                value={p.page_number}
                onChange={(e) =>
                  updatePage(idx, { page_number: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-16 rounded-lg border border-slate-300 p-1.5 text-xs"
              />
              <input
                value={p.chapter_title}
                onChange={(e) => updatePage(idx, { chapter_title: e.target.value })}
                placeholder="Judul Bab / Sub-bab"
                className="flex-1 rounded-lg border border-slate-300 p-1.5 text-xs"
              />
              <button
                type="button"
                disabled={pages.length <= 1}
                onClick={() => removePage(idx)}
                aria-label="Hapus halaman"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-300 hover:text-red-600 disabled:opacity-30"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              dir="rtl"
              rows={2}
              value={p.text_arabic}
              onChange={(e) => updatePage(idx, { text_arabic: e.target.value })}
              placeholder="Teks Arab bertashkil..."
              className="font-quran w-full rounded-lg border border-slate-300 p-2 text-right text-base"
            />
            <textarea
              rows={2}
              value={p.translation_id}
              onChange={(e) => updatePage(idx, { translation_id: e.target.value })}
              placeholder="Terjemahan Bahasa Indonesia..."
              className="w-full rounded-lg border border-slate-300 p-2 text-xs"
            />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => void saveToIndexedDb()}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-3 text-xs font-semibold text-white"
        >
          <Save className="h-4 w-4" />
          Simpan Lokal
        </button>
        <button
          type="button"
          onClick={exportStaticJson}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-xs font-semibold text-white"
        >
          <Download className="h-4 w-4" />
          Ekspor Isi JSON
        </button>
        <button
          type="button"
          onClick={exportCatalogJson}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-3 text-xs font-semibold text-slate-800"
        >
          <BookOpen className="h-4 w-4" />
          Ekspor books.json
        </button>
      </div>

      {savedBooks.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800">
            3. Kitab Tersimpan ({savedBooks.length})
          </h2>
          <div className="space-y-2">
            {savedBooks.map((book) => (
              <div
                key={book.book_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-slate-900">{book.title}</p>
                  <p className="truncate text-[11px] text-slate-500">
                    {book.book_id} · {book.total_pages} hal
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void loadBookForEdit(book)}
                    className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                  {confirmDeleteId === book.book_id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void deleteSavedBook(book.book_id, book.title)}
                        className="rounded-lg bg-red-600 px-2 py-1.5 text-[11px] font-semibold text-white"
                      >
                        Yakin
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] text-slate-600"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(book.book_id)}
                      aria-label={`Hapus ${book.title}`}
                      className="rounded-lg border border-red-200 bg-white p-1.5 text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}