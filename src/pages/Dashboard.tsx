import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, Clock, PauseCircle, PlayCircle, Search, Sparkles } from 'lucide-react';
import { db } from '../db';
import type { PrayerTimesCache, UserPreferences } from '../types/srs';

interface DashboardProps {
  prefs: UserPreferences;
  todayTimes: PrayerTimesCache | null;
  dueCount: number;
  onStartQuiz: () => void;
  onTogglePause: () => void;
  onOpenSettings: () => void;
  onSearchIbarat: (query: string) => void;
  onOpenBook: (bookId: string) => void;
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
}: DashboardProps) {
  const [quickQuery, setQuickQuery] = useState('');

  const frequentBooks =
    useLiveQuery(
      () => db.books.where('is_downloaded').equals(1).limit(3).toArray(),
      []
    ) ?? [];

  const scheduleItems = todayTimes
    ? [
        { label: 'Subuh', time: todayTimes.fajr },
        { label: 'Zuhur', time: todayTimes.dhuhr },
        { label: 'Asar', time: todayTimes.asr },
        { label: 'Maghrib', time: todayTimes.maghrib },
        { label: 'Isya', time: todayTimes.isha },
      ]
    : [];

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between rounded-2xl bg-emerald-700 p-4 text-white shadow-sm">
        <div>
          <p className="text-xs text-emerald-100">Lokasi &amp; Metode Hisab</p>
          <h1 className="text-lg font-semibold">
            {prefs.city_name} · Kemenag RI
          </h1>
          <p className="text-[11px] text-emerald-200">
            Subuh 20° · Isya 18° · Asar Shafi · Ihtiyat +{prefs.prayer_adjustments.fajr}/
            {prefs.prayer_adjustments.sunrise} mnt
          </p>
        </div>
        <button
          onClick={onOpenSettings}
          className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-medium hover:bg-emerald-500"
        >
          Ubah
        </button>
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
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Clock className="h-4 w-4 text-emerald-600" />
          Jadwal Sholat Hari Ini
        </div>
        <div className="grid grid-cols-5 gap-2 text-center">
          {scheduleItems.map((item) => (
            <div key={item.label} className="rounded-xl bg-slate-50 p-2">
              <div className="text-[11px] text-slate-500">{item.label}</div>
              <div className="text-sm font-bold text-slate-900">{item.time}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-800">Antrean Murojaah</p>
            <h2 className="text-xl font-bold text-emerald-950">{dueCount} Ayat</h2>
          </div>
          <Sparkles className="h-7 w-7 text-emerald-600" />
        </div>
        <button
          onClick={onStartQuiz}
          className="mt-4 w-full rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          MULAI MUROJAAH KILAT (~90 dtk)
        </button>
      </div>

      {frequentBooks.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <BookOpen className="h-4 w-4 text-emerald-600" />
            Kitab Offline Siap Dibaca
          </div>
          <div className="space-y-2">
            {frequentBooks.map((book) => (
              <button
                key={book.book_id}
                onClick={() => onOpenBook(book.book_id)}
                className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-left hover:bg-emerald-50"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{book.title}</div>
                  <div className="text-[11px] text-slate-500">{book.author}</div>
                </div>
                <span className="text-xs font-semibold text-emerald-700">Buka</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <button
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