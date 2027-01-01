import { useCallback, useRef, useState } from 'react';
import { db } from '../db';
import type { Surah, Verse } from '../types/quran';
import type { HifzProgress, QuizQuestion } from '../types/srs';
import type { UserPreferences } from '../types/preferences';
import { buildQuizQuestion, evaluateQuality, updateHifzProgress } from '../services/srsEngine';
import { getLocalDateString, nowUtcIso } from '../utils/date';

export interface StartSessionOptions {
  freePractice?: boolean;
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

export function useQuizSession(prefs: UserPreferences) {
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [peekVerse, setPeekVerse] = useState<Verse | null>(null);
  const [startedAt, setStartedAt] = useState<number>(Date.now());
  const isFreePracticeRef = useRef(false);

  const startSession = useCallback(
    async (options?: StartSessionOptions) => {
      const freePractice = options?.freePractice ?? false;
      isFreePracticeRef.current = freePractice;

      const today = getLocalDateString(new Date(), prefs.timezone);
      const [allSurahs, allVerses, allProgress] = await Promise.all([
        db.surahs.toArray(),
        db.verses.toArray(),
        db.hifz_progress.toArray(),
      ]);

      const surahMap = new Map<number, Surah>(allSurahs.map((s) => [s.surah_number, s]));
      const progMap = new Map<string, HifzProgress>(allProgress.map((p) => [p.verse_key, p]));

      const inScope = allVerses.filter((v) =>
        prefs.hifz_scope.type === 'juz'
          ? prefs.hifz_scope.ids.includes(v.juz_number)
          : prefs.hifz_scope.ids.includes(v.surah_number),
      );

      let queue: Verse[];

      if (freePractice) {
        queue = shuffleArray(inScope).slice(0, prefs.daily_target_questions);
      } else {
        // Prioritas 1: Ayat 'weak' jatuh tempo
        const weakDue = inScope
          .filter((v) => {
            const p = progMap.get(v.verse_key);
            return (
              p !== undefined &&
              p.status === 'weak' &&
              p.next_review_date !== null &&
              today >= p.next_review_date
            );
          })
          .sort((a, b) => {
            const pa = progMap.get(a.verse_key)!;
            const pb = progMap.get(b.verse_key)!;
            if (pb.lapse_count !== pa.lapse_count) return pb.lapse_count - pa.lapse_count;
            if (pa.next_review_date! !== pb.next_review_date!) {
              return pa.next_review_date!.localeCompare(pb.next_review_date!);
            }
            return a.surah_number - b.surah_number || a.ayah_number - b.ayah_number;
          });

        // Prioritas 2: Ayat 'review' / 'learning' jatuh tempo
        const reviewDue = inScope
          .filter((v) => {
            const p = progMap.get(v.verse_key);
            return (
              p !== undefined &&
              (p.status === 'review' || p.status === 'learning') &&
              p.next_review_date !== null &&
              today >= p.next_review_date
            );
          })
          .sort((a, b) => {
            const pa = progMap.get(a.verse_key)!;
            const pb = progMap.get(b.verse_key)!;
            if (pa.next_review_date! !== pb.next_review_date!) {
              return pa.next_review_date!.localeCompare(pb.next_review_date!);
            }
            if (pa.ease_factor !== pb.ease_factor) return pa.ease_factor - pb.ease_factor;
            return a.surah_number - b.surah_number || a.ayah_number - b.ayah_number;
          });

        // Prioritas 3: Ayat 'new' sesuai sisa daily_new_limit
        const introducedToday = allProgress.filter((p) => p.introduced_date === today).length;
        const remainingNew = Math.max(0, prefs.daily_new_limit - introducedToday);
        const newVerses = inScope
          .filter((v) => !progMap.has(v.verse_key) || progMap.get(v.verse_key)?.status === 'new')
          .sort((a, b) => a.surah_number - b.surah_number || a.ayah_number - b.ayah_number)
          .slice(0, remainingNew);

        queue = [...weakDue, ...reviewDue, ...newVerses].slice(0, prefs.daily_target_questions);
      }

      const built = queue.map((v) => buildQuizQuestion(v, allVerses, surahMap));

      setQuestions(built);
      setCurrentIndex(0);
      setCorrectCount(0);
      setSessionDone(false);
      setPeekVerse(null);
      setStartedAt(Date.now());
    },
    [prefs],
  );

  const submitAnswer = useCallback(
    async (selectedVerseKey: string, hintUsed: boolean, isSkipped = false) => {
      const current = questions[currentIndex];
      if (!current || peekVerse !== null) return;

      const isCorrect = !isSkipped && selectedVerseKey === current.correctVerseKey;
      const responseTimeMs = Date.now() - startedAt;
      const today = getLocalDateString(new Date(), prefs.timezone);
      const quality = evaluateQuality(
        isCorrect,
        hintUsed,
        responseTimeMs,
        current.targetVerse.word_count,
        isSkipped,
      );

      let isDueReview = false;

      if (isFreePracticeRef.current) {
        if (prefs.is_pause_mode) {
          const existing = await db.hifz_progress.get(current.targetVerse.verse_key);
          if (existing && existing.status !== 'new') {
            await db.hifz_progress.put({
              ...existing,
              last_reviewed_date: today,
              updated_at: nowUtcIso(),
            });
          }
        }
      } else {
        const existing = await db.hifz_progress.get(current.targetVerse.verse_key);
        const result = updateHifzProgress(
          existing,
          current.targetVerse.verse_key,
          quality,
          today,
        );
        isDueReview = result.isDueReview;
        await db.hifz_progress.put(result.progress);
      }

      await db.quiz_logs.add({
        client_event_id: createUuid(),
        verse_key: current.targetVerse.verse_key,
        mode: 'mcq',
        is_correct: isCorrect,
        hint_used: hintUsed,
        is_due_review: isDueReview,
        quality,
        response_time_ms: responseTimeMs,
        answered_at: nowUtcIso(),
        synced: 0,
      });

      if (isCorrect) {
        setCorrectCount((c) => c + 1);
        if (currentIndex + 1 >= questions.length) {
          setSessionDone(true);
        } else {
          setCurrentIndex((idx) => idx + 1);
          setStartedAt(Date.now());
        }
      } else {
        setPeekVerse(current.targetVerse);
      }
    },
    [questions, currentIndex, peekVerse, startedAt, prefs.timezone, prefs.is_pause_mode],
  );

  const skipQuestion = useCallback(async () => {
    await submitAnswer('', false, true);
  }, [submitAnswer]);

  const continueAfterPeek = useCallback(() => {
    setPeekVerse(null);
    if (currentIndex + 1 >= questions.length) {
      setSessionDone(true);
    } else {
      setCurrentIndex((idx) => idx + 1);
      setStartedAt(Date.now());
    }
  }, [currentIndex, questions.length]);

  return {
    questions,
    currentQuestion: questions[currentIndex] ?? null,
    currentIndex,
    total: questions.length,
    sessionDone,
    correctCount,
    peekVerse,
    startSession,
    submitAnswer,
    skipQuestion,
    continueAfterPeek,
  };
}