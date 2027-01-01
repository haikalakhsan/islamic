import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { z } from 'zod';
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
import { sha256Hex } from '../services/checksum';
import { removeBookFromFts, upsertBookIntoFts } from '../services/ftsEngine';
import { normalizeArabic, toImlaSearchText } from '../utils/arabic';
import { nowUtcIso } from '../utils/date';
import { stripAllHtml } from '../utils/sanitize';

interface EditablePage {
  page_number: number;
  chapter_title: string;
  text_arabic: string;
  translation_id: string;
}

const ImportedPageSchema = z.object({
  page_number: z.coerce.number().int().min(1).optional(),
  chapter_title: z.string().optional(),
  text_arabic: z.string().optional(),
  translation_id: z.string().optional(),
});

const ImportedBookJsonSchema = z.array(ImportedPageSchema).min(1);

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

function triggerJsonDownload(filename: string, rawJson: string): void {
  const blob = new Blob([rawJson], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Membangun array BookContent deterministik dengan ID:
 * `${book_id}:${page_number}:${paragraph_index}` (indeks direset per halaman).
 */
function buildBookContentRows(slug: string, validPages: EditablePage[]): BookContent[] {
  const counterByPage = new Map<number, number>();
  return validPages.map((p) => {
    const pageNum = Math.max(1, Math.trunc(p.page_number));
    const paragraphIdx = (counterByPage.get(pageNum) ?? 0) + 1;
    counterByPage.set(pageNum, paragraphIdx);

    const cleanArabic = stripAllHtml(p.text_arabic);
    const cleanTranslation = stripAllHtml(p.translation_id);
    const cleanChapter = stripAllHtml(p.chapter_title) || `Halaman ${pageNum}`;

    return {
      id: `${slug}:${pageNum}:${paragraphIdx}`,
      book_id: slug,
      page_number: pageNum,
      paragraph_index: paragraphIdx,
      chapter_title: cleanChapter,
      text_arabic: cleanArabic,
      text_normalized: normalizeArabic(cleanArabic),
      text_search_imla: toImlaSearchText(cleanArabic),
      translation_id: cleanTranslation,
    };
  });
}

export function AdminImporter({ onBack }: { onBack: () => void }) {
  const [bookId, setBookId] = useState('');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [category, setCategory] = useState<BookCategory>('fiqih');
  const [description, setDescription] = useState('');
  const [license, setLicense] = useState('Domain Publik / Impor Lokal');
  const [sourceUrl, setSourceUrl] = useState('');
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
        const validated = ImportedBookJsonSchema.safeParse(parsed);
        if (!validated.success) {
          throw new Error(
            'Struktur JSON tidak valid. Harus berupa array berisi objek halaman (page_number, chapter_title, text_arabic, translation_id).',
          );
        }
        nextPages = validated.data.map((item, idx) => ({
          page_number: item.page_number ?? idx + 1,
          chapter_title: stripAllHtml(item.chapter_title ?? '') || `Bab ${idx + 1}`,
          text_arabic: stripAllHtml(item.text_arabic ?? ''),
          translation_id: stripAllHtml(item.translation_id ?? ''),
        }));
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
            page_number: Number.isFinite(pgNum) && pgNum > 0 ? Math.trunc(pgNum) : idx + 1,
            chapter_title: stripAllHtml(cols[1] ?? '') || `Bab ${idx + 1}`,
            text_arabic: stripAllHtml(cols[2] ?? ''),
            translation_id: stripAllHtml(cols[3] ?? ''),
          };
        });
      } else {
        const blocks = raw
          .replace(/^\uFEFF/, '')
          .split(/\r?\n\s*\r?\n/)
          .map((b) => stripAllHtml(b))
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
      setStatusMsg(`Berhasil memuat ${nextPages.length} entri dari ${file.name}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Format file tidak valid. Gunakan JSON array, CSV, atau TXT.',
      );
    }
  };

  const handleOptionalOcr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isOcrRunning) return;

    setIsOcrRunning(true);
    setErrorMsg(null);
    setStatusMsg('Memuat modul OCR eksperimental (tesseract.js)...');
    let worker: {
      recognize: (img: File) => Promise<{ data: { text: string } }>;
      terminate: () => Promise<unknown>;
    } | null = null;

    try {
      const { createWorker } = await import('tesseract.js');
      worker = await createWorker('ara');
      const result = await worker.recognize(file);
      const recognizedText = stripAllHtml(result.data.text);

      if (!recognizedText) {
        setStatusMsg('OCR selesai, tetapi tidak ada teks Arab yang terbaca dari gambar.');
      } else {
        setPages((prev) => [
          ...prev,
          {
            page_number:
              prev.length > 0 ? Math.max(...prev.map((item) => item.page_number)) + 1 : 1,
            chapter_title: 'Hasil OCR (Perlu Tinjauan)',
            text_arabic: recognizedText,
            translation_id: '',
          },
        ]);
        setStatusMsg(
          'OCR selesai. Periksa kembali teks & harakat secara manual sebelum disimpan/diekspor.',
        );
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setStatusMsg(null);
      setErrorMsg(
        `OCR eksperimental gagal: ${detail}. Pastikan koneksi internet tersedia pada pemuatan pertama model bahasa Arab (ara.traineddata).`,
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

    const cleanTitle = stripAllHtml(title);
    if (!cleanTitle) {
      setErrorMsg('Judul kitab wajib diisi.');
      return;
    }

    const slug = buildSafeSlug(bookId, cleanTitle);
    if (!slug) {
      setErrorMsg(
        'ID / slug kitab tidak valid (judul non-Latin memerlukan pengisian ID huruf/angka, contoh: riyadhus-shalihin).',
      );
      return;
    }

    const validPages = pages.filter((p) => p.text_arabic.trim() || p.translation_id.trim());
    if (validPages.length === 0) {
      setErrorMsg('Tambahkan minimal 1 paragraf/halaman yang memiliki teks Arab atau terjemahan.');
      return;
    }

    try {
      const rows = buildBookContentRows(slug, validPages);
      const serialized = JSON.stringify(rows, null, 2);
      const sizeBytes = new TextEncoder().encode(serialized).length;
      const hash = await sha256Hex(serialized);
      const totalPages = Math.max(1, ...rows.map((r) => r.page_number));

      await db.transaction('rw', db.books, db.book_contents, async () => {
        const existing = await db.books.get(slug);
        await db.books.put({
          book_id: slug,
          title: cleanTitle,
          author: stripAllHtml(author) || 'Anonim',
          category,
          description: stripAllHtml(description),
          total_pages: totalPages,
          version: existing?.version ?? '1.0.0',
          size_bytes: sizeBytes,
          sha256: hash,
          license: stripAllHtml(license) || 'Impor Lokal /admin',
          source_url: stripAllHtml(sourceUrl) || undefined,
          is_downloaded: 1,
          is_custom: 1,
          last_opened_at: existing?.last_opened_at ?? null,
        });

        await db.book_contents.where('book_id').equals(slug).delete();
        await db.book_contents.bulkAdd(rows);
      });

      upsertBookIntoFts(rows);
      setBookId(slug);
      setStatusMsg(
        `Kitab "${cleanTitle}" (${rows.length} paragraf / ${totalPages} hal) disimpan & diindeks ke Cari Ibarat. SHA-256: ${hash.slice(0, 12)}...`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan kitab ke IndexedDB.');
    }
  };

  const loadBookForEdit = async (book: Book) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const rawRows = await db.book_contents
        .where('book_id')
        .equals(book.book_id)
        .toArray();
      const contentRows = rawRows.sort((a, b) =>
        a.page_number !== b.page_number
          ? a.page_number - b.page_number
          : a.paragraph_index - b.paragraph_index,
      );

      setBookId(book.book_id);
      setTitle(book.title);
      setAuthor(book.author);
      setCategory(book.category);
      setDescription(book.description);
      setLicense(book.license);
      setSourceUrl(book.source_url ?? '');
      setPages(
        contentRows.length > 0
          ? contentRows.map((c) => ({
            page_number: c.page_number,
            chapter_title: c.chapter_title,
            text_arabic: c.text_arabic,
            translation_id: c.translation_id,
          }))
          : [{ page_number: 1, chapter_title: 'Bab 1', text_arabic: '', translation_id: '' }],
      );
      setStatusMsg(`Kitab "${book.title}" dimuat ke editor (${contentRows.length} paragraf).`);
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
      removeBookFromFts(targetBookId);
      setConfirmDeleteId(null);
      setStatusMsg(`Kitab "${targetTitle}" dihapus dari penyimpanan lokal dan indeks pencarian.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus kitab.');
    }
  };

  const exportStaticJson = async () => {
    const cleanTitle = stripAllHtml(title);
    const slug = buildSafeSlug(bookId, cleanTitle) || 'kitab-baru';
    const validPages = pages.filter((p) => p.text_arabic.trim() || p.translation_id.trim());
    if (validPages.length === 0) {
      setErrorMsg('Tambahkan minimal 1 paragraf sebelum mengekspor JSON.');
      return;
    }
    const rows = buildBookContentRows(slug, validPages);
    const jsonText = JSON.stringify(rows, null, 2);
    const hash = await sha256Hex(jsonText);
    triggerJsonDownload(`${slug}.json`, jsonText);
    setErrorMsg(null);
    setStatusMsg(
      `File ${slug}.json diunduh. Simpan ke public/data/books/ dan perbarui checksums.json (SHA-256: ${hash}).`,
    );
  };

  const exportCatalogJson = async () => {
    const cleanTitle = stripAllHtml(title);
    const slug = buildSafeSlug(bookId, cleanTitle);
    if (!slug || !cleanTitle) {
      setErrorMsg('Isi judul dan ID/slug kitab sebelum mengekspor katalog.');
      return;
    }
    const validPages = pages.filter((p) => p.text_arabic.trim() || p.translation_id.trim());
    if (validPages.length === 0) {
      setErrorMsg('Tambahkan minimal 1 paragraf sebelum mengekspor katalog.');
      return;
    }
    const rows = buildBookContentRows(slug, validPages);
    const serialized = JSON.stringify(rows, null, 2);
    const hash = await sha256Hex(serialized);
    const sizeBytes = new TextEncoder().encode(serialized).length;
    const totalPages = Math.max(1, ...rows.map((r) => r.page_number));

    const catalogEntry: Book = {
      book_id: slug,
      title: cleanTitle,
      author: stripAllHtml(author) || 'Anonim',
      category,
      description: stripAllHtml(description),
      total_pages: totalPages,
      version: '1.0.0',
      size_bytes: sizeBytes,
      sha256: hash,
      license: stripAllHtml(license) || 'Dataset Statis (/admin)',
      source_url: stripAllHtml(sourceUrl) || undefined,
      is_downloaded: 0,
      is_custom: 1,
      last_opened_at: null,
    };
    const mergedCatalog = {
      schema_version: 3,
      updated_at: nowUtcIso(),
      books: [...savedBooks.filter((b) => b.book_id !== slug), catalogEntry],
    };
    triggerJsonDownload('index.json', JSON.stringify(mergedCatalog, null, 2));
    setErrorMsg(null);
    setStatusMsg('File index.json diunduh. Simpan di folder public/data/books/index.json.');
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
          <p className="text-[11px] text-slate-500">100% sisi klien · dikontrol VITE_ENABLE_ADMIN</p>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <span className="break-all">{statusMsg}</span>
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
        <input
          value={license}
          onChange={(e) => setLicense(e.target.value)}
          placeholder="Lisensi / Status Hak Cipta (mis. Domain Publik)"
          className="w-full rounded-xl border border-slate-300 p-2 text-xs"
        />
        <input
          value={sourceUrl}
          onChange={(e) => setSourceUrl(e.target.value)}
          placeholder="URL Sumber (opsional)"
          className="w-full rounded-xl border border-slate-300 p-2 text-xs"
        />
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Deskripsi singkat kitab"
          className="w-full rounded-xl border border-slate-300 p-2 text-sm"
        />
      </div>

      <div className="space-y-2">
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
            className={`flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 py-2.5 text-xs font-semibold text-amber-900 ${isOcrRunning ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
              }`}
          >
            <ScanText className="h-4 w-4" />
            {isOcrRunning ? 'Memindai...' : 'OCR (Eksperimental)'}
            <input
              type="file"
              accept="image/*"
              disabled={isOcrRunning}
              className="hidden"
              onChange={(e) => void handleOptionalOcr(e)}
            />
          </label>
        </div>
        <p className="text-[11px] text-slate-500">
          Catatan: Fitur OCR (Tesseract.js, di-<em>lazy load</em>) bersifat eksperimental; hasil
          baca teks Arab berharakat padat wajib ditinjau manual sebelum dirilis.
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">
            2. Sunting Paragraf ({pages.length})
          </h2>
          <button
            type="button"
            onClick={() =>
              setPages((prev) => [
                ...prev,
                {
                  page_number: prev.length > 0 ? prev[prev.length - 1].page_number + 1 : 1,
                  chapter_title: `Bab ${prev.length + 1}`,
                  text_arabic: '',
                  translation_id: '',
                },
              ])
            }
            className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Entri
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
                aria-label="Hapus entri"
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
              placeholder="Terjemahan Bahasa Indonesia (draf AI wajib ditinjau manusia)..."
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
          onClick={() => void exportStaticJson()}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-xs font-semibold text-white"
        >
          <Download className="h-4 w-4" />
          Ekspor Isi JSON
        </button>
        <button
          type="button"
          onClick={() => void exportCatalogJson()}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-3 text-xs font-semibold text-slate-800"
        >
          <BookOpen className="h-4 w-4" />
          Ekspor index.json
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