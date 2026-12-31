import { z } from 'zod';
import type { LlmResult } from '../types/ai';
import type { AiProvider } from '../types/preferences';

const REQUEST_TIMEOUT_MS = 15_000;

const LlmStructuredAnswerSchema = z.object({
  summary_id: z.string().min(1),
  used_source_ids: z.array(z.string()).default([]),
});

export interface LlmRequestParams {
  provider: AiProvider;
  model: string;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
}

function stripJsonCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  return undefined;
}

function extractGeminiText(payload: unknown): string | null {
  const schema = z.object({
    candidates: z.array(
      z.object({
        content: z.object({
          parts: z.array(z.object({ text: z.string().optional() })).min(1),
        }),
      }),
    ).min(1),
  });
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return null;
  return parsed.data.candidates[0].content.parts.map((p) => p.text ?? '').join('');
}

function extractGroqText(payload: unknown): string | null {
  const schema = z.object({
    choices: z.array(
      z.object({
        message: z.object({
          content: z.string(),
        }),
      }),
    ).min(1),
  });
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return null;
  return parsed.data.choices[0].message.content;
}

export async function callLlmJson(params: LlmRequestParams): Promise<LlmResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      errorCode: 'OFFLINE',
      message: 'Perangkat sedang offline. Menampilkan hasil rujukan lokal.',
    };
  }

  if (!params.apiKey.trim() || !params.model.trim()) {
    return {
      ok: false,
      errorCode: 'MISSING_CONFIG',
      message: 'Model atau API Key AI belum diatur di Pengaturan.',
    };
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    let response: Response;

    if (params.provider === 'gemini') {
      const encodedModel = encodeURIComponent(params.model.trim());
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent`;
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey.trim(),
        },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: params.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
        signal: controller.signal,
      });
    } else {
      response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: params.model.trim(),
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: params.systemPrompt },
            { role: 'user', content: params.userPrompt },
          ],
        }),
        signal: controller.signal,
      });
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        errorCode: 'INVALID_KEY',
        message: 'API Key tidak valid atau akses ditolak. Periksa pengaturan kunci API.',
      };
    }

    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfter(response.headers.get('Retry-After'));
      return {
        ok: false,
        errorCode: 'RATE_LIMIT',
        retryAfterSeconds,
        message: retryAfterSeconds
          ? `Batas permintaan tercapai. Coba lagi dalam ${retryAfterSeconds} detik.`
          : 'Batas permintaan API tercapai. Menampilkan rujukan lokal.',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: `Gagal menghubungi penyedia AI (HTTP ${response.status}).`,
      };
    }

    const payload: unknown = await response.json();
    const rawText = params.provider === 'gemini'
      ? extractGeminiText(payload)
      : extractGroqText(payload);

    if (!rawText) {
      return {
        ok: false,
        errorCode: 'INVALID_RESPONSE',
        message: 'Respons AI kosong atau tidak sesuai format.',
      };
    }

    const cleanedJson = stripJsonCodeFence(rawText);
    const parsedRaw: unknown = JSON.parse(cleanedJson);
    const validated = LlmStructuredAnswerSchema.safeParse(parsedRaw);

    if (!validated.success) {
      return {
        ok: false,
        errorCode: 'INVALID_RESPONSE',
        message: 'Format JSON jawaban AI tidak valid. Menampilkan rujukan lokal.',
      };
    }

    return { ok: true, data: validated.data };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        errorCode: 'TIMEOUT',
        message: 'Permintaan ke AI melewati batas 15 detik. Menampilkan rujukan lokal.',
      };
    }
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Terjadi gangguan jaringan saat menghubungi penyedia AI.',
    };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}
