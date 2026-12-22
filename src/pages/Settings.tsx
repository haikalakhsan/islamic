import { useLiveQuery } from 'dexie-react-hooks';
import { Download, Upload, AlertTriangle } from 'lucide-react';
import { db } from '../db';
import type { UserPreferences } from '../types/srs';
import { exportBackupJson, importBackupJson } from '../services/backup';
import { isNativePlatform } from '../services/alarm';

interface SettingsProps {
  prefs: UserPreferences;
  onUpdatePrefs: (next: UserPreferences, rebuildPrayer?: boolean) => Promise<void>;
}

export function Settings({ prefs, onUpdatePrefs }: SettingsProps) {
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

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-800">Cadangan Data Lokal (JSON)</h2>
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
    </div>
  );
}
