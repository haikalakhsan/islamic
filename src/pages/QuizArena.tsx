import { useEffect, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import type { UserPreferences } from '../types/srs';
import { useQuizSession } from '../hooks/useQuizSession';

export function QuizArena({ prefs }: { prefs: UserPreferences }) {
  const {
    currentQuestion,
    currentIndex,
    total,
    sessionDone,
    correctCount,
    peekVerse,
    startSession,
    submitAnswer,
    continueAfterPeek,
  } = useQuizSession(prefs);

  const [hintUsed, setHintUsed] = useState(false);

  useEffect(() => {
    void startSession();
  }, [startSession]);

  if (sessionDone) {
    return (
      <div className="space-y-4 p-6 text-center">
        <h2 className="text-2xl font-bold text-emerald-800">Sesi Selesai</h2>
        <p className="text-sm text-slate-600">
          Skor sesi ini: {correctCount} / {total} ayat benar.
        </p>
        <button
          onClick={() => void startSession()}
          className="rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white"
        >
          Mulai Sesi Berikutnya
        </button>
      </div>
    );
  }

  if (!currentQuestion) {
    return (
      <div className="p-6 text-center text-sm text-slate-600">
        Tidak ada ayat jatuh tempo atau kuota ayat baru hari ini sudah terpenuhi.
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between text-sm font-medium text-slate-600">
        <span>
          Soal {currentIndex + 1} / {total}
        </span>
        <button
          onClick={() => setHintUsed(true)}
          className="flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800"
        >
          <Lightbulb className="h-3.5 w-3.5" />
          Petunjuk
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="mb-2 text-xs text-slate-500">Sambung ayat setelah:</p>
        {currentQuestion.promptHeader ? (
          <p className="text-center text-base font-semibold text-emerald-800">
            {currentQuestion.promptHeader}
          </p>
        ) : (
          <div dir="rtl" className="font-quran space-y-2 text-right text-2xl leading-[2.2]">
            {currentQuestion.promptVerses.map((pv) => (
              <p key={pv.verse_key}>{pv.text_uthmani}</p>
            ))}
          </div>
        )}
        {hintUsed && (
          <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
            Terjemahan petunjuk: {currentQuestion.targetVerse.translation_id}
          </p>
        )}
      </div>

      <div className="space-y-2">
        {currentQuestion.options.map((opt) => (
          <button
            key={opt.verse_key}
            dir="rtl"
            onClick={() => {
              void submitAnswer(opt.verse_key, hintUsed);
              setHintUsed(false);
            }}
            className="font-quran w-full rounded-2xl border border-slate-200 bg-white p-4 text-right text-xl leading-[2.2] hover:border-emerald-500 hover:bg-emerald-50"
          >
            {opt.text_uthmani}
          </button>
        ))}
      </div>

      {peekVerse && (
        <div className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-red-200 bg-red-50 p-5 shadow-2xl">
          <p className="text-xs font-semibold text-red-800">
            Jawaban tepat ({peekVerse.verse_key}):
          </p>
          <p dir="rtl" className="font-quran my-2 text-right text-2xl leading-[2.2] text-red-950">
            {peekVerse.text_uthmani}
          </p>
          <p className="mb-4 text-xs text-red-900">{peekVerse.translation_id}</p>
          <button
            onClick={continueAfterPeek}
            className="w-full rounded-xl bg-red-700 py-3 text-sm font-semibold text-white"
          >
            Lanjutkan
          </button>
        </div>
      )}
    </div>
  );
}
