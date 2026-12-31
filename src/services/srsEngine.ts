import type { Surah, Verse } from '../types/quran';
import type { HifzProgress, HifzStatus, QuizQuestion } from '../types/srs';
import type { ReaderTheme } from '../types/library';
import { addDays, diffDays } from '../utils/date';
import { getArabicRhyme } from '../utils/arabic';

export interface ContextualPeekVerses {
  prev: Verse | null;
  target: Verse;
  next: Verse | null;
}

/**
 * Ambang waktu cepat dinamis berbasis word_count (sudah bersih dari Basmalah).
 */
export function getFastThresholdMs(wordCount: number): number {
  return 3000 + wordCount * 1200;
}

/**
 * Menentukan kualitas jawaban (q): 1, 3, 4, atau 5.
 */
export function evaluateQuality(
  isCorrect: boolean,
  hintUsed: boolean,
  responseTimeMs: number,
  wordCount: number
): number {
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
  quality: number,
  todayLocal: string
): { progress: HifzProgress; isDueReview: boolean } {
  const nowIso = new Date().toISOString();
  const base: HifzProgress = existing ?? {
    verse_key: verseKey,
    status: 'new',
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    lapse_count: 0,
    introduced_date: null,
    next_review_date: null,
    last_reviewed_date: null,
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
    status = interval_days >= 14 ? 'review' : 'learning';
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
  pauseEndedDate: string
): HifzProgress[] {
  const pausedDays = diffDays(pauseEndedDate, pauseStartedDate);
  if (pausedDays <= 0) return items;

  const nowIso = new Date().toISOString();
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
 * Pemetaan status hafalan ke kelas warna lembut Heatmap Mushaf (dukungan tema terang/sepia/gelap).
 */
export function getHeatmapClass(
  progress?: HifzProgress,
  theme: ReaderTheme = 'light'
): string {
  const status: HifzStatus = progress?.status ?? 'new';
  const isWeak =
    status === 'weak' ||
    Boolean(progress && progress.lapse_count >= 2 && progress.interval_days <= 3);

  if (theme === 'dark') {
    if (isWeak) return 'bg-red-950/60 border-red-700/70 text-red-100';
    if (status === 'learning') return 'bg-amber-950/60 border-amber-600/70 text-amber-100';
    if (status === 'review') return 'bg-emerald-950/60 border-emerald-700/70 text-emerald-100';
    return 'bg-slate-900 border-slate-800 text-slate-100';
  }

  if (theme === 'sepia') {
    if (isWeak) return 'bg-red-200/60 border-red-400/70 text-red-950';
    if (status === 'learning') return 'bg-amber-200/80 border-amber-500/70 text-amber-950';
    if (status === 'review') return 'bg-emerald-200/65 border-emerald-500/70 text-emerald-950';
    return 'bg-amber-100/70 border-amber-300/80 text-amber-950';
  }

  if (isWeak) return 'bg-red-50 border-red-200 text-red-900';
  if (status === 'learning') return 'bg-amber-50 border-amber-200 text-amber-900';
  if (status === 'review') return 'bg-emerald-50 border-emerald-200 text-emerald-900';
  return 'bg-white border-slate-200 text-slate-900';
}

function groupVersesBySurah(allVerses: Verse[]): Map<number, Verse[]> {
  const bySurah = new Map<number, Verse[]>();
  for (const v of allVerses) {
    const list = bySurah.get(v.surah_number) ?? [];
    list.push(v);
    bySurah.set(v.surah_number, list);
  }
  for (const list of bySurah.values()) {
    list.sort((a, b) => a.ayah_number - b.ayah_number);
  }
  return bySurah;
}

function hasRepeatedSequence(
  bySurah: Map<number, Verse[]>,
  candidateSeq: Verse[],
  targetSurahNumber: number,
  targetStartIdx: number
): boolean {
  const seqLen = candidateSeq.length;
  if (seqLen === 0) return false;

  for (const [surahNum, surahVerses] of bySurah.entries()) {
    const maxStart = surahVerses.length - seqLen;
    for (let start = 0; start <= maxStart; start++) {
      if (surahNum === targetSurahNumber && start === targetStartIdx) continue;

      let matchesAll = true;
      for (let offset = 0; offset < seqLen; offset++) {
        if (
          surahVerses[start + offset].text_normalized !==
          candidateSeq[offset].text_normalized
        ) {
          matchesAll = false;
          break;
        }
      }

      if (matchesAll) {
        return true;
      }
    }
  }

  return false;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Mengambil konteks ayat sebelum, target, dan sesudah untuk Contextual Peek Mushaf.
 */
export function getContextualPeekVerses(
  targetVerse: Verse,
  allVerses: Verse[]
): ContextualPeekVerses {
  const sameSurah = allVerses
    .filter((v) => v.surah_number === targetVerse.surah_number)
    .sort((a, b) => a.ayah_number - b.ayah_number);

  const prev = sameSurah.find((v) => v.ayah_number === targetVerse.ayah_number - 1) ?? null;
  const next = sameSurah.find((v) => v.ayah_number === targetVerse.ayah_number + 1) ?? null;

  return { prev, target: targetVerse, next };
}

/**
 * Generator soal pilihan ganda cerdas (Prioritas 2: Rima, Prioritas 3: Ayat Berdekatan, Cadangan Lintas Surat).
 * Mendukung perluasan konteks rangkaian multi-ayat berulang dan pemantik "Awal surat ...".
 */
export function buildQuizQuestion(
  targetVerse: Verse,
  allVerses: Verse[],
  surahMap: Map<number, Surah>
): QuizQuestion {
  const bySurah = groupVersesBySurah(allVerses);
  const sameSurah = bySurah.get(targetVerse.surah_number) ?? [];
  const targetSurah = surahMap.get(targetVerse.surah_number);
  const surahLabel = targetSurah?.name_simple ?? `Surat ${targetVerse.surah_number}`;

  let promptVerses: Verse[] = [];
  let promptHeader: string | null = null;

  if (targetVerse.ayah_number === 1) {
    promptHeader = `Awal surat ${surahLabel} …`;
  } else {
    const prevIdx = sameSurah.findIndex((v) => v.ayah_number === targetVerse.ayah_number - 1);
    if (prevIdx >= 0) {
      let startIdx = prevIdx;
      promptVerses = [sameSurah[startIdx]];

      while (
        startIdx > 0 &&
        sameSurah[startIdx - 1].ayah_number === promptVerses[0].ayah_number - 1 &&
        hasRepeatedSequence(bySurah, promptVerses, targetVerse.surah_number, startIdx)
      ) {
        startIdx -= 1;
        promptVerses = [sameSurah[startIdx], ...promptVerses];
      }

      if (hasRepeatedSequence(bySurah, promptVerses, targetVerse.surah_number, startIdx)) {
        promptHeader = `QS. ${surahLabel} (ayat berulang)`;
      }
    } else {
      promptHeader = `QS. ${surahLabel} · lanjutan ayat ke-${targetVerse.ayah_number}`;
    }
  }

  const targetRhyme = getArabicRhyme(targetVerse.text_normalized);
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

  // Prioritas 2: Rima akhir sama dalam juz yang sama
  pushUnique(
    allVerses.filter(
      (v) =>
        v.juz_number === targetVerse.juz_number &&
        getArabicRhyme(v.text_normalized) === targetRhyme
    )
  );
  // Prioritas 3: Ayat berdekatan dalam surat yang sama (tanpa mutasi array)
  pushUnique(
    [...sameSurah].sort(
      (a, b) =>
        Math.abs(a.ayah_number - targetVerse.ayah_number) -
        Math.abs(b.ayah_number - targetVerse.ayah_number)
    )
  );
  // Cadangan lintas surat dalam juz yang sama
  pushUnique(allVerses.filter((v) => v.juz_number === targetVerse.juz_number));
  // Cadangan terakhir jika dataset lokal masih kecil (misal sampel awal)
  pushUnique(allVerses);

  const options = shuffleArray([targetVerse, ...distractors]);

  return {
    targetVerse,
    promptVerses,
    promptHeader,
    options,
    correctVerseKey: targetVerse.verse_key,
  };
}