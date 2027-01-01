import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  AlertTriangle,
  BookOpen,
  BrainCircuit,
  Home,
  Library as LibraryIcon,
  Settings as SettingsIcon,
} from 'lucide-react';
import { db, DEFAULT_PREFERENCES, ensureDatabaseSeeded } from './db';
import type { SearchResultItem } from './types/library';
import type { UserPreferences } from './types/preferences';
import { usePrayerTimes } from './hooks/usePrayerTimes';
import {
  requestNotificationPermission,
  rescheduleAlarmsFromCache,
} from './services/alarm';
import { applyPauseShift } from './services/srsEngine';
import { getLocalDateString, nowUtcIso } from './utils/date';
import { Dashboard } from './pages/Dashboard';
import { QuranReader } from './pages/QuranReader';
import { QuizArena } from './pages/QuizArena';
import { Settings } from './pages/Settings';
import { Library } from './pages/Library';
import { BookReader } from './pages/BookReader';
import { SearchIbarat } from './pages/SearchIbarat';
import { AskBookAI } from './pages/AskBookAI';

const ENABLE_ADMIN = import.meta.env.VITE_ENABLE_ADMIN === 'true';
const LazyAdminImporter = ENABLE_ADMIN
  ? lazy(() =>
    import('./pages/AdminImporter').then((m) => ({ default: m.AdminImporter })),
  )
  : null;

type Tab = 'home' | 'mushaf' | 'library' | 'quiz' | 'settings';
type SubView =
  | { type: 'none' }
  | { type: 'book'; bookId: string; page: number }
  | { type: 'search'; query: string }
  | { type: 'ask-ai'; question: string }
  | { type: 'admin' };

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

function extractExtraRoute(extra: unknown): string | null {
  if (typeof extra !== 'object' || extra === null || !('route' in extra)) return null;
  const route = extra.route;
  return typeof route === 'string' ? route : null;
}

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [subViewStack, setSubViewStack] = useState<Exclude<SubView, { type: 'none' }>[]>([]);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [quranJump, setQuranJump] = useState<{ surah?: number; page?: number | null }>({});
  const [onboardingStep, setOnboardingStep] = useState<1 | 2 | 3 | 4>(1);
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);

  const pendingRebuildRef = useRef(false);

  const initDatabase = async () => {
    setInitError(null);
    setReady(false);
    try {
      await ensureDatabaseSeeded();
      const row = await db.preferences.get('user_preferences');
      if (row) {
        const stored = row.value as Partial<UserPreferences>;
        setPrefs({
          ...DEFAULT_PREFERENCES,
          ...stored,
          prayer_adjustments: {
            ...DEFAULT_PREFERENCES.prayer_adjustments,
            ...(stored.prayer_adjustments ?? {}),
          },
        });
      }
      setReady(true);
      if (Capacitor.isNativePlatform()) {
        void rescheduleAlarmsFromCache().catch(() => undefined);
      }
    } catch (err) {
      setInitError(err instanceof Error ? err.message : 'Gagal memuat basis data lokal IndexedDB.');
    }
  };

  useEffect(() => {
    void initDatabase();
  }, []);

  const { todayTimes, refresh } = usePrayerTimes(prefs);
  const cities = useLiveQuery(() => db.cities.orderBy('name').toArray(), []) ?? [];

  useEffect(() => {
    if (!pendingRebuildRef.current) return;
    pendingRebuildRef.current = false;
    void refresh(true);
  }, [prefs, refresh]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cleanup: (() => void) | undefined;

    void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const route = extractExtraRoute(action.notification.extra);
      if (route === '/quiz' || route === '/quiz/session') {
        setSubViewStack([]);
        setTab('quiz');
      }
    }).then((handle) => {
      cleanup = () => {
        void handle.remove();
      };
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void rescheduleAlarmsFromCache().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cleanup?.();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const juzScopeKey = prefs.hifz_scope.ids.join(',');

  const dueCount =
    useLiveQuery(async () => {
      if (prefs.is_pause_mode) return 0;
      const today = getLocalDateString(new Date(), prefs.timezone);
      const [allVerses, allProgress] = await Promise.all([
        db.verses.toArray(),
        db.hifz_progress.toArray(),
      ]);

      const inScope =
        prefs.hifz_scope.ids.length > 0
          ? allVerses.filter((v) =>
            prefs.hifz_scope.type === 'juz'
              ? prefs.hifz_scope.ids.includes(v.juz_number)
              : prefs.hifz_scope.ids.includes(v.surah_number),
          )
          : allVerses;
      const progMap = new Map(allProgress.map((p) => [p.verse_key, p]));

      let due = 0;
      let unstartedInScope = 0;
      for (const v of inScope) {
        const p = progMap.get(v.verse_key);
        if (!p || p.status === 'new') {
          unstartedInScope += 1;
        } else if (p.next_review_date !== null && today >= p.next_review_date) {
          due += 1;
        }
      }

      const introducedToday = allProgress.filter((p) => p.introduced_date === today).length;
      const remainingNew = Math.min(
        unstartedInScope,
        Math.max(0, prefs.daily_new_limit - introducedToday),
      );
      return Math.min(prefs.daily_target_questions, due + remainingNew);
    }, [
      prefs.timezone,
      prefs.daily_target_questions,
      prefs.daily_new_limit,
      prefs.is_pause_mode,
      juzScopeKey,
    ]) ?? 0;

  const updatePrefs = async (next: UserPreferences, rebuildPrayer = false) => {
    const stamped: UserPreferences = {
      ...next,
      updated_at: nowUtcIso(),
    };
    await db.preferences.put({ key: 'user_preferences', value: stamped });
    if (rebuildPrayer) {
      pendingRebuildRef.current = true;
    }
    setPrefs(stamped);
  };

  const togglePauseMode = async () => {
    const today = getLocalDateString(new Date(), prefs.timezone);
    if (!prefs.is_pause_mode) {
      await updatePrefs(
        {
          ...prefs,
          is_pause_mode: true,
          active_pause_session_id: createUuid(),
          pause_started_date: today,
        },
        true,
      );
      return;
    }

    const nextPrefs: UserPreferences = {
      ...prefs,
      is_pause_mode: false,
      active_pause_session_id: null,
      pause_started_date: null,
      updated_at: nowUtcIso(),
    };

    await db.transaction('rw', db.hifz_progress, db.preferences, async () => {
      if (prefs.active_pause_session_id && prefs.pause_started_date) {
        const allProgress = await db.hifz_progress.toArray();
        const shifted = applyPauseShift(
          allProgress,
          prefs.active_pause_session_id,
          prefs.pause_started_date,
          today,
        );
        await db.hifz_progress.bulkPut(shifted);
      }
      await db.preferences.put({ key: 'user_preferences', value: nextPrefs });
    });

    pendingRebuildRef.current = true;
    setPrefs(nextPrefs);
  };

  const pushSubView = (view: Exclude<SubView, { type: 'none' }>) => {
    if (view.type === 'admin' && !ENABLE_ADMIN) return;
    setSubViewStack((prev) => [...prev, view]);
  };

  const popSubView = () => {
    setSubViewStack((prev) => prev.slice(0, -1));
  };

  const openSearchResult = (item: SearchResultItem) => {
    if (item.target_type === 'quran') {
      setSubViewStack([]);
      setQuranJump({ surah: item.surah_number, page: item.page_number });
      setTab('mushaf');
    } else if (item.book_id) {
      pushSubView({ type: 'book', bookId: item.book_id, page: item.page_number });
    }
  };

  const switchTab = (nextTab: Tab) => {
    setSubViewStack([]);
    setTab(nextTab);
  };

  const handleRequestNotifications = async () => {
    try {
      const granted = await requestNotificationPermission();
      setNotifFeedback(
        granted
          ? 'Notifikasi aktif. Anda dapat mengatur jadwal adzan & kuis mikro di Setelan.'
          : 'Izin notifikasi belum aktif. Anda bisa mengaktifkannya nanti di Setelan.',
      );
      if (granted && Capacitor.isNativePlatform()) {
        await rescheduleAlarmsFromCache().catch(() => undefined);
      }
    } catch {
      setNotifFeedback('Gagal meminta izin notifikasi pada perangkat ini.');
    }
  };

  const activeSubView: SubView =
    subViewStack.length > 0 ? subViewStack[subViewStack.length - 1] : { type: 'none' };

  if (initError) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center">
        <AlertTriangle className="h-8 w-8 text-red-600" />
        <p className="text-sm font-semibold text-slate-900">Gagal memuat aplikasi offline</p>
        <p className="text-xs text-slate-600">{initError}</p>
        <button
          type="button"
          onClick={() => void initDatabase()}
          className="rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white"
        >
          Coba Lagi
        </button>
      </div>
    );
  }

  if (!ready) {
    return <div className="p-8 text-center text-sm text-slate-500">Memuat basis data offline...</div>;
  }

  return (
    <div data-theme={prefs.theme} className="mx-auto min-h-screen max-w-md bg-slate-50">
      {/* Onboarding 4 Langkah */}
      {!prefs.onboarding_completed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-emerald-900">
                Selamat Datang di Hifz &amp; Kitab
              </h2>
              <span className="text-[11px] font-semibold text-slate-400">
                {onboardingStep} / 4
              </span>
            </div>

            {onboardingStep === 1 && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600">
                  Pilih kota awal untuk jadwal sholat Kemenag RI offline:
                </p>
                <select
                  value={prefs.city_id ?? ''}
                  onChange={(e) => {
                    const found = cities.find((c) => c.id === e.target.value);
                    if (!found) return;
                    void updatePrefs(
                      {
                        ...prefs,
                        location_mode: 'city',
                        city_id: found.id,
                        city_name: found.name,
                        lat: found.lat,
                        lng: found.lng,
                        timezone: found.timezone,
                      },
                      true,
                    );
                  }}
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
                >
                  {cities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}, {c.region}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setOnboardingStep(2)}
                  className="w-full rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white"
                >
                  Lanjut
                </button>
              </div>
            )}

            {onboardingStep === 2 && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Atur batas ayat baru per hari untuk kuis sambung ayat adaptif (default Juz 30):
                </p>
                <label className="flex items-center justify-between text-xs font-medium text-slate-700">
                  <span>Ayat baru per hari</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={prefs.daily_new_limit}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      const safe = Number.isFinite(parsed)
                        ? Math.max(1, Math.min(50, Math.trunc(parsed)))
                        : 5;
                      void updatePrefs({ ...prefs, daily_new_limit: safe });
                    }}
                    className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(1)}
                    className="flex-1 rounded-xl border border-slate-300 py-3 text-xs font-semibold text-slate-700"
                  >
                    Kembali
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(3)}
                    className="flex-1 rounded-xl bg-emerald-700 py-3 text-xs font-semibold text-white"
                  >
                    Lanjut
                  </button>
                </div>
              </div>
            )}

            {onboardingStep === 3 && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Aktifkan notifikasi untuk pengingat waktu adzan dan kuis mikro (Android 13+ dan
                  izin Alarm Tepat Waktu pada Android 14+ bila diperlukan).
                </p>
                <button
                  type="button"
                  onClick={() => void handleRequestNotifications()}
                  className="w-full rounded-xl bg-emerald-100 py-2.5 text-xs font-semibold text-emerald-900"
                >
                  Aktifkan Notifikasi
                </button>
                {notifFeedback && (
                  <p className="text-[11px] leading-relaxed text-slate-600">{notifFeedback}</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(2)}
                    className="rounded-xl border border-slate-300 px-4 py-3 text-xs font-semibold text-slate-700"
                  >
                    Kembali
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(4)}
                    className="flex-1 rounded-xl bg-emerald-700 py-3 text-xs font-semibold text-white"
                  >
                    Lanjut
                  </button>
                </div>
              </div>
            )}

            {onboardingStep === 4 && (
              <div className="space-y-3">
                <ul className="space-y-2 text-xs leading-relaxed text-slate-700">
                  <li>
                    <strong>Offline-First:</strong> Jadwal Sholat, Mushaf, &amp; Kitab tersimpan
                    lokal tanpa login dan tanpa server.
                  </li>
                  <li>
                    <strong>Mode Hifz &amp; SRS:</strong> Blur ayat untuk setoran, plus murojaah
                    harian terstruktur dengan Pause Mode.
                  </li>
                  <li>
                    <strong>Cari Ibarat &amp; Tanya AI:</strong> Cari teks Arab/Indonesia di kitab,
                    atau tempel API Key gratis (Gemini/Groq) di Setelan untuk ringkasan RAG lokal.
                  </li>
                </ul>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(3)}
                    className="rounded-xl border border-slate-300 px-4 py-3 text-xs font-semibold text-slate-700"
                  >
                    Kembali
                  </button>
                  <button
                    type="button"
                    onClick={() => void updatePrefs({ ...prefs, onboarding_completed: true })}
                    className="flex-1 rounded-xl bg-emerald-700 py-3 text-xs font-semibold text-white"
                  >
                    Mulai Gunakan
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubView.type === 'book' && (
        <BookReader
          bookId={activeSubView.bookId}
          initialPage={activeSubView.page}
          theme={prefs.theme}
          fontScale={prefs.arabic_font_scale}
          onThemeChange={(theme) => void updatePrefs({ ...prefs, theme })}
          onFontScaleChange={(arabic_font_scale) =>
            void updatePrefs({ ...prefs, arabic_font_scale })
          }
          onBack={popSubView}
        />
      )}

      {activeSubView.type === 'search' && (
        <SearchIbarat
          initialQuery={activeSubView.query}
          onBack={popSubView}
          onOpenResult={openSearchResult}
          onOpenAskAI={(question) => pushSubView({ type: 'ask-ai', question })}
        />
      )}

      {activeSubView.type === 'ask-ai' && (
        <AskBookAI
          prefs={prefs}
          initialQuestion={activeSubView.question}
          onBack={popSubView}
          onOpenSettings={() => switchTab('settings')}
          onOpenReference={openSearchResult}
        />
      )}

      {activeSubView.type === 'admin' && ENABLE_ADMIN && LazyAdminImporter && (
        <Suspense
          fallback={<div className="p-8 text-center text-sm text-slate-500">Memuat importer...</div>}
        >
          <LazyAdminImporter onBack={popSubView} />
        </Suspense>
      )}

      {activeSubView.type === 'none' && (
        <>
          {tab === 'home' && (
            <Dashboard
              prefs={prefs}
              todayTimes={todayTimes}
              dueCount={dueCount}
              onStartQuiz={() => switchTab('quiz')}
              onTogglePause={() => void togglePauseMode()}
              onOpenSettings={() => switchTab('settings')}
              onSearchIbarat={(query) => pushSubView({ type: 'search', query })}
              onOpenBook={(bookId) => pushSubView({ type: 'book', bookId, page: 1 })}
            />
          )}
          {tab === 'mushaf' && (
            <QuranReader
              initialSurah={quranJump.surah}
              initialPage={quranJump.page}
              theme={prefs.theme}
              fontScale={prefs.arabic_font_scale}
              onThemeChange={(theme) => void updatePrefs({ ...prefs, theme })}
              onFontScaleChange={(arabic_font_scale) =>
                void updatePrefs({ ...prefs, arabic_font_scale })
              }
            />
          )}
          {tab === 'library' && (
            <Library
              onOpenBook={(bookId, page = 1) => pushSubView({ type: 'book', bookId, page })}
              onOpenSearch={(query = '') => pushSubView({ type: 'search', query })}
              onOpenAskAI={() => pushSubView({ type: 'ask-ai', question: '' })}
            />
          )}
          {tab === 'quiz' && <QuizArena prefs={prefs} />}
          {tab === 'settings' && (
            <Settings
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              onOpenAdmin={() => pushSubView({ type: 'admin' })}
              onTogglePause={togglePauseMode}
            />
          )}
        </>
      )}

      {/* Navigasi Bawah 5 Tab */}
      <nav className="fixed inset-x-0 bottom-0 mx-auto grid max-w-md grid-cols-5 border-t border-slate-200 bg-white py-2 text-[11px] font-medium">
        {[
          { id: 'home' as const, label: 'Beranda', icon: Home },
          { id: 'mushaf' as const, label: 'Mushaf', icon: BookOpen },
          { id: 'library' as const, label: 'Kitab', icon: LibraryIcon },
          { id: 'quiz' as const, label: 'Kuis', icon: BrainCircuit },
          { id: 'settings' as const, label: 'Setelan', icon: SettingsIcon },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeSubView.type === 'none' && tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchTab(item.id)}
              className={`flex flex-col items-center gap-1 ${active ? 'text-emerald-700' : 'text-slate-500'
                }`}
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;