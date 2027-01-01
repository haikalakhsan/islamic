import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  MapPin,
  Palette,
  PauseCircle,
  PlayCircle,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  clearAudioCacheForSurah,
  clearSearchHistory,
  db,
  deleteDownloadedBook,
  getStorageUsageSummary,
  requestPersistentStorage,
  type StorageUsageSummary,
} from '../db';
import type { AiProvider, PrayerName, ReaderTheme, UserPreferences } from '../types/preferences';
import { exportBackupJson, importBackupJson } from '../services/backup';
import { isNativePlatform, requestNotificationPermission } from '../services/alarm';
import { removeBookFromFts } from '../services/ftsEngine';

type PrayerAdjustments = Record<PrayerName, number>;
type AdhanSound = UserPreferences['adhan_sound'];
type ObligatoryPrayer = Exclude<PrayerName, 'sunrise'>;

interface SettingsProps {
  prefs: UserPreferences;
  onUpdatePrefs: (next: UserPreferences, rebuildPrayer?: boolean) => Promise<void>;
  onOpenAdmin: () => void;
  onTogglePause?: () => Promise<void> | void;
  onOpenAnnotations?: () => void;
}

const IS_ADMIN_ENABLED = import.meta.env.VITE_ENABLE_ADMIN === 'true';

const PRAYER_OPTIONS: Array<{ key: ObligatoryPrayer; label: string }> = [
  { key: 'fajr', label: 'Subuh' },
  { key: 'dhuhr', label: 'Zuhur' },
  { key: 'asr', label: 'Asar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isya' },
];

const ADJUSTMENT_FIELDS: Array<{ key: keyof PrayerAdjustments; label: string }> = [
  { key: 'fajr', label: 'Subuh' },
  { key: 'sunrise', label: 'Terbit' },
  { key: 'dhuhr', label: 'Zuhur' },
  { key: 'asr', label: 'Asar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isya' },
];

const ALL_JUZ = Array.from({ length: 30 }, (_, i) => i + 1);

const OEM_BATTERY_GUIDES: Array<{ brand: string; steps: string }> = [
  {
    brand: 'Xiaomi (HyperOS / MIUI)',
    steps:
      'Setelan → Aplikasi → Kelola aplikasi → pilih aplikasi → aktifkan Autostart → Penghemat baterai pilih "Tidak ada pembatasan".',
  },
  {
    brand: 'Oppo (ColorOS)',
    steps:
      'Setelan → Aplikasi → Manajemen aplikasi → pilih aplikasi → Penggunaan baterai → aktifkan "Izinkan aktivitas latar belakang" & "Izinkan peluncuran otomatis".',
  },
  {
    brand: 'Vivo (Funtouch OS)',
    steps:
      'Setelan → Baterai → Konsumsi daya latar belakang tinggi → izinkan aplikasi ini dan aktifkan Autostart di iManager.',
  },
  {
    brand: 'Samsung (One UI)',
    steps:
      'Pengaturan → Aplikasi → pilih aplikasi → Baterai → pilih "Tidak dibatasi" agar tidak masuk Daftar Aplikasi Tidur Dalam.',
  },
  {
    brand: 'Realme (Realme UI)',
    steps:
      'Pengaturan → Aplikasi → Daftar aplikasi → pilih aplikasi → Penggunaan baterai → aktifkan "Izinkan aktivitas latar belakang" dan kunci di Recent Apps.',
  },
];

const MODEL_SUGGESTIONS: Record<AiProvider, string[]> = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-helium'],
  groq: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'],
};

function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

export function Settings({
  prefs,
  onUpdatePrefs,
  onOpenAdmin,
  onTogglePause,
  onOpenAnnotations,
}: SettingsProps) {
  const cities = useLiveQuery(() => db.cities.orderBy('name').toArray(), []) ?? [];
  const surahs = useLiveQuery(() => db.surahs.orderBy('surah_number').toArray(), []) ?? [];
  const downloadedBooks =
    useLiveQuery(() => db.books.where('is_downloaded').equals(1).toArray(), []) ?? [];

  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState(prefs.ai_api_key ?? '');
  const [aiModelDraft, setAiModelDraft] = useState(prefs.ai_model ?? '');
  const [showApiKey, setShowApiKey] = useState(false);
  const [fontScaleDraft, setFontScaleDraft] = useState(prefs.arabic_font_scale);
  const [adjustmentsDraft, setAdjustmentsDraft] = useState<PrayerAdjustments>(
    prefs.prayer_adjustments
  );
  const [offsetDraft, setOffsetDraft] = useState(String(prefs.micro_quiz_offset_minutes));
  const [dailyNewDraft, setDailyNewDraft] = useState(String(prefs.daily_new_limit));
  const [dailyTargetDraft, setDailyTargetDraft] = useState(String(prefs.daily_target_questions));
  const [includeSearchHistory, setIncludeSearchHistory] = useState(false);
  const [includeCustomBooks, setIncludeCustomBooks] = useState(true);
  const [showBatteryGuide, setShowBatteryGuide] = useState(false);
  const [storageSummary, setStorageSummary] = useState<StorageUsageSummary | null>(null);
  const [audioSurahToClear, setAudioSurahToClear] = useState<number>(78);
  const [isLocating, setIsLocating] = useState(false);
  const [notifStatusLabel, setNotifStatusLabel] = useState<string | null>(null);
  const [exactAlarmLabel, setExactAlarmLabel] = useState<string | null>(null);
  const fontScaleTimerRef = useRef<number | null>(null);

  const refreshStorageSummary = useCallback(async () => {
    try {
      const summary = await getStorageUsageSummary();
      setStorageSummary(summary);
    } catch {
      setStorageSummary(null);
    }
  }, []);

  useEffect(() => {
    void refreshStorageSummary();
  }, [refreshStorageSummary, downloadedBooks.length]);

  useEffect(() => {
    setApiKeyDraft(prefs.ai_api_key ?? '');
  }, [prefs.ai_api_key]);

  useEffect(() => {
    setAiModelDraft(prefs.ai_model ?? '');
  }, [prefs.ai_model]);

  useEffect(() => {
    setFontScaleDraft(prefs.arabic_font_scale);
  }, [prefs.arabic_font_scale]);

  useEffect(() => {
    setAdjustmentsDraft(prefs.prayer_adjustments);
  }, [prefs.prayer_adjustments]);

  useEffect(() => {
    setOffsetDraft(String(prefs.micro_quiz_offset_minutes));
  }, [prefs.micro_quiz_offset_minutes]);

  useEffect(() => {
    setDailyNewDraft(String(prefs.daily_new_limit));
  }, [prefs.daily_new_limit]);

  useEffect(() => {
    setDailyTargetDraft(String(prefs.daily_target_questions));
  }, [prefs.daily_target_questions]);

  useEffect(() => {
    return () => {
      if (fontScaleTimerRef.current !== null) {
        window.clearTimeout(fontScaleTimerRef.current);
      }
    };
  }, []);

  const commitPrefs = async (next: UserPreferences, rebuildPrayer = false) => {
    await onUpdatePrefs(
      {
        ...next,
        updated_at: new Date().toISOString(),
      },
      rebuildPrayer
    );
  };

  const handleCityChange = async (cityId: string) => {
    const found = cities.find((c) => c.id === cityId);
    if (!found) return;
    await commitPrefs(
      {
        ...prefs,
        location_mode: 'city',
        city_id: found.id,
        city_name: found.name,
        lat: found.lat,
        lng: found.lng,
        timezone: found.timezone,
      },
      true
    );
    setStatusBanner({
      type: 'success',
      text: `Lokasi diperbarui ke ${found.name}. Jadwal sholat 30 hari dihitung ulang.`,
    });
  };

  const handleDetectGps = async () => {
    setIsLocating(true);
    setStatusBanner(null);
    try {
      let lat: number;
      let lng: number;

      if (isNativePlatform()) {
        const perm = await Geolocation.requestPermissions();
        if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          throw new Error('Izin lokasi ditolak pada perangkat.');
        }
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 10000,
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } else {
        if (!('geolocation' in navigator)) {
          throw new Error('Browser tidak mendukung deteksi GPS.');
        }
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 10000,
          });
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      }

      const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || prefs.timezone;
      await commitPrefs(
        {
          ...prefs,
          location_mode: 'gps',
          city_id: 'GPS-LOCAL',
          city_name: 'Lokasi GPS Lokal',
          lat,
          lng,
          timezone: detectedTz,
        },
        true
      );
      setStatusBanner({
        type: 'success',
        text: `Koordinat lokal diperbarui (${lat.toFixed(4)}, ${lng.toFixed(4)}). Data tidak dikirim ke server.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca GPS perangkat.',
      });
    } finally {
      setIsLocating(false);
    }
  };

  const handleSaveAdjustments = async () => {
    await commitPrefs({ ...prefs, prayer_adjustments: adjustmentsDraft }, true);
    setStatusBanner({
      type: 'success',
      text: 'Koreksi ihtiyat disimpan dan jadwal sholat 30 hari dihitung ulang.',
    });
  };

  const togglePrayerInList = (
    list: ObligatoryPrayer[],
    target: ObligatoryPrayer
  ): ObligatoryPrayer[] => {
    return list.includes(target) ? list.filter((p) => p !== target) : [...list, target];
  };

  const toggleJuzScope = async (juz: number) => {
    const baseIds = prefs.hifz_scope.type === 'juz' ? prefs.hifz_scope.ids : [];
    const exists = baseIds.includes(juz);
    if (exists && baseIds.length <= 1) {
      setStatusBanner({ type: 'error', text: 'Minimal harus ada 1 Juz dalam cakupan hafalan.' });
      return;
    }
    const nextIds = exists
      ? baseIds.filter((j) => j !== juz)
      : [...baseIds, juz].sort((a, b) => a - b);
    await commitPrefs({ ...prefs, hifz_scope: { type: 'juz', ids: nextIds } });
  };

  const handleFontScaleChange = (nextScale: number) => {
    setFontScaleDraft(nextScale);
    if (fontScaleTimerRef.current !== null) {
      window.clearTimeout(fontScaleTimerRef.current);
    }
    fontScaleTimerRef.current = window.setTimeout(() => {
      void commitPrefs({ ...prefs, arabic_font_scale: nextScale });
    }, 300);
  };

  const handleSaveAiConfig = async () => {
    const trimmedKey = apiKeyDraft.trim();
    const trimmedModel = aiModelDraft.trim();
    await commitPrefs({
      ...prefs,
      ai_api_key: trimmedKey || null,
      ai_model: trimmedModel || null,
    });
    setStatusBanner({
      type: 'success',
      text: trimmedKey
        ? 'Konfigurasi AI & API Key disimpan lokal di IndexedDB perangkat.'
        : 'Model disimpan; API Key lokal dikosongkan.',
    });
  };

  const handleClearApiKey = async () => {
    setApiKeyDraft('');
    await commitPrefs({ ...prefs, ai_api_key: null });
    setStatusBanner({ type: 'success', text: 'API Key lokal telah dihapus dari perangkat.' });
  };

  const handleCheckNotificationPermissions = async () => {
    setStatusBanner(null);
    try {
      const granted = await requestNotificationPermission();
      setNotifStatusLabel(granted ? 'Diizinkan' : 'Ditolak / Belum diizinkan');

      if (isNativePlatform() && Capacitor.getPlatform() === 'android') {
        try {
          const exact = await LocalNotifications.checkExactNotificationSetting();
          setExactAlarmLabel(exact.exact_alarm === 'granted' ? 'Diizinkan' : 'Belum diizinkan');
        } catch {
          setExactAlarmLabel('Tidak didukung perangkat');
        }
      } else {
        setExactAlarmLabel('Khusus APK Android');
      }
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memeriksa izin notifikasi.',
      });
    }
  };

  const handleOpenExactAlarmSettings = async () => {
    try {
      const result = await LocalNotifications.changeExactNotificationSetting();
      setExactAlarmLabel(result.exact_alarm === 'granted' ? 'Diizinkan' : 'Belum diizinkan');
    } catch {
      setStatusBanner({
        type: 'error',
        text: 'Pengaturan Exact Alarm hanya tersedia pada APK Android 12+.',
      });
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const importedPrefs = await importBackupJson(file);
      await onUpdatePrefs(importedPrefs, true);
      await refreshStorageSummary();
      setStatusBanner({ type: 'success', text: 'Cadangan JSON berhasil diimpor.' });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor berkas cadangan.',
      });
    }
  };

  const handleExport = async () => {
    try {
      await exportBackupJson(prefs, {
        include_search_history: includeSearchHistory,
        include_custom_books: includeCustomBooks,
      });
      setStatusBanner({
        type: 'success',
        text: 'Cadangan JSON diunduh. API Key AI dikosongkan otomatis demi keamanan.',
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengekspor cadangan JSON.',
      });
    }
  };

  const handleRequestPersist = async () => {
    const granted = await requestPersistentStorage();
    await refreshStorageSummary();
    setStatusBanner({
      type: granted ? 'success' : 'error',
      text: granted
        ? 'Penyimpanan persisten diaktifkan oleh browser/perangkat.'
        : 'Browser belum mengaktifkan penyimpanan persisten (tetap bisa dipakai normal).',
    });
  };

  const handleDeleteBook = async (bookId: string, title: string, isCustom: 0 | 1) => {
    if (isCustom === 1) {
      setStatusBanner({
        type: 'error',
        text: 'Kitab pribadi tidak dihapus dari sini agar data impor tetap aman.',
      });
      return;
    }
    if (!window.confirm(`Hapus unduhan offline kitab "${title}"?`)) return;
    await deleteDownloadedBook(bookId);
    removeBookFromFts(bookId);
    await refreshStorageSummary();
    setStatusBanner({ type: 'success', text: `Unduhan "${title}" dihapus.` });
  };

  const handleClearAudioForSurah = async () => {
    const removed = await clearAudioCacheForSurah(audioSurahToClear);
    await refreshStorageSummary();
    setStatusBanner({
      type: 'success',
      text:
        removed > 0
          ? `${removed} berkas audio surat ${audioSurahToClear} dihapus dari cache.`
          : `Tidak ada cache audio tersimpan untuk surat ${audioSurahToClear}.`,
    });
  };

  const handleClearSearchHistory = async () => {
    if (!window.confirm('Hapus seluruh riwayat pencarian lokal?')) return;
    await clearSearchHistory();
    await refreshStorageSummary();
    setStatusBanner({ type: 'success', text: 'Riwayat pencarian lokal dibersihkan.' });
  };

  const handleResetHifzProgress = async () => {
    const first = window.confirm(
      'Reset seluruh progres hafalan & log kuis? Pastikan Anda sudah mengekspor cadangan JSON.'
    );
    if (!first) return;
    const second = window.confirm(
      'Konfirmasi terakhir: tindakan ini menghapus permanen hifz_progress dan quiz_logs lokal. Lanjutkan?'
    );
    if (!second) return;

    await db.transaction('rw', db.hifz_progress, db.quiz_logs, async () => {
      await db.hifz_progress.clear();
      await db.quiz_logs.clear();
    });
    await refreshStorageSummary();
    setStatusBanner({ type: 'success', text: 'Seluruh progres hafalan & log kuis telah direset.' });
  };

  const activeCoords =
    prefs.lat !== null && prefs.lng !== null
      ? `${prefs.lat.toFixed(4)}, ${prefs.lng.toFixed(4)}`
      : 'Belum diatur';

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-slate-900">Pengaturan</h1>
        {onOpenAnnotations && (
          <button
            type="button"
            onClick={onOpenAnnotations}
            className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <Bookmark className="h-3.5 w-3.5" />
            Bookmark &amp; Highlight
          </button>
        )}
      </div>

      {statusBanner && (
        <div
          role={statusBanner.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-2 rounded-2xl border p-3 text-xs ${statusBanner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
            }`}
        >
          <div className="flex gap-2">
            {statusBanner.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            )}
            <span>{statusBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            aria-label="Tutup pemberitahuan"
            className="shrink-0 opacity-70"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!isNativePlatform() && (
        <div className="flex gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <p>
            Pada mode Web/PWA, alarm adzan di latar belakang memiliki keterbatasan saat browser
            ditutup sepenuhnya. Gunakan versi APK Android untuk alarm tepat waktu.
          </p>
        </div>
      )}

      {/* Lokasi & Hisab */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <label className="text-sm font-semibold text-slate-800">Lokasi &amp; Metode Hisab</label>
          <button
            type="button"
            disabled={isLocating}
            onClick={() => void handleDetectGps()}
            className="flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 disabled:opacity-50"
          >
            {isLocating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <MapPin className="h-3.5 w-3.5" />
            )}
            GPS Lokal
          </button>
        </div>
        <select
          value={prefs.city_id ?? ''}
          onChange={(e) => void handleCityChange(e.target.value)}
          className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
        >
          {prefs.location_mode === 'gps' && (
            <option value={prefs.city_id ?? 'GPS-LOCAL'}>
              Lokasi GPS Lokal ({activeCoords})
            </option>
          )}
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}, {c.region} ({c.timezone})
            </option>
          ))}
        </select>
        <p className="text-[11px] text-slate-500">
          Kemenag RI · Subuh 20° · Isya 18° · Asar Shafi · Elevasi: 0 m (default) · Koordinat aktif:{' '}
          {activeCoords} ({prefs.timezone}). GPS hanya diproses lokal.
        </p>

        <div className="pt-1">
          <p className="mb-1.5 text-xs font-semibold text-slate-700">Koreksi Ihtiyat (menit)</p>
          <div className="grid grid-cols-3 gap-2">
            {ADJUSTMENT_FIELDS.map((field) => (
              <label key={field.key} className="space-y-1 text-[11px] text-slate-600">
                <span>{field.label}</span>
                <input
                  type="number"
                  min={-30}
                  max={30}
                  value={adjustmentsDraft[field.key]}
                  onChange={(e) => {
                    const nextVal = clampInt(e.target.value, -30, 30, 0);
                    setAdjustmentsDraft((prev) => ({ ...prev, [field.key]: nextVal }));
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handleSaveAdjustments()}
            className="mt-2 w-full rounded-xl bg-slate-800 py-2 text-xs font-semibold text-white"
          >
            Simpan Koreksi Ihtiyat
          </button>
        </div>
      </div>

      {/* Adzan, Kuis Mikro & Izin Android */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <Bell className="h-4 w-4 text-emerald-600" />
          Notifikasi Adzan &amp; Kuis Mikro
        </h2>

        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">Aktifkan Adzan per Waktu</p>
          <div className="flex flex-wrap gap-1.5">
            {PRAYER_OPTIONS.map((p) => {
              const active = prefs.adhan_enabled_prayers.includes(p.key);
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() =>
                    void commitPrefs(
                      {
                        ...prefs,
                        adhan_enabled_prayers: togglePrayerInList(
                          prefs.adhan_enabled_prayers,
                          p.key
                        ),
                      },
                      true
                    )
                  }
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${active
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">Suara Notifikasi Adzan</label>
          <select
            value={prefs.adhan_sound}
            onChange={(e) =>
              void commitPrefs({ ...prefs, adhan_sound: e.target.value as AdhanSound }, true)
            }
            className="w-full rounded-xl border border-slate-300 p-2 text-xs"
          >
            <option value="default">Default</option>
            <option value="adhan_short">Adzan Singkat</option>
            <option value="silent_vibrate">Getar / Senyap</option>
          </select>
          <p className="text-[10px] text-slate-500">
            Pada Android 8+, suara adzan mengikuti channel notifikasi; ubah di Pengaturan Aplikasi
            bila suara channel sebelumnya sudah terkunci OS.
          </p>
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-3">
          <label className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>Pengingat Kuis Mikro</span>
            <input
              type="checkbox"
              checked={prefs.micro_quiz_enabled}
              onChange={(e) =>
                void commitPrefs({ ...prefs, micro_quiz_enabled: e.target.checked }, true)
              }
              className="h-4 w-4 accent-emerald-700"
            />
          </label>

          {prefs.micro_quiz_enabled && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void commitPrefs({ ...prefs, micro_quiz_timing: 'before' }, true)}
                  className={`rounded-lg border py-1.5 text-xs font-semibold ${prefs.micro_quiz_timing === 'before'
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600'
                    }`}
                >
                  Sebelum Adzan
                </button>
                <button
                  type="button"
                  onClick={() => void commitPrefs({ ...prefs, micro_quiz_timing: 'after' }, true)}
                  className={`rounded-lg border py-1.5 text-xs font-semibold ${prefs.micro_quiz_timing === 'after'
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600'
                    }`}
                >
                  Sesudah Adzan
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PRAYER_OPTIONS.map((p) => {
                  const active = prefs.micro_quiz_prayers.includes(p.key);
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() =>
                        void commitPrefs(
                          {
                            ...prefs,
                            micro_quiz_prayers: togglePrayerInList(
                              prefs.micro_quiz_prayers,
                              p.key
                            ),
                          },
                          true
                        )
                      }
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${active
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-500'
                        }`}
                    >
                      {prefs.micro_quiz_timing === 'before' ? 'Qabla' : "Ba'da"} {p.label}
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Jeda {prefs.micro_quiz_timing === 'before' ? 'sebelum' : 'sesudah'} adzan (min.
                  10 menit)
                </span>
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={offsetDraft}
                  onChange={(e) => setOffsetDraft(e.target.value)}
                  onBlur={() => {
                    const safe = clampInt(offsetDraft, 10, 120, 10);
                    setOffsetDraft(String(safe));
                    void commitPrefs({ ...prefs, micro_quiz_offset_minutes: safe }, true);
                  }}
                  className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs text-slate-900"
                />
              </label>
            </>
          )}
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleCheckNotificationPermissions()}
              className="rounded-xl border border-slate-300 bg-slate-50 py-2 text-[11px] font-semibold text-slate-700"
            >
              Cek / Minta Izin
            </button>
            <button
              type="button"
              disabled={!isNativePlatform() || Capacitor.getPlatform() !== 'android'}
              onClick={() => void handleOpenExactAlarmSettings()}
              className="rounded-xl border border-slate-300 bg-slate-50 py-2 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
            >
              Exact Alarm Android
            </button>
          </div>
          {(notifStatusLabel || exactAlarmLabel) && (
            <p className="text-[11px] text-slate-500">
              POST_NOTIFICATIONS: {notifStatusLabel ?? '-'} · SCHEDULE_EXACT_ALARM:{' '}
              {exactAlarmLabel ?? '-'}
            </p>
          )}

          <button
            type="button"
            onClick={() => setShowBatteryGuide((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700"
          >
            <span>Panduan Autostart &amp; Optimasi Baterai OEM</span>
            {showBatteryGuide ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          {showBatteryGuide && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
              {OEM_BATTERY_GUIDES.map((g) => (
                <p key={g.brand}>
                  <span className="font-semibold text-slate-900">{g.brand}:</span> {g.steps}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Target Hafalan & Pause Mode */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <BookOpen className="h-4 w-4 text-emerald-600" />
          Target Hafalan &amp; Pause Mode
        </h2>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-xs text-slate-600">
            <span>Batas Ayat Baru / Hari</span>
            <input
              type="number"
              min={1}
              max={50}
              value={dailyNewDraft}
              onChange={(e) => setDailyNewDraft(e.target.value)}
              onBlur={() => {
                const safe = clampInt(dailyNewDraft, 1, 50, 5);
                setDailyNewDraft(String(safe));
                void commitPrefs({ ...prefs, daily_new_limit: safe });
              }}
              className="w-full rounded-xl border border-slate-300 p-2 text-sm text-slate-900"
            />
          </label>
          <label className="space-y-1 text-xs text-slate-600">
            <span>Target Soal / Sesi</span>
            <input
              type="number"
              min={1}
              max={50}
              value={dailyTargetDraft}
              onChange={(e) => setDailyTargetDraft(e.target.value)}
              onBlur={() => {
                const safe = clampInt(dailyTargetDraft, 1, 50, 5);
                setDailyTargetDraft(String(safe));
                void commitPrefs({ ...prefs, daily_target_questions: safe });
              }}
              className="w-full rounded-xl border border-slate-300 p-2 text-sm text-slate-900"
            />
          </label>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">
            Cakupan Juz Hafalan
            {prefs.hifz_scope.type === 'surah' && (
              <span className="ml-1 text-[10px] text-amber-700">
                (Saat ini mode Surat; memilih Juz akan beralih ke mode Juz)
              </span>
            )}
          </p>
          <div className="grid grid-cols-6 gap-1.5">
            {ALL_JUZ.map((juz) => {
              const selected =
                prefs.hifz_scope.type === 'juz' && prefs.hifz_scope.ids.includes(juz);
              return (
                <button
                  key={juz}
                  type="button"
                  onClick={() => void toggleJuzScope(juz)}
                  className={`rounded-lg border py-1 text-[11px] font-semibold ${selected
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                >
                  {juz}
                </button>
              );
            })}
          </div>
        </div>

        {onTogglePause && (
          <button
            type="button"
            onClick={() => void onTogglePause()}
            className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-xs ${prefs.is_pause_mode
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-slate-50 text-slate-800'
              }`}
          >
            <div>
              <div className="font-semibold">
                Pause Mode: {prefs.is_pause_mode ? 'Aktif' : 'Nonaktif'}
              </div>
              <div className="text-[11px] opacity-80">
                {prefs.is_pause_mode
                  ? 'Jadwal jatuh tempo dibekukan; adzan tetap aktif.'
                  : 'Aktifkan saat safar, sakit, atau berhalangan.'}
              </div>
            </div>
            {prefs.is_pause_mode ? (
              <PlayCircle className="h-5 w-5 shrink-0 text-amber-600" />
            ) : (
              <PauseCircle className="h-5 w-5 shrink-0 text-slate-400" />
            )}
          </button>
        )}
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
              type="button"
              onClick={() => void commitPrefs({ ...prefs, theme: t })}
              className={`rounded-xl border py-2 text-xs font-semibold capitalize ${prefs.theme === t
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
          <span className="font-semibold">{Math.round(fontScaleDraft * 100)}%</span>
        </div>
        <input
          type="range"
          min={0.8}
          max={1.6}
          step={0.1}
          value={fontScaleDraft}
          onChange={(e) => handleFontScaleChange(Number(e.target.value))}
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
            const nextProvider: AiProvider | null =
              val === 'gemini' || val === 'groq' ? val : null;
            const nextDefaultModel = nextProvider ? MODEL_SUGGESTIONS[nextProvider][0] : '';
            setAiModelDraft(nextDefaultModel);
            void commitPrefs({
              ...prefs,
              ai_provider: nextProvider,
              ai_model: nextDefaultModel || null,
            });
          }}
          className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
        >
          <option value="">Nonaktif</option>
          <option value="gemini">Google Gemini API</option>
          <option value="groq">Groq API</option>
        </select>

        {prefs.ai_provider && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-600">
              Model AI (bebas disesuaikan bila penyedia mengganti versi)
            </label>
            <input
              type="text"
              list={`model-suggestions-${prefs.ai_provider}`}
              value={aiModelDraft}
              onChange={(e) => setAiModelDraft(e.target.value)}
              placeholder={MODEL_SUGGESTIONS[prefs.ai_provider][0]}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            <datalist id={`model-suggestions-${prefs.ai_provider}`}>
              {MODEL_SUGGESTIONS[prefs.ai_provider].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        )}

        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type={showApiKey ? 'text' : 'password'}
              disabled={!prefs.ai_provider}
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder={
                prefs.ai_provider ? 'Tempel API Key lokal Anda...' : 'Pilih provider terlebih dulu'
              }
              className="w-full rounded-xl border border-slate-300 p-2.5 pr-9 text-sm disabled:bg-slate-100 disabled:text-slate-400"
            />
            <button
              type="button"
              disabled={!prefs.ai_provider}
              onClick={() => setShowApiKey((v) => !v)}
              aria-label={showApiKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
              className="absolute right-2.5 top-2.5 text-slate-400 disabled:opacity-40"
            >
              {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <button
            type="button"
            disabled={!prefs.ai_provider}
            onClick={() => void handleSaveAiConfig()}
            className="flex items-center gap-1 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            Simpan
          </button>
        </div>

        {(prefs.ai_api_key || apiKeyDraft) && (
          <button
            type="button"
            onClick={() => void handleClearApiKey()}
            className="flex w-full items-center justify-center gap-1 rounded-xl border border-red-200 bg-red-50 py-2 text-[11px] font-semibold text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus API Key Lokal
          </button>
        )}

        <p className="text-[11px] leading-relaxed text-slate-500">
          Disimpan hanya di IndexedDB perangkat dan otomatis bernilai null saat ekspor cadangan JSON.
          Saat memakai Tanya Kitab AI, potongan rujukan lokal dikirim ke endpoint penyedia sesuai
          kebijakan privasi masing-masing API free tier.
        </p>
      </div>

      {/* Cadangan Data */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-800">Cadangan Data Lokal (JSON)</h2>
        <p className="text-[11px] text-slate-500">
          Wajib mencakup preferensi, progres hafalan, log kuis, bookmark, dan highlight.
        </p>
        <div className="space-y-1.5 text-xs text-slate-700">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeCustomBooks}
              onChange={(e) => setIncludeCustomBooks(e.target.checked)}
              className="h-4 w-4 accent-emerald-700"
            />
            <span>Sertakan kitab pribadi (is_custom = 1)</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeSearchHistory}
              onChange={(e) => setIncludeSearchHistory(e.target.checked)}
              className="h-4 w-4 accent-emerald-700"
            />
            <span>Sertakan riwayat pencarian</span>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-2.5 text-xs font-semibold text-white"
          >
            <Download className="h-4 w-4" />
            Ekspor JSON
          </button>
          <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-semibold text-slate-800">
            <Upload className="h-4 w-4" />
            Impor JSON
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => void handleImport(e)}
            />
          </label>
        </div>
      </div>

      {/* Manajemen Penyimpanan Lokal */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <HardDrive className="h-4 w-4 text-emerald-600" />
            Manajemen Penyimpanan
          </h2>
          {storageSummary && (
            <span className="text-[11px] font-medium text-slate-500">
              {formatStorageBytes(storageSummary.usageBytes)} /{' '}
              {formatStorageBytes(storageSummary.quotaBytes)}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleRequestPersist()}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 py-2 text-xs font-semibold text-emerald-800"
        >
          <ShieldCheck className="h-4 w-4" />
          {storageSummary?.persisted
            ? 'Penyimpanan Persisten: Aktif'
            : 'Aktifkan Penyimpanan Persisten'}
        </button>

        {downloadedBooks.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-600">Kitab Unduhan Offline</p>
            {downloadedBooks.map((b) => (
              <div
                key={b.book_id}
                className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-800">{b.title}</div>
                  <div className="text-[10px] text-slate-500">
                    {b.total_pages} hal{b.is_custom === 1 ? ' · Kitab Pribadi' : ''}
                  </div>
                </div>
                {b.is_custom !== 1 && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteBook(b.book_id, b.title, b.is_custom)}
                    className="rounded-lg border border-red-200 bg-white p-1.5 text-red-700"
                    aria-label={`Hapus unduhan ${b.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <select
            value={audioSurahToClear}
            onChange={(e) => setAudioSurahToClear(Number(e.target.value))}
            aria-label="Pilih surat untuk hapus cache audio"
            className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            {surahs.map((s) => (
              <option key={s.surah_number} value={s.surah_number}>
                {s.surah_number}. {s.name_simple}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleClearAudioForSurah()}
            className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            Hapus Audio
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleClearSearchHistory()}
            className="rounded-xl border border-slate-300 bg-slate-50 py-2 text-xs font-semibold text-slate-700"
          >
            Hapus Riwayat Cari
          </button>
          <button
            type="button"
            onClick={() => void handleResetHifzProgress()}
            className="rounded-xl border border-red-200 bg-red-50 py-2 text-xs font-semibold text-red-700"
          >
            Reset Progres
          </button>
        </div>
      </div>

      {/* Atribusi Sumber Data & Lisensi */}
      <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-4 text-[11px] leading-relaxed text-slate-600">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Info className="h-4 w-4 text-emerald-600" />
          Atribusi Sumber Data &amp; Lisensi
        </h2>
        <p>• Teks Mushaf: Quran.com API v4 (text_uthmani, Hafs &apos;an &apos;Ashim).</p>
        <p>• Terjemahan: Kemenag RI (ID 33, tidak dimodifikasi AI).</p>
        <p>• Font: KFGQPC Uthmanic Script HAFS (cadangan: Amiri Quran).</p>
        <p>• Audio: EveryAyah.com / QuranCDN (Mishary Rashid Alafasy).</p>
        <p>• Daftar Kota Offline: GeoNames (CC BY 4.0) &amp; data wilayah Indonesia.</p>
        <p>• Kitab Kuning Digital: domain publik / sumber terbuka / impor lokal pengguna.</p>
        <p>• OCR Opsional: Tesseract.js (Apache 2.0, lazy-loaded di /admin).</p>
        <p>• LLM BYOK Opsional: Google Gemini / Groq sesuai kebijakan masing-masing penyedia.</p>
      </div>

      {IS_ADMIN_ENABLED && (
        <button
          type="button"
          onClick={onOpenAdmin}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-slate-900 py-3 text-xs font-semibold text-white"
        >
          <Database className="h-4 w-4" />
          Buka /admin (Importer Kitab Lokal)
        </button>
      )}
    </div>
  );
}