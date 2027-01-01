import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { db } from '../db';
import type { RagCitation, RagResponse } from '../types/ai';
import type { SearchResultItem } from '../types/library';
import type { UserPreferences } from '../types/preferences';
import { isFtsIndexEmpty, syncFtsIndexFromDb } from '../services/ftsEngine';
import { askKitabWithLocalRag } from '../services/ragEngine';
import { stripAllHtml } from '../utils/sanitize';

interface AskBookAIProps {
  prefs: UserPreferences;
  initialQuestion?: string;
  onBack: () => void;
  onOpenSettings: () => void;
  onOpenReference: (item: SearchResultItem) => void;
}

function citationToSearchResult(citation: RagCitation): SearchResultItem {
  const [titlePart, subtitlePart] = citation.title_label.split(' • ');
  if (citation.target_type === 'quran') {
    const [surahStr, ayahStr] = citation.source_id.split(':');
    return {
      id: `quran:${citation.source_id}`,
      target_type: 'quran',
      surah_number: Number(surahStr) || 1,
      ayah_number: Number(ayahStr) || 1,
      page_number: citation.page_number,
      title: titlePart || `QS ${citation.source_id}`,
      subtitle: subtitlePart || `Hal ${citation.page_number}`,
      text_arabic: citation.text_arabic,
      translation_id: citation.translation_id,
    };
  }
  return {
    id: `book:${citation.source_id}`,
    target_type: 'book',
    book_id: citation.book_id,
    page_number: citation.page_number,
    title: titlePart || citation.book_id || 'Kitab',
    subtitle: subtitlePart || `Hal ${citation.page_number}`,
    text_arabic: citation.text_arabic,
    translation_id: citation.translation_id,
  };
}

export function AskBookAI({
  prefs,
  initialQuestion = '',
  onBack,
  onOpenSettings,
  onOpenReference,
}: AskBookAIProps) {
  const [question, setQuestion] = useState(initialQuestion);
  const [scope, setScope] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RagResponse | null>(null);

  const books = useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];
  const hasAiConfig = Boolean(
    prefs.ai_provider && prefs.ai_model?.trim() && prefs.ai_api_key?.trim(),
  );

  useEffect(() => {
    if (isFtsIndexEmpty()) {
      void syncFtsIndexFromDb().catch(() => undefined);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      if (isFtsIndexEmpty()) {
        await syncFtsIndexFromDb();
      }
      const response = await askKitabWithLocalRag({
        question: trimmed,
        scope,
        provider: prefs.ai_provider,
        model: prefs.ai_model?.trim() || null,
        apiKey: prefs.ai_api_key?.trim() || null,
      });
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses pertanyaan lokal/AI.');
    } finally {
      setLoading(false);
    }
  };

  const cleanSummary = result?.summary_id ? stripAllHtml(result.summary_id) : null;
  const providerLabel =
    result?.provider === 'groq'
      ? `Groq${prefs.ai_model ? ` · ${prefs.ai_model}` : ''}`
      : result?.provider === 'gemini'
        ? `Gemini${prefs.ai_model ? ` · ${prefs.ai_model}` : ''}`
        : 'Lokal';

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali"
          className="rounded-xl border border-slate-300 bg-white p-2"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-base font-bold text-slate-900">Tanya Kitab AI (RAG Lokal)</h1>
          <p className="text-[11px] text-slate-500">
            Kutipan Arab disuntikkan langsung dari database lokal · BYOK
          </p>
        </div>
      </div>

      {/* Pemberitahuan Privasi Wajib */}
      <div className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-3 text-[11px] leading-relaxed text-slate-700">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
        <p>
          <strong>Privasi:</strong> Saat ringkasan AI dipanggil, pertanyaan Anda dan potongan
          terjemahan rujukan yang dipilih dikirim ke penyedia API <em>free tier</em> (Google Gemini
          atau Groq) sesuai kebijakan privasi penyedia tersebut. API Key hanya tersimpan lokal di
          perangkat ini.
        </p>
      </div>

      {!hasAiConfig && (
        <div className="flex items-start justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <div className="flex gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Provider, model, atau API Key belum lengkap. Anda tetap bisa mencari rujukan lokal,
              atau atur kunci gratis Gemini/Groq di Setelan untuk ringkasan AI.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1.5 font-semibold text-white"
          >
            Setelan
          </button>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2">
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">Semua Kitab Offline &amp; Al-Qur&apos;an</option>
          <option value="quran">Al-Qur&apos;an Saja</option>
          {books.map((b) => (
            <option key={b.book_id} value={b.book_id}>
              {b.title}
            </option>
          ))}
        </select>

        <textarea
          rows={3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Contoh: Apa saja syarat sah wudhu?"
          className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"
        />

        <button
          disabled={loading || question.trim().length < 2}
          type="submit"
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          {loading ? <Sparkles className="h-4 w-4 animate-pulse" /> : <Send className="h-4 w-4" />}
          {loading
            ? 'Mengambil ibarat & merangkum...'
            : hasAiConfig
              ? 'Tanya Kitab'
              : 'Cari Rujukan Lokal'}
        </button>
      </form>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {result && result.status === 'no_reference' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-600">
          Tidak ditemukan paragraf rujukan yang cukup relevan di Al-Qur&apos;an atau kitab yang
          sudah diunduh. LLM tidak dipanggil untuk mencegah jawaban tanpa dasar rujukan.
        </div>
      )}

      {result && result.status !== 'no_reference' && (
        <div className="space-y-4">
          {result.status === 'ok' && cleanSummary && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-emerald-800">
                <span className="flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5" />
                  Ringkasan AI (RAG Lokal)
                </span>
                <span className="text-[10px] opacity-75">{providerLabel}</span>
              </div>
              <p className="whitespace-pre-line text-sm leading-relaxed text-emerald-950">
                {cleanSummary}
              </p>
            </div>
          )}

          {result.status === 'fallback_local' && (
            <div className="flex items-start justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="space-y-1">
                <p className="font-semibold">Menampilkan rujukan lokal saja</p>
                <p>{result.errorMessage ?? 'Ringkasan AI tidak tersedia saat ini.'}</p>
                {result.errorCode === 'RATE_LIMIT' && result.retryAfterSeconds && (
                  <p className="text-[11px] opacity-80">
                    Perkiraan tunggu: ~{result.retryAfterSeconds} detik.
                  </p>
                )}
              </div>
              {(result.errorCode === 'INVALID_KEY' || result.errorCode === 'MISSING_CONFIG') && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1.5 font-semibold text-white"
                >
                  Cek Key
                </button>
              )}
            </div>
          )}

          {result.citations.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Kutipan Asli Database Lokal ({result.citations.length})
              </h2>
              {result.citations.map((ref, idx) => (
                <div
                  key={ref.source_id}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5"
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                    <span>
                      #{idx + 1} · {ref.title_label}
                    </span>
                  </div>
                  <p dir="rtl" className="font-quran text-right text-lg leading-[2.2] text-slate-900">
                    {ref.text_arabic}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {ref.translation_id}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenReference(citationToSearchResult(ref))}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Buka Halaman Penuh
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}