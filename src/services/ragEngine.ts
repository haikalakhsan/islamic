import { db } from '../db';
import type { RagCitation, RagResponse } from '../types/ai';
import type { SearchScope } from '../types/library';
import type { AiProvider } from '../types/preferences';
import {
  isFtsIndexEmpty,
  searchIbarat,
  syncFtsIndexFromDb,
  type IbaratSearchHit,
} from './ftsEngine';
import { callLlmJson } from './llmClient';

const MAX_CONTEXT_CHUNKS = 5;
const MAX_CONTEXT_CHARS = 5_200; // konservatif ~1.500 token untuk batas TPM free tier
const MIN_RELEVANCE_SCORE = 0.5;

const SYSTEM_PROMPT = [
  "Anda adalah asisten ringkasan referensi kitab kuning dan Al-Qur'an berbahasa Indonesia.",
  'ATURAN KETAT:',
  '1. Jawab HANYA berdasarkan potongan rujukan bernomor ID yang diberikan pada pesan pengguna.',
  "2. DILARANG menulis ulang, mengutip, atau memodifikasi teks Arab maupun ayat Al-Qur'an.",
  '3. Kembalikan JSON valid saja dengan struktur: {"summary_id": "ringkasan bahasa Indonesia", "used_source_ids": ["id1", "id2"]}.',
  '4. Jika konteks tidak cukup menjawab pertanyaan, jelaskan secara singkat bahwa referensi terunduh tidak membahasnya dan kembalikan used_source_ids kosong.',
].join('\n');

export interface AskKitabParams {
  question: string;
  scope?: SearchScope;
  provider: AiProvider | null;
  model: string | null;
  apiKey: string | null;
}

async function hydrateCitationsFromDb(hits: ReadonlyArray<IbaratSearchHit>): Promise<RagCitation[]> {
  const citations: RagCitation[] = [];

  for (const hit of hits) {
    if (hit.target_type === 'book') {
      const content = await db.book_contents.get(hit.source_id);
      if (!content) continue;
      const book = await db.books.get(content.book_id);
      const bookTitle = book?.title ?? content.book_id;
      citations.push({
        source_id: content.id,
        target_type: 'book',
        book_id: content.book_id,
        page_number: content.page_number,
        title_label: `${bookTitle} • Hal ${content.page_number}`,
        text_arabic: content.text_arabic,
        translation_id: content.translation_id,
        score: hit.score,
      });
    } else {
      const verse = await db.verses.get(hit.source_id);
      if (!verse) continue;
      const surah = await db.surahs.get(verse.surah_number);
      const surahTitle = surah?.name_simple ?? `Surat ${verse.surah_number}`;
      citations.push({
        source_id: verse.verse_key,
        target_type: 'quran',
        page_number: verse.page_number,
        title_label: `${surahTitle} ${verse.verse_key} • Hal ${verse.page_number}`,
        text_arabic: verse.text_uthmani,
        translation_id: verse.translation_id,
        score: hit.score,
      });
    }
  }

  return citations;
}

function selectWithinTokenBudget(citations: ReadonlyArray<RagCitation>): RagCitation[] {
  const selected: RagCitation[] = [];
  let usedChars = 0;

  for (const c of citations) {
    if (selected.length >= MAX_CONTEXT_CHUNKS) break;
    const chunkText = `[${c.source_id}] ${c.title_label}\n${c.translation_id}`;
    if (selected.length > 0 && usedChars + chunkText.length > MAX_CONTEXT_CHARS) {
      break;
    }
    selected.push(c);
    usedChars += chunkText.length;
  }

  return selected;
}

export async function askKitabWithLocalRag(params: AskKitabParams): Promise<RagResponse> {
  if (isFtsIndexEmpty()) {
    await syncFtsIndexFromDb();
  }

  const searchResult = searchIbarat(params.question, {
    scope: params.scope ?? 'all',
    limit: MAX_CONTEXT_CHUNKS,
    minScore: MIN_RELEVANCE_SCORE,
  });

  if (searchResult.hits.length === 0) {
    return {
      status: 'no_reference',
      provider: params.provider,
      summary_id: null,
      citations: [],
    };
  }

  const hydrated = await hydrateCitationsFromDb(searchResult.hits);
  const contextCitations = selectWithinTokenBudget(hydrated);

  if (contextCitations.length === 0) {
    return {
      status: 'no_reference',
      provider: params.provider,
      summary_id: null,
      citations: [],
    };
  }

  if (!params.provider || !params.model || !params.apiKey) {
    return {
      status: 'fallback_local',
      provider: params.provider,
      summary_id: null,
      citations: contextCitations,
      errorCode: 'MISSING_CONFIG',
      errorMessage: 'Provider, model, atau API Key belum dikonfigurasi. Menampilkan rujukan lokal.',
    };
  }

  const contextBlock = contextCitations
    .map((c) => `ID: ${c.source_id}\nSumber: ${c.title_label}\nTerjemahan: ${c.translation_id}`)
    .join('\n\n---\n\n');

  const userPrompt = `Pertanyaan: ${params.question.trim()}\n\nPotongan Rujukan Lokal:\n${contextBlock}`;

  const llmRes = await callLlmJson({
    provider: params.provider,
    model: params.model,
    apiKey: params.apiKey,
    systemPrompt: SYSTEM_PROMPT,
    userPrompt,
  });

  if (!llmRes.ok) {
    return {
      status: 'fallback_local',
      provider: params.provider,
      summary_id: null,
      citations: contextCitations,
      errorCode: llmRes.errorCode,
      errorMessage: llmRes.message,
      retryAfterSeconds: llmRes.retryAfterSeconds,
    };
  }

  const allowedIds = new Set(contextCitations.map((c) => c.source_id));
  const verifiedIds = llmRes.data.used_source_ids.filter((id) => allowedIds.has(id));
  const finalCitations =
    verifiedIds.length > 0
      ? contextCitations.filter((c) => verifiedIds.includes(c.source_id))
      : contextCitations;

  return {
    status: 'ok',
    provider: params.provider,
    summary_id: llmRes.data.summary_id,
    citations: finalCitations,
  };
}