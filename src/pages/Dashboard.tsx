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

interface ClockSnapshot {
  dateKey: string;
  seconds: number;
}

function getLocalClockSnapshot(timeZone: string): ClockSnapshot {
  const now = new Date();
  const dateKey = getLocalDateString(now, timeZone);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
  return { dateKey, seconds: hour * 3600 + minute * 60 + second };
}

function parseTimeToSeconds(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hh = Number(match[1]) % 24;
  const mm = Number(match[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || mm < 0 || mm >= 60) return null;
  return hh * 3600 + mm * 60;
}

function safeFormatIso(iso: string | undefined, timeZone: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return formatTimeHHMM(d, timeZone);
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hh = Math.floor(safe / 3600);
  const mm = Math.floor((safe % 3600) / 60);
  const ss = safe % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function toUtcMs(value: string | null): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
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
  const [clock, setClock] = useState<ClockSnapshot>(() => getLocalClockSnapshot(prefs.timezone));

  useEffect(() => {
    setClock(getLocalClockSnapshot(prefs.timezone));
    const timer = window.setInterval(() => {
      setClock(getLocalClockSnapshot(prefs.timezone));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [prefs.timezone]);

  const tomorrowKey = useMemo(() => addDays(clock.dateKey, 1), [clock.dateKey]);

  const activeDayTimes = useLiveQuery(
    async () => {
      const exact = await db.prayer_times_cache.get(clock.dateKey);
      return exact ?? todayTimes;
    },
    [clock.dateKey, todayTimes]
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
        const diff = toUtcMs(b.last_opened_at) - toUtcMs(a.last_opened_at);
        if (diff !== 0) return diff;
        return a.title.localeCompare(b.title);
      })
      .slice(0, 3);
  }, [downloadedBooks]);

  const nextPrayerInfo = useMemo(() => {
    const times = activeDayTimes?.times_iso;
    const tz = activeDayTimes?.timezone ?? prefs.timezone;
    if (!times) return null;

    for (const p of FARDHU_PRAYERS) {
      const timeStr = safeFormatIso(times[p.key], tz);
      if (!timeStr) continue;
      const targetSec = parseTimeToSeconds(timeStr);
      if (targetSec !== null && targetSec > clock.seconds) {
        return {
          key: p.key,
          label: p.label,
          time: timeStr,
          countdown: formatCountdown(targetSec - clock.seconds),
          isTomorrow: false,
        };
      }
    }

    const nextTz = tomorrowTimes?.timezone ?? tz;
    const nextFajrStr =
      safeFormatIso(tomorrowTimes?.times_iso?.fajr, nextTz) ??
      safeFormatIso(times.fajr, tz);
    if (!nextFajrStr) return null;

    const fajrSec = parseTimeToSeconds(nextFajrStr);
    if (fajrSec === null) return null;

    return {
      key: 'fajr' as const,
      label: 'Subuh',
      time: nextFajrStr,
      countdown: formatCountdown(86_400 - clock.seconds + fajrSec),
      isTomorrow: true,
    };
  }, [activeDayTimes, tomorrowTimes, clock.seconds, prefs.timezone]);

  const scheduleItems = useMemo(() => {
    const times = activeDayTimes?.times_iso;
    const tz = activeDayTimes?.timezone ?? prefs.timezone;
    if (!times) return [];

    const ordered: Array<{ key: PrayerName; label: string }> = [
      { key: 'fajr', label: 'Subuh' },
      { key: 'sunrise', label: 'Terbit' },
      { key: 'dhuhr', label: 'Zuhur' },
      { key: 'asr', label: 'Asar' },
      { key: 'maghrib', label: 'Maghrib' },
      { key: 'isha', label: 'Isya' },
    ];

    return ordered.map((item) => ({
      ...item,
      time: safeFormatIso(times[item.key], tz) ?? '--:--',
    }));
  }, [activeDayTimes, prefs.timezone]);

  const adj = prefs.prayer_adjustments;
  const fmtAdj = (n: number) => (n >= 0 ? `+${n}` : String(n));
  const locationLabel =
    prefs.city_name?.trim() ||
    (prefs.location_mode === 'gps' ? 'Lokasi GPS Lokal' : 'Lokasi belum diatur');
  const coordLabel =
    prefs.lat !== null && prefs.lng !== null
      ? `${prefs.lat.toFixed(4)}, ${prefs.lng.toFixed(4)}`
      : 'Koordinat belum tersedia';

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="space-y-3 rounded-2xl bg-emerald-700 p-4 text-white shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-emerald-100">
              Lokasi ({prefs.location_mode === 'gps' ? 'GPS Lokal' : 'Kota Offline'}) &amp; Metode Hisab
            </p>
            <h1 className="truncate text-lg font-semibold">
              {locationLabel} · Kemenag RI
            </h1>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-100">
              <MapPin className="h-3 w-3 shrink-0" />
              {coordLabel} · {prefs.timezone}
            </p>
            <p className="mt-0.5 text-[10px] text-emerald-200">
              Subuh 20° · Isya 18° · Asar Shafi · Elevasi: 0 m (default) · Ihtiyat (
              {fmtAdj(adj.fajr)}/{fmtAdj(adj.sunrise)}/{fmtAdj(adj.dhuhr)}/{fmtAdj(adj.asr)}/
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
            type="search"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            aria-label="Cari ibarat atau ayat"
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
          {activeDayTimes && (
            <span className="text-[11px] text-slate-500">{activeDayTimes.date_local}</span>
          )}
        </div>
        {scheduleItems.length > 0 ? (
          <div className="grid grid-cols-3 gap-2 text-center">
            {scheduleItems.map((item) => {
              const isNext =
                nextPrayerInfo && !nextPrayerInfo.isTomorrow && nextPrayerInfo.key === item.key;
              return (
                <div
                  key={item.key}
                  className={`rounded-xl border p-2 ${isNext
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
        ) : (
          <p className="text-xs text-slate-500">
            Jadwal sholat belum tersedia. Pilih kota atau GPS lokal di Pengaturan.
          </p>
        )}
      </div>

      <div
        className={`rounded-2xl border p-4 ${prefs.is_pause_mode
            ? 'border-amber-200 bg-amber-50'
            : 'border-emerald-200 bg-emerald-50'
          }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <p
              className={`text-xs font-medium ${prefs.is_pause_mode ? 'text-amber-800' : 'text-emerald-800'
                }`}
            >
              Antrean Murojaah Hari Ini
            </p>
            <h2
              className={`text-xl font-bold ${prefs.is_pause_mode ? 'text-amber-950' : 'text-emerald-950'
                }`}
            >
              {prefs.is_pause_mode
                ? 'Dijeda (Pause Mode)'
                : dueCount > 0
                  ? `${dueCount} Ayat`
                  : 'Tuntas Hari Ini'}
            </h2>
          </div>
          {prefs.is_pause_mode ? (
            <PauseCircle className="h-7 w-7 text-amber-600" />
          ) : (
            <Sparkles className="h-7 w-7 text-emerald-600" />
          )}
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onStartQuiz}
            className={`flex-1 rounded-xl py-3 text-xs font-semibold text-white ${prefs.is_pause_mode
                ? 'bg-amber-700 hover:bg-amber-800'
                : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
          >
            {prefs.is_pause_mode
              ? 'BUKA HUB KUIS (LATIHAN MANUAL)'
              : dueCount > 0
                ? 'MULAI MUROJAAH KILAT (~90 dtk)'
                : 'BUKA HUB KUIS / LATIHAN'}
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
        className={`flex w-full items-center justify-between rounded-2xl border p-4 text-left ${prefs.is_pause_mode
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
              ? 'Jadwal kuis dibekukan & pengingat mikro dimatikan; adzan tetap aktif.'
              : 'Aktifkan saat safar, sakit, atau berhalangan.'}
          </div>
        </div>
        {prefs.is_pause_mode ? (
          <PlayCircle className="h-6 w-6 shrink-0 text-amber-600" />
        ) : (
          <PauseCircle className="h-6 w-6 shrink-0 text-slate-400" />
        )}
      </button>
    </div>
  );
}