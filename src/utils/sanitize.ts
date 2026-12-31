import DOMPurify from 'dompurify';

const SAFE_READER_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li', 'blockquote', 'code', 'h3', 'h4',
];

/**
 * Sanitasi konten kitab hasil impor atau keluaran Markdown/HTML LLM.
 */
export function sanitizeRichText(dirtyHtml: string): string {
  return DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS: SAFE_READER_TAGS,
    ALLOWED_ATTR: [],
    KEEP_CONTENT: true,
  });
}

/**
 * Membersihkan seluruh tag HTML (mis. tag <sup> footnote pada terjemahan).
 */
export function stripAllHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
    KEEP_CONTENT: true,
  }).trim();
}
