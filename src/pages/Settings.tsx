import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Database, Download, KeyRound, Palette, Upload } from 'lucide-react';
import { db } from '../db';
import type { AiProvider, ReaderTheme } from '../types/library';
import type { UserPreferences } from '../types/srs';
import { exportBackupJson, importBackupJson } from '../services/backup';
import { isNativePlatform } from '../services/alarm';

interface SettingsProps {
  prefs: UserPreferences;
  onUpdatePrefs: (next: UserPreferences, rebuildPrayer?: boolean) => Promise<void>;
  onOpenAdmin: () => void;
}

export function Settings({ prefs, onUpdatePrefs, onOpenAdmin }: SettingsProps) {
  const cities = useLiveQuery(() => db.cities.orderBy('name').toArray(), []) ?? [];

  const handleCityChange = async (cityId: string) => {
    const found = cities.find((c) => c.id === cityId);
    if (!found) return;
    await onUpdatePrefs(
      {
        ...prefs,
        city_id: found.id,
        city_name: found.name,
        lat: found.lat,
        lng: found.lng,
        timezone: found.timezone,
      },
      true
    );
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const importedPrefs = await importBackupJson(file);
      await onUpdatePrefs(importedPrefs, true);
      alert('Cadangan berhasil diimpor.');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal mengimpor berkas.');
    }
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <h1 className="text-lg font-bold text-slate-900">Pengaturan</h1>

      {!isNativePlatform() && (
        <div className="flex gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <p>
            Pada mode Web/PWA, alarm adzan di latar belakang memiliki keterbatasan saat browser
            ditutup sepenuhnya. Gunakan versi APK Android untuk alarm tepat waktu.
          </p>
        </div>
      )}

      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
        <label className="text-sm font-semibold text-slate-800">Kota Offline</label>
        <select
          value={prefs.city_id}
          onChange={(e) => void handleCityChange(e.target.value)}
          className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
        >
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}, {c.region} ({c.timezone})
            </option>
          ))}
        </select>
        <p className="text-[11px] text-slate-500">
          Metode: Kemenag RI · Subuh 20° · Isya 18° · Asar Shafi · GPS hanya diproses lokal.
        </p>
      </div>

      {/* Tema Baca & Zoom Font Default */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <Palette className="h-4 w-4 text-emerald-600" />
          Tema Baca Default
        </h2>
        <div className="grid grid-cols-3 gap-2">
          {(['light', 'sepia', 'dark'] as ReaderTheme[]).map((t) => (
            <button
              key={t}
              onClick={() => void onUpdatePrefs({ ...prefs, theme: t })}
              className={`rounded-xl border py-2 text-xs font-semibold capitalize ${
                prefs.theme === t
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-slate-300 bg-slate-50 text-slate-700'
              }`}
            >
              {t === 'light' ? 'Terang' : t === 'sepia' ? 'Sepia' : 'Gelap'}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>Ukuran Font Arab</span>
          <span className="font-semibold">{Math.round(prefs.arabic_font_scale * 100)}%</span>
        </div>
        <input
          type="range"
          min={0.8}
          max={1.6}
          step={0.1}
          value={prefs.arabic_font_scale}
          onChange={(e) =>
            void onUpdatePrefs({ ...prefs, arabic_font_scale: Number(e.target.value) })
          }
          className="w-full accent-emerald-700"
        />
      </div>

      {/* AI API Key BYOK Free Tier */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <KeyRound className="h-4 w-4 text-emerald-600" />
          AI API Key (Tanya Kitab — BYOK Free Tier)
        </h2>
        <select
          value={prefs.ai_provider ?? ''}
          onChange={(e) => {
            const val = e.target.value;
            const nextProvider: AiProvider = val === 'gemini' || val === 'groq' ? val : null;
            void onUpdatePrefs({ ...prefs, ai_provider: nextProvider });
          }}
          className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
        >
          <option value="">Nonaktif</option>
          <option value="gemini">Google Gemini (gemini-3.5-flash-lite)</option>
          <option value="groq">Groq (openai/gpt-oss-120b)</option>
        </select>
        <input
          type="password"
          value={prefs.ai_api_key ?? ''}
          onChange={(e) =>
            void onUpdatePrefs({ ...prefs, ai_api_key: e.target.value || null })
          }
          placeholder="Tempel API Key lokal Anda..."
          className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
        />
        <p className="text-[11px] text-slate-500">
          Disimpan hanya di IndexedDB perangkat dan otomatis dikosongkan (null) saat ekspor cadangan JSON.
        </p>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-800">Cadangan Data Lokal (JSON)</h2>
        <p className="text-[11px] text-slate-500">
          Mencakup preferensi, progres hafalan, log kuis, bookmark, dan highlight.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => void exportBackupJson(prefs)}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-2.5 text-xs font-semibold text-white"
          >
            <Download className="h-4 w-4" />
            Ekspor JSON
          </button>
          <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-semibold text-slate-800">
            <Upload className="h-4 w-4" />
            Impor JSON
            <input type="file" accept=".json" className="hidden" onChange={(e) => void handleImport(e)} />
          </label>
        </div>
      </div>

      <button
        onClick={onOpenAdmin}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-slate-900 py-3 text-xs font-semibold text-white"
      >
        <Database className="h-4 w-4" />
        Buka /admin (Importer Kitab Lokal)
      </button>
    </div>
  );
}