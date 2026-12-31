import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  BookOpen,
  Clock,
  MapPin,
  PauseCircle,
  PlayCircle,
  Search,
  Sparkles,
} from 'lucide-react';
import { db } from '../db';
import type { PrayerName, PrayerTimesCache, UserPreferences } from '../types/preferences';
import { addDays, formatTimeHHMM, getLocalDateString } from '../utils/date';

interface DashboardProps {
  prefs: UserPreferences;
  todayTimes: PrayerTimesCache | null;
  dueCount: number;
  onStartQuiz: () => void;
  onTogglePause: () => void;
  onOpenSettings: () => void;
  onSearchIbarat: (query: string) => void;
  onOpenBook: (bookId: string) => void;
  onOpenProgress?: () => void;
}

const FARDHU_PRAYERS: { key: Exclude<PrayerName, 'sunrise'>; label: string }[] = [
  { key: 'fajr', label: 'Subuh' },
  { key: 'dhuhr', label: 'Zuhur' },
  { key: 'asr', label: 'Asar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isya' },
];

function getLocalClockSeconds(timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
  return hour * 3600 + minute * 60 + second;
}

function parseTimeToSeconds(hhmm: string): number | null {
  const [hh, mm] = hhmm.split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return hh * 3600 + mm * 60;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hh = Math.floor(safe / 3600);
  const mm = Math.floor((safe % 3600) / 60);
  const ss = safe % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function Dashboard({
  prefs,
  todayTimes,
  dueCount,
  onStartQuiz,
  onTogglePause,
  onOpenSettings,
  onSearchIbarat,
  onOpenBook,
  onOpenProgress,
}: DashboardProps) {
  const [quickQuery, setQuickQuery] = useState('');
  const [nowSeconds, setNowSeconds] = useState<number>(() =>
    getLocalClockSeconds(prefs.timezone)
  );

  useEffect(() => {
    setNowSeconds(getLocalClockSeconds(prefs.timezone));
    const timer = window.setInterval(() => {
      setNowSeconds(getLocalClockSeconds(prefs.timezone));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [prefs.timezone]);

  const tomorrowKey = useMemo(
    () => addDays(getLocalDateString(new Date(), prefs.timezone), 1),
    [prefs.timezone]
  );

  const tomorrowTimes = useLiveQuery(
    () => db.prayer_times_cache.get(tomorrowKey),
    [tomorrowKey]
  );

  const downloadedBooks =
    useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];

  const recentBooks = useMemo(() => {
    return [...downloadedBooks]
      .sort((a, b) => {
        const aTime = a.last_opened_at ?? '';
        const bTime = b.last_opened_at ?? '';
        if (aTime !== bTime) return bTime.localeCompare(aTime);
        return a.title.localeCompare(b.title);
      })
      .slice(0, 3);
  }, [downloadedBooks]);

  const nextPrayerInfo = useMemo(() => {
    if (!todayTimes) return null;

    for (const p of FARDHU_PRAYERS) {
      const timeStr = formatTimeHHMM(new Date(todayTimes.times_iso[p.key]), todayTimes.timezone);
      const targetSec = parseTimeToSeconds(timeStr);
      if (targetSec !== null && targetSec > nowSeconds) {
        return {
          key: p.key,
          label: p.label,
          time: timeStr,
          countdown: formatCountdown(targetSec - nowSeconds),
          isTomorrow: false,
        };
      }
    }

    const nextFajrStr = tomorrowTimes
      ? formatTimeHHMM(new Date(tomorrowTimes.times_iso.fajr), tomorrowTimes.timezone)
      : formatTimeHHMM(new Date(todayTimes.times_iso.fajr), todayTimes.timezone);
    const fajrSec = parseTimeToSeconds(nextFajrStr);
    if (fajrSec === null) return null;
    return {
      key: 'fajr' as const,
      label: 'Subuh',
      time: nextFajrStr,
      countdown: formatCountdown(86_400 - nowSeconds + fajrSec),
      isTomorrow: true,
    };
  }, [todayTimes, tomorrowTimes, nowSeconds]);

  const scheduleItems = todayTimes
    ? [
        { key: 'fajr' as const, label: 'Subuh', time: formatTimeHHMM(new Date(todayTimes.times_iso.fajr), todayTimes.timezone) },
        { key: 'sunrise' as const, label: 'Terbit', time: formatTimeHHMM(new Date(todayTimes.times_iso.sunrise), todayTimes.timezone) },
        { key: 'dhuhr' as const, label: 'Zuhur', time: formatTimeHHMM(new Date(todayTimes.times_iso.dhuhr), todayTimes.timezone) },
        { key: 'asr' as const, label: 'Asar', time: formatTimeHHMM(new Date(todayTimes.times_iso.asr), todayTimes.timezone) },
        { key: 'maghrib' as const, label: 'Maghrib', time: formatTimeHHMM(new Date(todayTimes.times_iso.maghrib), todayTimes.timezone) },
        { key: 'isha' as const, label: 'Isya', time: formatTimeHHMM(new Date(todayTimes.times_iso.isha), todayTimes.timezone) },
      ]
    : [];

  const adj = prefs.prayer_adjustments;
  const fmtAdj = (n: number) => (n >= 0 ? `+${n}` : String(n));

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="space-y-3 rounded-2xl bg-emerald-700 p-4 text-white shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-emerald-100">Lokasi &amp; Metode Hisab</p>
            <h1 className="truncate text-lg font-semibold">
              {prefs.city_name} · Kemenag RI
            </h1>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-100">
              <MapPin className="h-3 w-3 shrink-0" />
              {(prefs.lat ?? -6.1783).toFixed(4)}, {(prefs.lng ?? 106.6319).toFixed(4)} · {prefs.timezone}
            </p>
            <p className="mt-0.5 text-[10px] text-emerald-200">
              Subuh 20° · Isya 18° · Asar Shafi · Ihtiyat ({fmtAdj(adj.fajr)}/
              {fmtAdj(adj.sunrise)}/{fmtAdj(adj.dhuhr)}/{fmtAdj(adj.asr)}/
              {fmtAdj(adj.maghrib)}/{fmtAdj(adj.isha)} mnt)
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-medium hover:bg-emerald-500"
          >
            Ubah
          </button>
        </div>

        {nextPrayerInfo && (
          <div className="flex items-center justify-between rounded-xl bg-emerald-800/70 px-3 py-2.5">
            <div>
              <p className="text-[11px] text-emerald-200">
                Menuju {nextPrayerInfo.label}
                {nextPrayerInfo.isTomorrow ? ' (Besok)' : ''} · {nextPrayerInfo.time}
              </p>
              <p className="font-mono text-xl font-bold tracking-wide text-white">
                {nextPrayerInfo.countdown}
              </p>
            </div>
            <Clock className="h-6 w-6 text-emerald-200" />
          </div>
        )}
      </div>

      {/* Quick Search Cari Ibarat */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSearchIbarat(quickQuery.trim());
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="Cari ibarat atau ayat (contoh: kematian, niat)..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white"
        >
          Cari
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Clock className="h-4 w-4 text-emerald-600" />
            Jadwal Sholat Hari Ini
          </div>
          {todayTimes && (
            <span className="text-[11px] text-slate-500">{todayTimes.date_local}</span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {scheduleItems.map((item) => {
            const isNext =
              nextPrayerInfo && !nextPrayerInfo.isTomorrow && nextPrayerInfo.key === item.key;
            return (
              <div
                key={item.key}
                className={`rounded-xl border p-2 ${
                  isNext
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : item.key === 'sunrise'
                    ? 'border-amber-200 bg-amber-50/60 text-amber-900'
                    : 'border-transparent bg-slate-50 text-slate-900'
                }`}
              >
                <div className="text-[11px] opacity-75">{item.label}</div>
                <div className="text-sm font-bold">{item.time}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-800">Antrean Murojaah Hari Ini</p>
            <h2 className="text-xl font-bold text-emerald-950">
              {dueCount > 0 ? `${dueCount} Ayat` : 'Tuntas Hari Ini'}
            </h2>
          </div>
          <Sparkles className="h-7 w-7 text-emerald-600" />
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onStartQuiz}
            className="flex-1 rounded-xl bg-emerald-700 py-3 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            {dueCount > 0 ? 'MULAI MUROJAAH KILAT (~90 dtk)' : 'BUKA HUB KUIS / LATIHAN'}
          </button>
          {onOpenProgress && (
            <button
              type="button"
              onClick={onOpenProgress}
              aria-label="Lihat progres hafalan"
              className="flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800"
            >
              <BarChart3 className="h-4 w-4" />
              Progres
            </button>
          )}
        </div>
      </div>

      {recentBooks.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <BookOpen className="h-4 w-4 text-emerald-600" />
            Kitab Terakhir Dibuka &amp; Siap Offline
          </div>
          <div className="space-y-2">
            {recentBooks.map((book) => (
              <button
                type="button"
                key={book.book_id}
                onClick={() => onOpenBook(book.book_id)}
                className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-left hover:bg-emerald-50"
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate text-xs font-bold text-slate-900">{book.title}</div>
                  <div className="truncate text-[11px] text-slate-500">
                    {book.author}
                    {book.last_opened_at ? ' · Terakhir dibuka' : ' · Siap offline'}
                  </div>
                </div>
                <span className="shrink-0 text-xs font-semibold text-emerald-700">Buka</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={onTogglePause}
        className={`flex w-full items-center justify-between rounded-2xl border p-4 text-left ${
          prefs.is_pause_mode
            ? 'border-amber-300 bg-amber-50 text-amber-900'
            : 'border-slate-200 bg-white text-slate-800'
        }`}
      >
        <div>
          <div className="text-sm font-semibold">
            Pause Mode: {prefs.is_pause_mode ? 'Aktif' : 'Nonaktif'}
          </div>
          <div className="text-xs opacity-80">
            {prefs.is_pause_mode
              ? 'Jadwal kuis dibekukan & pengingat mikro dimatikan.'
              : 'Aktifkan saat safar, sakit, atau berhalangan.'}
          </div>
        </div>
        {prefs.is_pause_mode ? (
          <PlayCircle className="h-6 w-6 text-amber-600" />
        ) : (
          <PauseCircle className="h-6 w-6 text-slate-400" />
        )}
      </button>
    </div>
  );
}