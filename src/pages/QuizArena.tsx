import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  BookOpenCheck,
  Lightbulb,
  PauseCircle,
  Play,
  SkipForward,
  X,
} from 'lucide-react';
import { db } from '../db';
import { AudioPlayer } from '../components/quran/AudioPlayer';
import type { UserPreferences } from '../types/preferences';
import { useQuizSession } from '../hooks/useQuizSession';
import { getLocalDateString } from '../utils/date';

interface QuizArenaProps {
  prefs: UserPreferences;
  onOpenProgress?: () => void;
}

const OPTION_LABELS = ['أ', 'ب', 'ج', 'د'];

export function QuizArena({ prefs, onOpenProgress }: QuizArenaProps) {
  const {
    currentQuestion,
    currentIndex,
    total,
    sessionDone,
    correctCount,
    peekVerse,
    startSession,
    submitAnswer,
    skipQuestion,
    continueAfterPeek,
  } = useQuizSession(prefs);

  const [sessionActive, setSessionActive] = useState(false);
  const [isFreePractice, setIsFreePractice] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const scopeKey = `${prefs.hifz_scope.type}:${prefs.hifz_scope.ids.join(',')}`;

  const surahs = useLiveQuery(() => db.surahs.toArray(), []) ?? [];
  const surahNameMap = useMemo(
    () => new Map(surahs.map((s) => [s.surah_number, s.name_simple])),
    [surahs]
  );

  const hubStats = useLiveQuery(async () => {
    const today = getLocalDateString(new Date(), prefs.timezone);
    const [allVerses, allProgress] = await Promise.all([
      db.verses.toArray(),
      db.hifz_progress.toArray(),
    ]);
    const inScope = allVerses.filter((v) =>
      prefs.hifz_scope.type === 'juz'
        ? prefs.hifz_scope.ids.includes(v.juz_number)
        : prefs.hifz_scope.ids.includes(v.surah_number)
    );
    const progMap = new Map(allProgress.map((p) => [p.verse_key, p]));

    let weakDue = 0;
    let reviewDue = 0;
    let unstartedInScope = 0;

    for (const v of inScope) {
      const p = progMap.get(v.verse_key);
      if (!p || p.status === 'new') {
        unstartedInScope += 1;
      } else if (p.next_review_date !== null && today >= p.next_review_date) {
        if (p.status === 'weak') weakDue += 1;
        else reviewDue += 1;
      }
    }

    const introducedToday = allProgress.filter((p) => p.introduced_date === today).length;
    const remainingNew = Math.min(
      unstartedInScope,
      Math.max(0, prefs.daily_new_limit - introducedToday)
    );

    return {
      weakDue,
      reviewDue,
      totalDue: weakDue + reviewDue,
      remainingNew,
      inScopeCount: inScope.length,
    };
  }, [prefs.timezone, scopeKey, prefs.daily_new_limit]);

  const peekContext = useLiveQuery(async () => {
    if (!peekVerse) return null;
    const [prevVerse, nextVerse] = await Promise.all([
      peekVerse.ayah_number > 1
        ? db.verses.get(`${peekVerse.surah_number}:${peekVerse.ayah_number - 1}`)
        : Promise.resolve(undefined),
      db.verses.get(`${peekVerse.surah_number}:${peekVerse.ayah_number + 1}`),
    ]);
    return { prevVerse: prevVerse ?? null, nextVerse: nextVerse ?? null };
  }, [peekVerse?.verse_key]);

  useEffect(() => {
    setHintUsed(false);
  }, [currentQuestion?.targetVerse.verse_key]);

  const handleContinuePeek = useCallback(() => {
    continueAfterPeek();
  }, [continueAfterPeek]);

  useEffect(() => {
    if (!peekVerse) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleContinuePeek();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [peekVerse, handleContinuePeek]);

  const handleStart = async (freePractice = false) => {
    submittingRef.current = false;
    setHintUsed(false);
    setIsSubmitting(false);
    setIsFreePractice(freePractice);
    await startSession({ freePractice });
    setSessionActive(true);
  };

  const handleExitToHub = () => {
    submittingRef.current = false;
    setHintUsed(false);
    setIsSubmitting(false);
    setIsFreePractice(false);
    setSessionActive(false);
  };

  const handleSelectOption = async (verseKey: string) => {
    if (peekVerse || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await submitAnswer(verseKey, hintUsed);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (peekVerse || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await skipQuestion();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const scopeLabel = useMemo(() => {
    if (prefs.hifz_scope.ids.length === 0) return 'Belum dipilih';
    if (prefs.hifz_scope.type === 'juz') {
      return `Juz ${prefs.hifz_scope.ids.join(', ')}`;
    }
    const names = prefs.hifz_scope.ids.map(
      (id) => surahNameMap.get(id) ?? `Surat ${id}`
    );
    return names.join(', ');
  }, [prefs.hifz_scope, surahNameMap]);

  const fontScale = prefs.arabic_font_scale || 1;

  if (!sessionActive) {
    const inScopeCount = hubStats?.inScopeCount ?? 0;
    return (
      <div className="space-y-4 p-4 pb-24">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-bold text-slate-900">Hub Kuis Hafalan (SRS)</h1>
          {onOpenProgress && (
            <button
              type="button"
              onClick={onOpenProgress}
              className="flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Progres
            </button>
          )}
        </div>

        {prefs.is_pause_mode && (
          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p>
              Pause Mode sedang aktif. Ayat yang tetap dilatih akan memperbarui tanggal review
              terakhir agar tidak ikut digeser saat jeda berakhir.
            </p>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl border border-red-100 bg-red-50 p-3">
            <div className="text-xl font-bold text-red-700">{hubStats?.weakDue ?? 0}</div>
            <div className="text-[11px] font-medium text-red-900">Rawat Ulang</div>
          </div>
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-3">
            <div className="text-xl font-bold text-emerald-700">{hubStats?.reviewDue ?? 0}</div>
            <div className="text-[11px] font-medium text-emerald-900">Jatuh Tempo</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <div className="text-xl font-bold text-slate-800">{hubStats?.remainingNew ?? 0}</div>
            <div className="text-[11px] font-medium text-slate-600">Kuota Baru</div>
          </div>
        </div>

        <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
          <p>
            <span className="font-semibold text-slate-800">Cakupan aktif:</span> {scopeLabel} (
            {inScopeCount} ayat tersedia)
          </p>
          <p>
            <span className="font-semibold text-slate-800">Target per sesi:</span>{' '}
            {prefs.daily_target_questions} soal ·{' '}
            <span className="font-semibold text-slate-800">Batas ayat baru:</span>{' '}
            {prefs.daily_new_limit} ayat/hari
          </p>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={inScopeCount === 0}
            onClick={() => void handleStart(false)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            Mulai Sesi Murojaah (~90 dtk)
          </button>

          <button
            type="button"
            disabled={inScopeCount === 0}
            onClick={() => void handleStart(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white py-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <BookOpenCheck className="h-4 w-4" />
            Latihan Bebas (tanpa ubah interval jatuh tempo)
          </button>
        </div>
      </div>
    );
  }

  if (sessionDone) {
    return (
      <div className="space-y-4 p-6 text-center">
        <h2 className="text-2xl font-bold text-emerald-800">Sesi Selesai</h2>
        <p className="text-sm text-slate-600">
          Skor {isFreePractice ? 'latihan bebas' : 'sesi murojaah'}: {correctCount} / {total} ayat
          benar.
        </p>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleStart(isFreePractice)}
            className="rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white"
          >
            Mulai Sesi Berikutnya
          </button>
          <button
            type="button"
            onClick={handleExitToHub}
            className="rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700"
          >
            Kembali ke Hub Kuis
          </button>
        </div>
      </div>
    );
  }

  if (!currentQuestion) {
    return (
      <div className="space-y-4 p-6 text-center">
        <p className="text-sm text-slate-600">
          Tidak ada ayat jatuh tempo atau kuota ayat baru hari ini sudah terpenuhi.
        </p>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={(hubStats?.inScopeCount ?? 0) === 0}
            onClick={() => void handleStart(true)}
            className="rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            Coba Latihan Bebas
          </button>
          <button
            type="button"
            onClick={handleExitToHub}
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700"
          >
            Kembali ke Hub Kuis
          </button>
        </div>
      </div>
    );
  }

  const optionsLocked = Boolean(peekVerse) || isSubmitting;
  const peekSurahName = peekVerse
    ? (surahNameMap.get(peekVerse.surah_number) ?? `Surat ${peekVerse.surah_number}`)
    : '';

  return (
    <div className="space-y-4 p-4 pb-28">
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-slate-600">
        <button
          type="button"
          onClick={handleExitToHub}
          aria-label="Keluar dari sesi"
          className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
        >
          <X className="h-4 w-4" />
        </button>
        <span className="text-xs font-semibold">
          Soal {currentIndex + 1} / {total}
          {isFreePractice ? ' · Latihan Bebas' : ''}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={optionsLocked}
            onClick={() => setHintUsed(true)}
            className="flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 disabled:opacity-50"
          >
            <Lightbulb className="h-3.5 w-3.5" />
            Petunjuk
          </button>
          <button
            type="button"
            disabled={optionsLocked}
            onClick={() => void handleSkip()}
            title="Lewati soal (dicatat belum hafal)"
            className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Lewati
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="mb-2 text-xs text-slate-500">Sambung ayat setelah:</p>
        {currentQuestion.promptHeader ? (
          <p className="text-center text-base font-semibold text-emerald-800">
            {currentQuestion.promptHeader}
          </p>
        ) : (
          <div
            dir="rtl"
            style={{ fontSize: `${1.5 * fontScale}rem` }}
            className="font-quran space-y-2 text-right leading-[2.2]"
          >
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
        {currentQuestion.options.map((opt, idx) => (
          <button
            key={opt.verse_key}
            type="button"
            dir="rtl"
            disabled={optionsLocked}
            onClick={() => void handleSelectOption(opt.verse_key)}
            className="flex w-full items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 text-right hover:border-emerald-500 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">
              {OPTION_LABELS[idx] ?? idx + 1}
            </span>
            <span
              style={{ fontSize: `${1.25 * fontScale}rem` }}
              className="font-quran flex-1 leading-[2.2]"
            >
              {opt.text_uthmani}
            </span>
          </button>
        ))}
      </div>

      {peekVerse && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Contextual Peek ${peekSurahName} ${peekVerse.verse_key}`}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[75vh] max-w-md overflow-y-auto rounded-t-3xl border-t border-red-200 bg-red-50 p-5 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-red-800">
              Contextual Peek · QS. {peekSurahName} ({peekVerse.verse_key})
            </p>
            <AudioPlayer
              audioUrlPath={peekVerse.audio_url_path}
              label="Putar Audio"
              compact={false}
              className="border-red-200 bg-red-100 text-red-900 hover:bg-red-200"
            />
          </div>

          <div className="space-y-2 rounded-2xl bg-white/85 p-3">
            {peekContext?.prevVerse && (
              <p
                dir="rtl"
                style={{ fontSize: `${1.125 * fontScale}rem` }}
                className="font-quran text-right leading-[2.1] text-slate-500"
              >
                {peekContext.prevVerse.text_uthmani}
              </p>
            )}
            <p
              dir="rtl"
              style={{ fontSize: `${1.45 * fontScale}rem` }}
              className="font-quran rounded-xl bg-red-100/80 px-2 py-1 text-right leading-[2.2] text-red-950"
            >
              {peekVerse.text_uthmani}
            </p>
            {peekContext?.nextVerse && (
              <p
                dir="rtl"
                style={{ fontSize: `${1.125 * fontScale}rem` }}
                className="font-quran text-right leading-[2.1] text-slate-500"
              >
                {peekContext.nextVerse.text_uthmani}
              </p>
            )}
          </div>

          <p className="my-3 text-xs leading-relaxed text-red-900">{peekVerse.translation_id}</p>
          <button
            type="button"
            onClick={handleContinuePeek}
            className="w-full rounded-xl bg-red-700 py-3 text-sm font-semibold text-white"
          >
            Lanjutkan
          </button>
        </div>
      )}
    </div>
  );
}