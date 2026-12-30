import { useState } from 'react';
import { ArrowLeft, Download, Plus, Save, ScanText, Upload } from 'lucide-react';
import { db } from '../db';
import type { BookCategory, BookContent } from '../types/library';
import { normalizeArabic } from '../utils/arabic';

interface EditablePage {
  page_number: number;
  chapter_title: string;
  text_arabic: string;
  translation_id: string;
}

interface TesseractWorkerModule {
  recognize: (image: File, lang: string) => Promise<{ data: { text: string } }>;
}

const COVER_COLORS: Record<BookCategory, string> = {
  fiqih: '#047857',
  hadits: '#0369a1',
  aqidah: '#6d28d9',
  tafsir: '#b45309',
  tasawuf: '#0f766e',
};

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

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();

    try {
      if (file.name.endsWith('.json')) {
        const parsed = JSON.parse(raw) as EditablePage[];
        setPages(
          parsed.map((p, idx) => ({
            page_number: Number(p.page_number) || idx + 1,
            chapter_title: String(p.chapter_title ?? `Bab ${idx + 1}`),
            text_arabic: String(p.text_arabic ?? ''),
            translation_id: String(p.translation_id ?? ''),
          }))
        );
      } else if (file.name.endsWith('.csv')) {
        const lines = raw.split(/\r?\n/).slice(1).filter(Boolean);
        setPages(
          lines.map((line, idx) => {
            const [pg, ch, ar, id] = line.split(',').map((s) => s.replace(/^"|"$/g, '').trim());
            return {
              page_number: Number(pg) || idx + 1,
              chapter_title: ch || `Bab ${idx + 1}`,
              text_arabic: ar || '',
              translation_id: id || '',
            };
          })
        );
      } else {
        const blocks = raw.split(/\n{2,}/).filter((b) => b.trim());
        setPages(
          blocks.map((block, idx) => ({
            page_number: idx + 1,
            chapter_title: `Halaman ${idx + 1}`,
            text_arabic: block.trim(),
            translation_id: '',
          }))
        );
      }
      setStatusMsg(`Berhasil memuat konten dari ${file.name}.`);
    } catch {
      setStatusMsg('Format file tidak valid. Gunakan JSON array, CSV, atau TXT.');
    }
  };

  const handleOptionalOcr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMsg('Menjalankan OCR lokal (memerlukan paket tesseract.js)...');
    try {
      const moduleName = 'tesseract.js';
      const mod = (await import(/* @vite-ignore */ moduleName)) as Partial<TesseractWorkerModule>;
      if (!mod.recognize) throw new Error('API recognize tidak ditemukan.');
      const result = await mod.recognize(file, 'ara');
      setPages((prev) => [
        ...prev,
        {
          page_number: prev.length + 1,
          chapter_title: 'Hasil OCR',
          text_arabic: result.data.text.trim(),
          translation_id: '',
        },
      ]);
      setStatusMsg('OCR selesai. Periksa harakat dan lengkapi terjemahan.');
    } catch {
      setStatusMsg(
        'Paket opsional tesseract.js belum terpasang. Jalankan "npm install tesseract.js" untuk mengaktifkan OCR sisi klien.'
      );
    }
  };

  const saveToIndexedDb = async () => {
    const slug = bookId.trim() || title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (!slug || !title.trim()) {
      setStatusMsg('Judul kitab dan ID kitab wajib diisi.');
      return;
    }

    const validPages = pages.filter((p) => p.text_arabic.trim() || p.translation_id.trim());
    await db.books.put({
      book_id: slug,
      title: title.trim(),
      author: author.trim() || 'Anonim',
      category,
      description: description.trim(),
      cover_color: COVER_COLORS[category],
      total_pages: validPages.length,
      is_downloaded: 1,
      source_label: 'Impor Lokal /admin',
      last_opened_at: null,
    });

    await db.book_contents.where('book_id').equals(slug).delete();
    const rows: BookContent[] = validPages.map((p) => ({
      book_id: slug,
      page_number: p.page_number,
      chapter_title: p.chapter_title,
      text_arabic: p.text_arabic,
      text_normalized: normalizeArabic(p.text_arabic),
      translation_id: p.translation_id,
    }));
    if (rows.length > 0) {
      await db.book_contents.bulkAdd(rows);
    }
    setBookId(slug);
    setStatusMsg(`Kitab "${title}" (${rows.length} halaman) berhasil disimpan ke IndexedDB.`);
  };

  const exportStaticJson = () => {
    const slug = bookId.trim() || 'kitab-baru';
    const blob = new Blob([JSON.stringify(pages, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`File ${slug}.json diunduh. Simpan di folder public/data/books/.`);
  };

  const updatePage = (idx: number, patch: Partial<EditablePage>) => {
    setPages((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="rounded-xl border border-slate-300 bg-white p-2">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-base font-bold text-slate-900">Admin / Importer Kitab Lokal</h1>
          <p className="text-[11px] text-slate-500">100% sisi klien tanpa server berbayar</p>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          {statusMsg}
        </div>
      )}

      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-800">1. Metadata Kitab</h2>
        <input
          value={bookId}
          onChange={(e) => setBookId(e.target.value)}
          placeholder="ID unik / slug (contoh: riyadhus-shalihin)"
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
        <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-800">
          <ScanText className="h-4 w-4" />
          OCR Gambar (Opsional)
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleOptionalOcr(e)}
          />
        </label>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">2. Sunting Konten ({pages.length} Hal)</h2>
          <button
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
            <div className="flex gap-2">
              <input
                type="number"
                value={p.page_number}
                onChange={(e) => updatePage(idx, { page_number: Number(e.target.value) || 1 })}
                className="w-16 rounded-lg border border-slate-300 p-1.5 text-xs"
              />
              <input
                value={p.chapter_title}
                onChange={(e) => updatePage(idx, { chapter_title: e.target.value })}
                placeholder="Judul Bab / Sub-bab"
                className="flex-1 rounded-lg border border-slate-300 p-1.5 text-xs"
              />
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

      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => void saveToIndexedDb()}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-3 text-xs font-semibold text-white"
        >
          <Save className="h-4 w-4" />
          Simpan Lokal
        </button>
        <button
          onClick={exportStaticJson}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-3 text-xs font-semibold text-white"
        >
          <Download className="h-4 w-4" />
          Ekspor JSON Statis
        </button>
      </div>
    </div>
  );
}