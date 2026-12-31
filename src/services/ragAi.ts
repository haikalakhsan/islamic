import type { SearchResultItem } from '../types/library';
import type { AiProvider } from '../types/preferences';
import { searchIbarat } from './searchEngine';

export interface AskBookResult {
  answer: string;
  references: SearchResultItem[];
  provider: Exclude<AiProvider, null>;
  model: string;
  groundedFound: boolean;
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { message?: string };
}

interface GroqResponsePayload {
  choices?: Array<{
    message?: { content?: string };
  }>;
  error?: { message?: string };
}

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GROQ_MODEL = 'openai/gpt-oss-120b';

const SYSTEM_RULES = [
  'Anda adalah asisten kajian kitab Islam berbasis RAG lokal.',
  'Jawab pertanyaan pengguna dalam Bahasa Indonesia HANYA berdasarkan kutipan ibarat/ayat yang dilampirkan.',
  'DILARANG mengubah teks Arab, harakat, tanda waqaf, terjemahan resmi Al-Qur\'an, atau jadwal sholat.',
  'Wajib cantumkan rujukan nama kitab/surat dan nomor halaman di setiap poin penjelasan.',
  'Jika konteks tidak cukup atau tidak relevan, nyatakan dengan jujur bahwa referensi belum tersedia pada kitab yang terunduh di perangkat.',
].join(' ');

function buildContextPrompt(question: string, references: SearchResultItem[]): string {
  const formatted = references
    .map(
      (item, idx) =>
        `[Rujukan ${idx + 1}] ${item.title} (${item.subtitle})\nTeks Arab: ${item.text_arabic}\nTerjemahan: ${item.translation_id}`
    )
    .join('\n\n');

  return `Pertanyaan pengguna: "${question}"\n\nKonteks ibarat lokal:\n${formatted}\n\nRingkas jawaban secara jelas, terstruktur, dan sertakan rujukan [Rujukan X] beserta judul dan nomor halaman.`;
}

async function callGeminiApi(apiKey: string, userPrompt: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_RULES }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    }),
  });

  const data = (await res.json()) as GeminiResponsePayload;
  if (!res.ok) {
    throw new Error(data.error?.message ?? `Gemini API error (${res.status})`);
  }

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error('Respons Gemini API kosong.');
  return text;
}

async function callGroqApi(apiKey: string, userPrompt: string): Promise<string> {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_RULES },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  const data = (await res.json()) as GroqResponsePayload;
  if (!res.ok) {
    throw new Error(data.error?.message ?? `Groq API error (${res.status})`);
  }

  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Respons Groq API kosong.');
  return text;
}

export async function askBookWithLocalRag(
  question: string,
  scope: string,
  provider: AiProvider,
  apiKey: string | null
): Promise<AskBookResult> {
  if (!provider || !apiKey?.trim()) {
    throw new Error('Atur provider dan AI API Key terlebih dahulu di menu Setelan.');
  }

  const references = (await searchIbarat(question, scope, true)).slice(0, 5);
  const model = provider === 'gemini' ? GEMINI_MODEL : GROQ_MODEL;

  if (references.length === 0) {
    return {
      answer:
        'Referensi terkait pertanyaan tersebut belum ditemukan pada kitab atau ayat yang terunduh di perangkat Anda. Coba gunakan kata kunci lain atau unduh kitab tambahan.',
      references: [],
      provider,
      model,
      groundedFound: false,
    };
  }

  const userPrompt = buildContextPrompt(question, references);
  const answer =
    provider === 'gemini'
      ? await callGeminiApi(apiKey.trim(), userPrompt)
      : await callGroqApi(apiKey.trim(), userPrompt);

  return {
    answer,
    references,
    provider,
    model,
    groundedFound: true,
  };
}