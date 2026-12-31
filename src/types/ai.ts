import type { AnnotationTargetType } from './annotations';
import type { AiProvider } from './preferences';

export type LlmErrorCode =
  | 'OFFLINE'
  | 'MISSING_CONFIG'
  | 'INVALID_KEY'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'INVALID_RESPONSE';

export interface LlmStructuredAnswer {
  summary_id: string;
  used_source_ids: string[];
}

export type LlmResult =
  | { ok: true; data: LlmStructuredAnswer }
  | { ok: false; errorCode: LlmErrorCode; message: string; retryAfterSeconds?: number };

export interface RagCitation {
  source_id: string;                  // verse_key atau BookContent.id
  target_type: AnnotationTargetType;
  book_id?: string;
  page_number: number;
  title_label: string;                // contoh: "Safinatun Najah • Hal 12"
  text_arabic: string;                // disuntikkan langsung dari IndexedDB
  translation_id: string;             // disuntikkan langsung dari IndexedDB
  score: number;
}

export interface RagResponse {
  status: 'ok' | 'no_reference' | 'fallback_local';
  provider: AiProvider | null;
  summary_id: string | null;
  citations: RagCitation[];           // hanya berisi kutipan resmi dari DB lokal
  errorCode?: LlmErrorCode;
  errorMessage?: string;
  retryAfterSeconds?: number;
}
