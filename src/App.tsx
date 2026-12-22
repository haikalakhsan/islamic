import { useEffect, useState } from 'react';
import { BookOpen, BrainCircuit, Home, Settings as SettingsIcon } from 'lucide-react';
import { db, DEFAULT_PREFERENCES, ensureDatabaseSeeded } from './db';
import type { UserPreferences } from './types/srs';
import { usePrayerTimes } from './hooks/usePrayerTimes';
import { applyPauseShift } from './services/srsEngine';
import { getLocalDateString } from './utils/date';
import { Dashboard } from './pages/Dashboard';
import { QuranReader } from './pages/QuranReader';
import { QuizArena } from './pages/QuizArena';
import { Settings } from './pages/Settings';

type Tab = 'home' | 'mushaf' | 'quiz' | 'settings';

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const init = async () => {
      await ensureDatabaseSeeded();
      const row = await db.preferences.get('user_preferences');
      if (row) setPrefs(row.value as UserPreferences);
      setReady(true);
    };
    void init();
  }, []);

  const { todayTimes, refresh } = usePrayerTimes(prefs);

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

  if (!ready) {
    return <div className="p-8 text-center text-sm text-slate-500">Memuat basis data offline...</div>;
  }

  return (
    <div className="mx-auto min-h-screen max-w-md bg-slate-50">
      {tab === 'home' && (
        <Dashboard
          prefs={prefs}
          todayTimes={todayTimes}
          dueCount={prefs.daily_target_questions}
          onStartQuiz={() => setTab('quiz')}
          onTogglePause={() => void togglePauseMode()}
          onOpenSettings={() => setTab('settings')}
        />
      )}
      {tab === 'mushaf' && <QuranReader />}
      {tab === 'quiz' && <QuizArena prefs={prefs} />}
      {tab === 'settings' && <Settings prefs={prefs} onUpdatePrefs={updatePrefs} />}

      <nav className="fixed inset-x-0 bottom-0 mx-auto grid max-w-md grid-cols-4 border-t border-slate-200 bg-white py-2 text-[11px] font-medium">
        {[
          { id: 'home' as const, label: 'Beranda', icon: Home },
          { id: 'mushaf' as const, label: 'Mushaf', icon: BookOpen },
          { id: 'quiz' as const, label: 'Kuis', icon: BrainCircuit },
          { id: 'settings' as const, label: 'Setelan', icon: SettingsIcon },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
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
