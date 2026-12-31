import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertCircle, ArrowLeft, ExternalLink, Send, Sparkles } from 'lucide-react';
import { db } from '../db';
import type { SearchResultItem } from '../types/library';
import type { UserPreferences } from '../types/preferences';
import { askBookWithLocalRag, type AskBookResult } from '../services/ragAi';

interface AskBookAIProps {
  prefs: UserPreferences;
  initialQuestion?: string;
  onBack: () => void;
  onOpenSettings: () => void;
  onOpenReference: (item: SearchResultItem) => void;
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
  const [result, setResult] = useState<AskBookResult | null>(null);

  const books = useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];
  const hasKey = Boolean(prefs.ai_provider && prefs.ai_api_key?.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const response = await askBookWithLocalRag(
        question,
        scope,
        prefs.ai_provider ?? 'gemini',
        prefs.ai_api_key
      );
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungi layanan AI.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="rounded-xl border border-slate-300 bg-white p-2">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-base font-bold text-slate-900">Tanya Kitab AI (RAG Lokal)</h1>
          <p className="text-[11px] text-slate-500">
            Menjawab hanya dari ibarat lokal · BYOK Free Tier
          </p>
        </div>
      </div>

      {!hasKey && (
        <div className="flex items-start justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <div className="flex gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <p>
              Masukkan API Key gratis Gemini atau Groq di Setelan untuk mengaktifkan ringkasan AI.
              Kunci hanya disimpan lokal.
            </p>
          </div>
          <button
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
          placeholder="Contoh: Apa nasihat Imam Ghazali tentang kematian?"
          className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"
        />

        <button
          disabled={loading || !hasKey || !question.trim()}
          type="submit"
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          {loading ? <Sparkles className="h-4 w-4 animate-pulse" /> : <Send className="h-4 w-4" />}
          {loading ? 'Mengambil ibarat & merangkum...' : 'Tanya Kitab'}
        </button>
      </form>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-emerald-800">
              <span className="flex items-center gap-1">
                <Sparkles className="h-3.5 w-3.5" />
                Jawaban AI (Ringkasan RAG Lokal)
              </span>
              <span className="text-[10px] opacity-75">{result.model}</span>
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-emerald-950">
              {result.answer}
            </p>
          </div>

          {result.references.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Rujukan Ibarat Asli ({result.references.length})
              </h2>
              {result.references.map((ref) => (
                <div key={ref.id} className="rounded-2xl border border-slate-200 bg-white p-3.5">
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>{ref.title}</span>
                    <span className="text-slate-500">{ref.subtitle}</span>
                  </div>
                  <p dir="rtl" className="font-quran text-right text-lg leading-[2.2]">
                    {ref.text_arabic}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{ref.translation_id}</p>
                  <button
                    onClick={() => onOpenReference(ref)}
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