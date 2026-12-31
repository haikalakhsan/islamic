import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, BookOpenCheck, Clock, History, Target } from 'lucide-react';
import { db } from '../db';
import type { Verse } from '../types/quran';
import type { HifzProgress } from '../types/srs';
import type { UserPreferences } from '../types/preferences';
import { getHeatmapClass } from '../services/srsEngine';
import { getLocalDateString } from '../utils/date';

interface ProgressProps {
  prefs: UserPreferences;
  onOpenSurah: (surahNumber: number) => void;
  onStartQuiz: () => void;
}

export function Progress({ prefs, onOpenSurah, onStartQuiz }: ProgressProps) {
  const today = getLocalDateString(new Date(), prefs.timezone);

  const surahs = useLiveQuery(() => db.surahs.orderBy('surah_number').toArray(), []) ?? [];
  const verses = useLiveQuery(() => db.verses.toArray(), []) ?? [];
  const progressList = useLiveQuery(() => db.hifz_progress.toArray(), []) ?? [];
  const quizLogs =
    useLiveQuery(() => db.quiz_logs.orderBy('answered_at').reverse().limit(15).toArray(), []) ?? [];
  const totalLogsCount = useLiveQuery(() => db.quiz_logs.count(), []) ?? 0;
  const correctLogsCount =
    useLiveQuery(
      () => db.quiz_logs.filter((log) => log.is_correct).count(),
      []
    ) ?? 0;

  const progressMap = new Map<string, HifzProgress>(progressList.map((p) => [p.verse_key, p]));

  const inScopeVerses = verses.filter((v) =>
    prefs.hifz_scope.type === 'juz'
      ? prefs.hifz_scope.ids.includes(v.juz_number)
      : prefs.hifz_scope.ids.includes(v.surah_number)
  );
  const dueReviews = inScopeVerses.filter((v) => {
    const p = progressMap.get(v.verse_key);
    return p && p.status !== 'new' && p.next_review_date !== null && today >= p.next_review_date;
  }).length;

  const introducedToday = progressList.filter((p) => p.introduced_date === today).length;
  const remainingNew = Math.max(0, prefs.daily_new_limit - introducedToday);
  const weakCount = progressList.filter((p) => p.status === 'weak').length;
  const learningCount = progressList.filter((p) => p.status === 'learning').length;
  const reviewCount = progressList.filter((p) => p.status === 'review').length;
  const accuracy = totalLogsCount > 0 ? Math.round((correctLogsCount / totalLogsCount) * 100) : 0;

  const versesBySurah = new Map<number, Verse[]>();
  const sortedVerses = [...verses].sort(
    (a, b) => a.surah_number - b.surah_number || a.ayah_number - b.ayah_number
  );
  for (const v of sortedVerses) {
    const group = versesBySurah.get(v.surah_number) ?? [];
    group.push(v);
    versesBySurah.set(v.surah_number, group);
  }

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Progres Hafalan (Lokal)</h1>
          <p className="text-xs text-slate-500">
            Cakupan aktif: {prefs.hifz_scope.type === 'juz' ? 'Juz' : 'Surat'}{' '}
            {prefs.hifz_scope.ids.join(', ')}
            {prefs.is_pause_mode ? ' · Pause Mode Aktif' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onStartQuiz}
          className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"
        >
          Latihan
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-800">
            <Clock className="h-4 w-4" />
            Jatuh Tempo
          </div>
          <p className="mt-1 text-2xl font-bold text-emerald-950">{dueReviews}</p>
          <p className="text-[11px] text-emerald-700">ayat perlu murojaah</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Target className="h-4 w-4 text-emerald-600" />
            Kuota Ayat Baru
          </div>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {introducedToday}/{prefs.daily_new_limit}
          </p>
          <p className="text-[11px] text-slate-500">sisa {remainingNew} ayat hari ini</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <BookOpenCheck className="h-4 w-4 text-emerald-600" />
            Ringkasan Status &amp; Akurasi
          </h2>
          <span className="text-xs font-bold text-emerald-700">{accuracy}% benar</span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-xl border border-red-200 bg-red-50 p-2 text-red-900">
            <div className="text-base font-bold">{weakCount}</div>
            <div>Rawan</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2 text-amber-900">
            <div className="text-base font-bold">{learningCount}</div>
            <div>Dikuatkan</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
            <div className="text-base font-bold">{reviewCount}</div>
            <div>Mantap</div>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Total {totalLogsCount} jawaban tersimpan lokal. Tanpa hukuman streak—gunakan Pause Mode
          saat safar atau berhalangan.
        </p>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-800">Heatmap per Surat</h2>
        {surahs.map((surah) => {
          const surahVerses = versesBySurah.get(surah.surah_number) ?? [];
          if (surahVerses.length === 0) return null;
          return (
            <div key={surah.surah_number} className="space-y-1.5">
              <button
                type="button"
                onClick={() => onOpenSurah(surah.surah_number)}
                className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-700 hover:text-emerald-700"
              >
                <span>
                  {surah.surah_number}. {surah.name_simple} ({surahVerses.length} ayat)
                </span>
                <span className="text-emerald-700">Buka Mushaf</span>
              </button>
              <div className="flex flex-wrap gap-1">
                {surahVerses.map((v) => {
                  const prog = progressMap.get(v.verse_key);
                  return (
                    <button
                      key={v.verse_key}
                      type="button"
                      onClick={() => onOpenSurah(surah.surah_number)}
                      title={`${v.verse_key} (${prog?.status ?? 'new'})`}
                      className={`h-6 w-6 rounded border text-[10px] font-medium ${getHeatmapClass(
                        prog
                      )}`}
                    >
                      {v.ayah_number}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {sortedVerses.length === 0 && (
          <p className="text-xs text-slate-500">Dataset ayat belum termuat.</p>
        )}
      </div>

      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <History className="h-4 w-4 text-emerald-600" />
          Riwayat Sesi Terbaru
        </h2>
        {quizLogs.map((log) => (
          <div
            key={log.client_event_id}
            className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
          >
            <div>
              <div className="font-semibold text-slate-900">
                QS. {log.verse_key}{' '}
                <span className="font-normal text-slate-500">
                  · {log.is_due_review ? 'Jatuh Tempo' : 'Latihan Ulang'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                q={log.quality} · {(log.response_time_ms / 1000).toFixed(1)} dtk ·{' '}
                {new Intl.DateTimeFormat('id-ID', {
                  timeZone: prefs.timezone,
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(new Date(log.answered_at))}
              </div>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                log.is_correct ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
              }`}
            >
              {log.is_correct ? 'Benar' : 'Ulang'}
            </span>
          </div>
        ))}
        {quizLogs.length === 0 && (
          <p className="py-4 text-center text-xs text-slate-500">
            Belum ada riwayat kuis. Selesaikan sesi pertama untuk melihat catatan di sini.
          </p>
        )}
      </div>
    </div>
  );
}