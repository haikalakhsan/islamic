export type BookCategory = 'fiqih' | 'hadits' | 'aqidah' | 'tafsir' | 'tasawuf';
export type SearchScope = 'all' | 'quran' | string; // string = book_id spesifik

export interface Book {
  book_id: string;
  title: string;
  title_arabic?: string;
  category: BookCategory;
  author: string;
  description: string;
  cover_url?: string;
  total_pages: number;
  version: string;                    // contoh: "1.0.0"
  size_bytes: number;
  sha256: string;
  license: string;
  source_url?: string;
  is_downloaded: 0 | 1;
  is_custom: 0 | 1;                   // 1 jika ditambahkan via /admin
  last_opened_at: string | null;      // ISO UTC
}

export interface BookContent {
  id: string;                         // deterministik: `${book_id}:${page_number}:${paragraph_index}`
  book_id: string;
  page_number: number;
  paragraph_index: number;
  chapter_title: string;
  subchapter_title?: string;
  text_arabic: string;                // teks asli bertashkil
  text_normalized: string;            // hasil normalizeArabic()
  text_search_imla?: string;          // opsional padanan Imla'i untuk FTS
  translation_id: string;
}

export interface SearchHistoryItem {
  id?: number;
  query: string;
  scope: SearchScope;
  searched_at: string;                // ISO UTC
}

export interface SearchResultItem {
  id: string;
  target_type: 'quran' | 'book';
  target_id?: string;
  sourceType?: 'quran' | 'book';
  title: string;
  subtitle: string;
  text_arabic: string;
  translation_id: string;
  page_number: number;
  surah_number?: number;
  ayah_number?: number;
  book_id?: string;
  score?: number;
}
