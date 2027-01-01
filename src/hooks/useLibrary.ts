import { useCallback, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteDownloadedBook } from '../db';
import type { Book, BookContent } from '../types/library';
import { normalizeArabic, toImlaSearchText } from '../utils/arabic';
import { upsertBookIntoFts } from '../services/ftsEngine';
import { verifyChecksum } from '../services/checksum';
import { stripAllHtml } from '../utils/sanitize';

export function useLibrary() {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const books = useLiveQuery(() => db.books.orderBy('title').toArray(), []) ?? [];

  const downloadBook = useCallback(async (book: Book) => {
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

      const rawText = await res.text();
      if (book.sha256 && !/^0+$/.test(book.sha256)) {
        const valid = await verifyChecksum(rawText, book.sha256);
        if (!valid) {
          throw new Error(`Verifikasi checksum SHA-256 gagal untuk "${book.title}".`);
        }
      }

      const raw: unknown = JSON.parse(rawText);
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
          typeof record.translation_id === 'string' ? stripAllHtml(record.translation_id) : '';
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
          text_search_imla:
            typeof record.text_search_imla === 'string' && record.text_search_imla.trim()
              ? record.text_search_imla
              : toImlaSearchText(textArabic),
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

      upsertBookIntoFts(normalizedRows);
      setStatusMsg(`Kitab "${book.title}" (${normalizedRows.length} bagian) siap dibaca offline.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh kitab.');
    } finally {
      setDownloadingId(null);
    }
  }, []);

  const removeBook = useCallback(async (bookId: string) => {
    await deleteDownloadedBook(bookId);
    setStatusMsg('Unduhan kitab dihapus dari penyimpanan lokal.');
  }, []);

  return {
    books,
    downloadingId,
    statusMsg,
    errorMsg,
    clearMessages: () => {
      setStatusMsg(null);
      setErrorMsg(null);
    },
    downloadBook,
    removeBook,
  };
}
