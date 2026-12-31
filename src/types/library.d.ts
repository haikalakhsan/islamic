export type ReaderTheme = 'light' | 'sepia' | 'dark';
export type BookCategory = 'fiqih' | 'hadits' | 'aqidah' | 'tafsir' | 'tasawuf';
export type AnnotationTargetType = 'quran' | 'book';
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';
export type AiProvider = 'gemini' | 'groq' | null;

export interface Book {
  book_id: string;
  title: string;
  title_arabic?: string;
  author: string;
  category: BookCategory;
  description: string;
  cover_color: string;
  cover_url?: string;
  total_pages: number;
  is_downloaded: 0 | 1; // IndexedDB tidak dapat mengindeks boolean
  source_label: string;
  source_url?: string;
  last_opened_at: string | null;
}

export interface BookContent {
  id?: number;
  book_id: string;
  page_number: number;
  chapter_title: string;
  text_arabic: string;
  text_normalized: string;
  translation_id: string;
}

export interface Bookmark {
  id: string; // contoh: "quran:78:1" atau "book:ihya-ulumiddin:1"
  target_type: AnnotationTargetType;
  target_id: string;
  title: string;
  subtitle: string;
  page_number: number;
  label?: string;
  surah_number?: number;
  book_id?: string;
  created_at: string;
  updated_at: string;
}

export interface Highlight {
  id: string; // contoh: "hl:quran:78:1" atau "hl:book:ihya-ulumiddin:1"
  target_type: AnnotationTargetType;
  target_id: string;
  color: HighlightColor;
  excerpt: string;
  note?: string;
  page_number: number;
  surah_number?: number;
  book_id?: string;
  created_at: string;
  updated_at: string;
}

export interface SearchHistoryItem {
  id?: number;
  query: string;
  scope: string; // 'all' | 'quran' | book_id
  searched_at: string;
}

export interface SearchResultItem {
  id: string;
  target_type: AnnotationTargetType;
  target_id: string;
  title: string;
  subtitle: string;
  text_arabic: string;
  translation_id: string;
  page_number: number;
  surah_number?: number;
  book_id?: string;
  score: number;
}