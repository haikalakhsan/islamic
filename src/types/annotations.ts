export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';
export type AnnotationTargetType = 'quran' | 'book';

export interface Bookmark {
  id: string;                         // UUID v4
  target_type: AnnotationTargetType;
  target_id: string;                  // quran: verse_key; book: BookContent.id
  page_number: number;
  label?: string;
  is_deleted: 0 | 1;                  // tombstone untuk sinkronisasi/merge
  deleted_at: string | null;
  created_at: string;                 // ISO UTC
  updated_at: string;                 // ISO UTC
}

export interface Highlight {
  id: string;                         // UUID v4
  target_type: AnnotationTargetType;
  target_id: string;                  // quran: verse_key; book: BookContent.id
  page_number: number;
  start_offset: number;
  end_offset: number;
  quote_text: string;
  color: HighlightColor;
  note?: string;
  is_deleted: 0 | 1;                  // tombstone
  deleted_at: string | null;
  created_at: string;                 // ISO UTC
  updated_at: string;                 // ISO UTC
}
