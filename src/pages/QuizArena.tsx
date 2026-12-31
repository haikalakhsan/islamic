import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Lightbulb, PauseCircle, Play, Square, Volume2, X } from 'lucide-react';
import { db } from '../db';
import type { UserPreferences } from '../types/preferences';
import { useQuizSession } from '../hooks/useQuizSession';
import { getLocalDateString } from '../utils/date';

const AUDIO_BASE_URL = 'https://everyayah.com/data/Alafasy_64kbps/';

function resolveAudioUrl(path: string): string {
  return path.startsWith('http') ? path : `${AUDIO_BASE_URL}${path}`;
}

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

  const [sessionActive, setSessionActive] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const juzScopeKey = prefs.hifz_scope.ids.join(',');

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
  }, [prefs.timezone, juzScopeKey, prefs.daily_new_limit, prefs.daily_target_questions]);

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

  useEffect(() => {
    setAudioError(null);
    setIsPlayingAudio(false);
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }
    };
  }, [peekVerse?.verse_key]);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlayingAudio(false);
  };

  const togglePeekAudio = () => {
    if (!peekVerse) return;
    if (isPlayingAudio) {
      stopAudio();
      return;
    }

    setAudioError(null);
    const url = resolveAudioUrl(peekVerse.audio_url_path);
    const audio = new Audio(url);
    audioRef.current = audio;

    audio.onended = () => setIsPlayingAudio(false);
    audio.onerror = () => {
      setIsPlayingAudio(false);
      setAudioError('Audio gagal dimuat (memerlukan koneksi internet untuk stream ayat ini).');
    };

    setIsPlayingAudio(true);
    void audio.play().catch(() => {
      setIsPlayingAudio(false);
      setAudioError('Audio tidak dapat diputar otomatis di perangkat ini.');
    });
  };

  const handleStart = async () => {
    setHintUsed(false);
    setIsSubmitting(false);
    stopAudio();
    await startSession();
    setSessionActive(true);
  };

  const handleExitToHub = () => {
    stopAudio();
    setHintUsed(false);
    setIsSubmitting(false);
    setSessionActive(false);
  };

  if (!sessionActive) {
    return (
      <div className="space-y-4 p-4 pb-24">
        <h1 className="text-lg font-bold text-slate-900">Hub Kuis Hafalan (SRS)</h1>

        {prefs.is_pause_mode && (
          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p>
              Pause Mode sedang aktif. Anda tetap bisa latihan manual; ayat yang dilatih akan
              memperbarui tanggal review terakhir tanpa menggeser jadwal lain saat jeda berakhir.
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
            <span className="font-semibold text-slate-800">Cakupan aktif:</span>{' '}
            {prefs.hifz_scope.type === 'juz' ? 'Juz' : 'Surat'}{' '}
            {prefs.hifz_scope.ids.length > 0 ? prefs.hifz_scope.ids.join(', ') : 'Belum dipilih'} (
            {hubStats?.inScopeCount ?? 0} ayat tersedia)
          </p>
          <p>
            <span className="font-semibold text-slate-800">Target per sesi:</span>{' '}
            {prefs.daily_target_questions} soal ·{' '}
            <span className="font-semibold text-slate-800">Batas ayat baru:</span>{' '}
            {prefs.daily_new_limit} ayat/hari
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleStart()}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3.5 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          <Play className="h-4 w-4" />
          Mulai Sesi Murojaah (~90 dtk)
        </button>
      </div>
    );
  }

  if (sessionDone) {
    return (
      <div className="space-y-4 p-6 text-center">
        <h2 className="text-2xl font-bold text-emerald-800">Sesi Selesai</h2>
        <p className="text-sm text-slate-600">
          Skor sesi ini: {correctCount} / {total} ayat benar.
        </p>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleStart()}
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
        <button
          type="button"
          onClick={handleExitToHub}
          className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700"
        >
          Kembali ke Hub Kuis
        </button>
      </div>
    );
  }

  const optionsLocked = Boolean(peekVerse) || isSubmitting;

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
        <span>
          Soal {currentIndex + 1} / {total}
        </span>
        <button
          type="button"
          disabled={optionsLocked}
          onClick={() => setHintUsed(true)}
          className="flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 disabled:opacity-50"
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
            type="button"
            dir="rtl"
            disabled={optionsLocked}
            onClick={() => {
              if (optionsLocked) return;
              setIsSubmitting(true);
              void submitAnswer(opt.verse_key, hintUsed).finally(() => setIsSubmitting(false));
            }}
            className="font-quran w-full rounded-2xl border border-slate-200 bg-white p-4 text-right text-xl leading-[2.2] hover:border-emerald-500 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {opt.text_uthmani}
          </button>
        ))}
      </div>

      {peekVerse && (
        <div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[75vh] max-w-md overflow-y-auto rounded-t-3xl border-t border-red-200 bg-red-50 p-5 shadow-2xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-red-800">
              Contextual Peek ({peekVerse.verse_key})
            </p>
            <button
              type="button"
              onClick={togglePeekAudio}
              className="flex items-center gap-1 rounded-lg bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-900"
            >
              {isPlayingAudio ? (
                <>
                  <Square className="h-3 w-3" />
                  Henti
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  Putar Audio
                </>
              )}
            </button>
          </div>

          {audioError && <p className="mb-2 text-[11px] text-red-700">{audioError}</p>}

          <div className="space-y-2 rounded-2xl bg-white/80 p-3">
            {peekContext?.prevVerse && (
              <p dir="rtl" className="font-quran text-right text-lg leading-[2.1] text-slate-500">
                {peekContext.prevVerse.text_uthmani}
              </p>
            )}
            <p
              dir="rtl"
              className="font-quran rounded-xl bg-red-100/80 px-2 py-1 text-right text-2xl leading-[2.2] text-red-950"
            >
              {peekVerse.text_uthmani}
            </p>
            {peekContext?.nextVerse && (
              <p dir="rtl" className="font-quran text-right text-lg leading-[2.1] text-slate-500">
                {peekContext.nextVerse.text_uthmani}
              </p>
            )}
          </div>

          <p className="my-3 text-xs leading-relaxed text-red-900">{peekVerse.translation_id}</p>
          <button
            type="button"
            onClick={() => {
              stopAudio();
              continueAfterPeek();
            }}
            className="w-full rounded-xl bg-red-700 py-3 text-sm font-semibold text-white"
          >
            Lanjutkan
          </button>
        </div>
      )}
    </div>
  );
}