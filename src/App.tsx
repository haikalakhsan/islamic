import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, BrainCircuit, Home, Library as LibraryIcon, Settings as SettingsIcon } from 'lucide-react';
import { db, DEFAULT_PREFERENCES, ensureDatabaseSeeded } from './db';
import type { SearchResultItem } from './types/library';
import type { UserPreferences } from './types/srs';
import { usePrayerTimes } from './hooks/usePrayerTimes';
import { applyPauseShift } from './services/srsEngine';
import { getLocalDateString } from './utils/date';
import { Dashboard } from './pages/Dashboard';
import { QuranReader } from './pages/QuranReader';
import { QuizArena } from './pages/QuizArena';
import { Settings } from './pages/Settings';
import { Library } from './pages/Library';
import { BookReader } from './pages/BookReader';
import { SearchIbarat } from './pages/SearchIbarat';
import { AskBookAI } from './pages/AskBookAI';
import { AdminImporter } from './pages/AdminImporter';

type Tab = 'home' | 'mushaf' | 'library' | 'quiz' | 'settings';
type SubView =
  | { type: 'none' }
  | { type: 'book'; bookId: string; page: number }
  | { type: 'search'; query: string }
  | { type: 'ask-ai'; question: string }
  | { type: 'admin' };

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [subView, setSubView] = useState<SubView>({ type: 'none' });
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [quranJump, setQuranJump] = useState<{ surah?: number; page?: number | null }>({});

  useEffect(() => {
    const init = async () => {
      await ensureDatabaseSeeded();
      const row = await db.preferences.get('user_preferences');
      if (row) {
        setPrefs({ ...DEFAULT_PREFERENCES, ...(row.value as Partial<UserPreferences>) });
      }
      setReady(true);
    };
    void init();
  }, []);

  const { todayTimes, refresh } = usePrayerTimes(prefs);

  const dueCount =
    useLiveQuery(async () => {
      const today = getLocalDateString(new Date(), prefs.timezone);
      const list = await db.hifz_progress.toArray();
      const due = list.filter(
        (p) => p.next_review_date !== null && today >= p.next_review_date
      ).length;
      return due > 0 ? due : prefs.daily_target_questions;
    }, [prefs.timezone, prefs.daily_target_questions]) ?? prefs.daily_target_questions;

  const updatePrefs = async (next: UserPreferences, rebuildPrayer = false) => {
    await db.preferences.put({ key: 'user_preferences', value: next });
    setPrefs(next);
    if (rebuildPrayer) {
      await refresh(true);
    }
  };

  const togglePauseMode = async () => {
    const today = getLocalDateString(new Date(), prefs.timezone);
    if (!prefs.is_pause_mode) {
      await updatePrefs({
        ...prefs,
        is_pause_mode: true,
        active_pause_session_id: crypto.randomUUID(),
        pause_started_date: today,
      });
    } else {
      if (prefs.active_pause_session_id && prefs.pause_started_date) {
        const allProgress = await db.hifz_progress.toArray();
        const shifted = applyPauseShift(
          allProgress,
          prefs.active_pause_session_id,
          prefs.pause_started_date,
          today
        );
        await db.hifz_progress.bulkPut(shifted);
      }
      await updatePrefs({
        ...prefs,
        is_pause_mode: false,
        active_pause_session_id: null,
        pause_started_date: null,
      });
    }
  };

  const openSearchResult = (item: SearchResultItem) => {
    if (item.target_type === 'quran') {
      setSubView({ type: 'none' });
      setQuranJump({ surah: item.surah_number, page: item.page_number });
      setTab('mushaf');
    } else if (item.book_id) {
      setSubView({ type: 'book', bookId: item.book_id, page: item.page_number });
    }
  };

  const switchTab = (nextTab: Tab) => {
    setSubView({ type: 'none' });
    setTab(nextTab);
  };

  if (!ready) {
    return <div className="p-8 text-center text-sm text-slate-500">Memuat basis data offline...</div>;
  }

  return (
    <div className="mx-auto min-h-screen max-w-md bg-slate-50">
      {/* Onboarding Singkat Pertama Buka */}
      {!prefs.onboarding_completed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-w-sm space-y-3 rounded-3xl bg-white p-5 shadow-2xl">
            <h2 className="text-lg font-bold text-emerald-900">Selamat Datang di Hifz &amp; Kitab</h2>
            <ul className="space-y-2 text-xs leading-relaxed text-slate-700">
              <li>• <strong>Offline-First:</strong> Jadwal Sholat Kemenag RI, Mushaf, &amp; Kitab tersimpan lokal tanpa server.</li>
              <li>• <strong>Mode Hifz &amp; Kuis SRS:</strong> Blur ayat untuk setoran dan murojaah adaptif harian.</li>
              <li>• <strong>Cari Ibarat &amp; Tanya AI:</strong> Cari teks Arab/Indonesia di kitab, atau tempel API Key gratis (Gemini/Groq) di Setelan untuk ringkasan RAG lokal.</li>
            </ul>
            <button
              onClick={() => void updatePrefs({ ...prefs, onboarding_completed: true })}
              className="w-full rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white"
            >
              Mulai Gunakan Aplikasi
            </button>
          </div>
        </div>
      )}

      {subView.type === 'book' && (
        <BookReader
          bookId={subView.bookId}
          initialPage={subView.page}
          theme={prefs.theme}
          fontScale={prefs.arabic_font_scale}
          onThemeChange={(theme) => void updatePrefs({ ...prefs, theme })}
          onFontScaleChange={(arabic_font_scale) => void updatePrefs({ ...prefs, arabic_font_scale })}
          onBack={() => setSubView({ type: 'none' })}
        />
      )}

      {subView.type === 'search' && (
        <SearchIbarat
          initialQuery={subView.query}
          onBack={() => setSubView({ type: 'none' })}
          onOpenResult={openSearchResult}
          onOpenAskAI={(question) => setSubView({ type: 'ask-ai', question })}
        />
      )}

      {subView.type === 'ask-ai' && (
        <AskBookAI
          prefs={prefs}
          initialQuestion={subView.question}
          onBack={() => setSubView({ type: 'none' })}
          onOpenSettings={() => switchTab('settings')}
          onOpenReference={openSearchResult}
        />
      )}

      {subView.type === 'admin' && <AdminImporter onBack={() => setSubView({ type: 'none' })} />}

      {subView.type === 'none' && (
        <>
          {tab === 'home' && (
            <Dashboard
              prefs={prefs}
              todayTimes={todayTimes}
              dueCount={dueCount}
              onStartQuiz={() => switchTab('quiz')}
              onTogglePause={() => void togglePauseMode()}
              onOpenSettings={() => switchTab('settings')}
              onSearchIbarat={(query) => setSubView({ type: 'search', query })}
              onOpenBook={(bookId) => setSubView({ type: 'book', bookId, page: 1 })}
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
              onOpenBook={(bookId, page = 1) => setSubView({ type: 'book', bookId, page })}
              onOpenSearch={(query = '') => setSubView({ type: 'search', query })}
              onOpenAskAI={() => setSubView({ type: 'ask-ai', question: '' })}
            />
          )}
          {tab === 'quiz' && <QuizArena prefs={prefs} />}
          {tab === 'settings' && (
            <Settings
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              onOpenAdmin={() => setSubView({ type: 'admin' })}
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
          const active = subView.type === 'none' && tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => switchTab(item.id)}
              className={`flex flex-col items-center gap-1 ${
                active ? 'text-emerald-700' : 'text-slate-500'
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