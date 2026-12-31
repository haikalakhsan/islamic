import type { ReaderTheme } from '../types/preferences';
import type { Surah, Verse } from '../types/quran';
import type { HifzProgress, HifzStatus, QuizQuality, QuizQuestion } from '../types/srs';
import { addDays, diffDays, nowUtcIso } from '../utils/date';
import { areRhymesEquivalent } from '../utils/arabic';

/**
 * Ambang waktu cepat dinamis berbasis word_count (sudah bersih dari Basmalah).
 */
export function getFastThresholdMs(wordCount: number): number {
  return 3000 + wordCount * 1200;
}

/**
 * Menentukan kualitas jawaban (q): 0, 1, 3, 4, atau 5.
 * - 0: melewati soal / waktu habis (dianggap lupa)
 * - 1: salah
 * - 3: benar dengan bantuan / petunjuk
 * - 4: benar tanpa bantuan, agak lambat
 * - 5: benar tanpa bantuan, lancar
 */
export function evaluateQuality(
  isCorrect: boolean,
  hintUsed: boolean,
  responseTimeMs: number,
  wordCount: number,
  isSkipped = false,
): QuizQuality {
  if (isSkipped) return 0;
  if (!isCorrect) return 1;
  if (hintUsed) return 3;
  return responseTimeMs <= getFastThresholdMs(wordCount) ? 5 : 4;
}

/**
 * Pembaruan jadwal adaptasi SM-2 berbasis tanggal lokal.
 * Mencegah inflasi interval jika latihan dilakukan di luar jatuh tempo,
 * namun tetap memperbarui last_reviewed_date untuk keamanan Pause Mode.
 */
export function updateHifzProgress(
  existing: HifzProgress | undefined,
  verseKey: string,
  quality: QuizQuality,
  todayLocal: string,
): { progress: HifzProgress; isDueReview: boolean } {
  const nowIso = nowUtcIso();
  const base: HifzProgress = existing ?? {
    verse_key: verseKey,
    status: 'new',
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    lapse_count: 0,
    introduced_date: null,
    last_reviewed_date: null,
    next_review_date: null,
    last_applied_pause_id: null,
    updated_at: nowIso,
  };

  const isDueReview =
    base.status === 'new' ||
    (base.next_review_date !== null && todayLocal >= base.next_review_date);

  if (!isDueReview) {
    return {
      isDueReview: false,
      progress: {
        ...base,
        last_reviewed_date: todayLocal,
        updated_at: nowIso,
      },
    };
  }

  let { status, ease_factor, interval_days, repetitions, lapse_count, introduced_date } = base;
  if (status === 'new') {
    introduced_date = todayLocal;
  }

  if (quality < 3) {
    repetitions = 0;
    interval_days = 1;
    lapse_count += 1;
    status = 'weak';
    ease_factor = Math.max(1.3, Number((ease_factor - 0.2).toFixed(2)));
  } else {
    if (repetitions === 0) interval_days = 1;
    else if (repetitions === 1) interval_days = 3;
    else if (repetitions === 2) interval_days = 7;
    else interval_days = Math.round(interval_days * ease_factor);

    repetitions += 1;
    const delta = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
    ease_factor = Math.max(1.3, Number((ease_factor + delta).toFixed(2)));

    if (lapse_count >= 2 && interval_days <= 3) {
      status = 'weak';
    } else {
      status = interval_days >= 14 ? 'review' : 'learning';
    }
  }

  return {
    isDueReview: true,
    progress: {
      ...base,
      status,
      ease_factor,
      interval_days,
      repetitions,
      lapse_count,
      introduced_date,
      last_reviewed_date: todayLocal,
      next_review_date: addDays(todayLocal, interval_days),
      updated_at: nowIso,
    },
  };
}

/**
 * Penerapan Pause Mode Anti-Double Shift saat jeda dimatikan.
 */
export function applyPauseShift(
  items: HifzProgress[],
  pauseSessionId: string,
  pauseStartedDate: string,
  pauseEndedDate: string,
): HifzProgress[] {
  const pausedDays = diffDays(pauseEndedDate, pauseStartedDate);
  if (pausedDays <= 0) return items;

  const nowIso = nowUtcIso();
  return items.map((item) => {
    if (
      item.last_applied_pause_id === pauseSessionId ||
      item.next_review_date === null ||
      (item.last_reviewed_date !== null && item.last_reviewed_date >= pauseStartedDate)
    ) {
      return item;
    }
    return {
      ...item,
      next_review_date: addDays(item.next_review_date, pausedDays),
      last_applied_pause_id: pauseSessionId,
      updated_at: nowIso,
    };
  });
}

/**
 * Pemetaan status hafalan ke kelas warna lembut Heatmap Mushaf.
 */
export function getHeatmapClass(progress?: HifzProgress, theme: ReaderTheme = 'light'): string {
  const status: HifzStatus = progress?.status ?? 'new';
  if (
    status === 'weak' ||
    (progress && progress.lapse_count >= 2 && progress.interval_days <= 3)
  ) {
    return theme === 'dark'
      ? 'bg-red-950/50 border-red-800 text-red-100'
      : 'bg-red-50 border-red-200 text-red-900';
  }
  if (status === 'learning') {
    return theme === 'dark'
      ? 'bg-amber-950/40 border-amber-800 text-amber-100'
      : 'bg-amber-50 border-amber-200 text-amber-900';
  }
  if (status === 'review') {
    return theme === 'dark'
      ? 'bg-emerald-950/40 border-emerald-800 text-emerald-100'
      : 'bg-emerald-50 border-emerald-200 text-emerald-900';
  }
  if (theme === 'dark') return 'bg-slate-900 border-slate-800 text-slate-100';
  if (theme === 'sepia') return 'bg-[#FBF6EC] border-[#D6C7A9] text-[#2D2418]';
  return 'bg-white border-slate-200 text-slate-900';
}

function isWithinWordCountTolerance(targetWords: number, candidateWords: number): boolean {
  const maxDiff = Math.max(3, Math.ceil(targetWords * 0.4));
  return Math.abs(candidateWords - targetWords) <= maxDiff;
}

/**
 * Generator soal pilihan ganda cerdas (Prioritas 2: Rima + filter panjang kata,
 * Prioritas 3: Ayat Berdekatan, Cadangan Lintas Surat).
 * Mendukung perluasan konteks ayat berulang dan pemantik "Awal surat ...".
 */
export function buildQuizQuestion(
  targetVerse: Verse,
  allVerses: Verse[],
  surahMap: Map<number, Surah>,
): QuizQuestion {
  const sameSurah = allVerses.filter((v) => v.surah_number === targetVerse.surah_number);
  const targetSurah = surahMap.get(targetVerse.surah_number);

  let promptVerses: Verse[] = [];
  let promptHeader: string | null = null;

  if (targetVerse.ayah_number === 1) {
    promptHeader = `Awal surat ${targetSurah?.name_simple ?? targetVerse.surah_number} ...`;
  } else {
    const prevIdx = sameSurah.findIndex((v) => v.ayah_number === targetVerse.ayah_number - 1);
    if (prevIdx >= 0) {
      promptVerses = [sameSurah[prevIdx]];
      let cursor = prevIdx - 1;
      while (cursor >= 0) {
        const joined = promptVerses.map((p) => p.text_normalized).join(' ');
        const duplicates = allVerses.filter(
          (v) => v.text_normalized === joined && v.verse_key !== promptVerses[0].verse_key,
        );
        if (duplicates.length === 0) break;
        promptVerses = [sameSurah[cursor], ...promptVerses];
        cursor -= 1;
      }
    }
  }

  const usedNormalized = new Set<string>([targetVerse.text_normalized]);
  const distractors: Verse[] = [];

  const pushUnique = (candidates: Verse[]) => {
    for (const c of candidates) {
      if (distractors.length >= 3) break;
      if (c.verse_key === targetVerse.verse_key) continue;
      if (usedNormalized.has(c.text_normalized)) continue;
      usedNormalized.add(c.text_normalized);
      distractors.push(c);
    }
  };

  // Prioritas 2: Rima akhir setara (termasuk ين/ون) + kemiripan word_count dalam juz yang sama
  pushUnique(
    allVerses.filter(
      (v) =>
        v.juz_number === targetVerse.juz_number &&
        isWithinWordCountTolerance(targetVerse.word_count, v.word_count) &&
        areRhymesEquivalent(targetVerse.text_normalized, v.text_normalized),
    ),
  );

  // Prioritas 3: Ayat berdekatan dalam surat yang sama
  pushUnique(
    [...sameSurah].sort(
      (a, b) =>
        Math.abs(a.ayah_number - targetVerse.ayah_number) -
        Math.abs(b.ayah_number - targetVerse.ayah_number),
    ),
  );

  // Cadangan lintas surat dalam juz yang sama
  pushUnique(allVerses.filter((v) => v.juz_number === targetVerse.juz_number));

  const options = [targetVerse, ...distractors].sort(() => Math.random() - 0.5);

  return {
    targetVerse,
    promptVerses,
    promptHeader,
    options,
    correctVerseKey: targetVerse.verse_key,
  };
}
