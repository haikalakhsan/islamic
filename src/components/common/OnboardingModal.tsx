import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  BookOpen,
  CheckCircle2,
  LocateFixed,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { db } from '../../db';
import type { UserPreferences } from '../../types/preferences';
import { isNativePlatform, requestNotificationPermission } from '../../services/alarm';
import { detectLocalLocation } from '../../services/geolocation';

interface OnboardingModalProps {
  initialPrefs: UserPreferences;
  onComplete: (nextPrefs: UserPreferences) => Promise<void>;
}

const TOTAL_STEPS = 4;

export function OnboardingModal({ initialPrefs, onComplete }: OnboardingModalProps) {
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<UserPreferences>(initialPrefs);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [notifGranted, setNotifGranted] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  const cities = useLiveQuery(() => db.cities.orderBy('name').toArray(), []) ?? [];

  const handleCitySelect = (cityId: string) => {
    const city = cities.find((c) => c.id === cityId);
    if (!city) return;
    setDraft((prev) => ({
      ...prev,
      city_id: city.id,
      city_name: city.name,
      lat: city.lat,
      lng: city.lng,
      timezone: city.timezone,
    }));
    setGpsStatus(null);
  };

  const handleDetectGps = async () => {
    setGpsStatus('Mencari koordinat lokal...');
    try {
      const result = await detectLocalLocation(cities);
      setDraft((prev) => ({
        ...prev,
        city_id: result.city_id,
        city_name: result.city_name,
        lat: result.lat,
        lng: result.lng,
        timezone: result.timezone,
      }));
      setGpsStatus(`Lokasi lokal terdeteksi: ${result.lat}, ${result.lng}`);
    } catch (err) {
      setGpsStatus(err instanceof Error ? err.message : 'Gagal mendeteksi GPS lokal.');
    }
  };

  const toggleJuz = (juz: number) => {
    setDraft((prev) => {
      const currentIds = prev.hifz_scope.ids;
      const exists = currentIds.includes(juz);
      if (exists && currentIds.length === 1) return prev;
      return {
        ...prev,
        hifz_scope: {
          type: 'juz',
          ids: exists
            ? currentIds.filter((j) => j !== juz)
            : [...currentIds, juz].sort((a, b) => a - b),
        },
      };
    });
  };

  const handleRequestNotif = async () => {
    const granted = await requestNotificationPermission();
    setNotifGranted(granted);
  };

  const finishOnboarding = async () => {
    setSaving(true);
    try {
      await onComplete({
        ...draft,
        onboarding_completed: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4">
      <div className="flex max-h-[90vh] w-full max-w-sm flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-emerald-700 px-5 py-4 text-white">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-emerald-200">
              Langkah {step} dari {TOTAL_STEPS}
            </p>
            <h2 className="text-base font-bold">Persiapan Awal Aplikasi</h2>
          </div>
          <button
            type="button"
            onClick={() => void finishOnboarding()}
            className="text-xs font-medium text-emerald-100 hover:underline"
          >
            Lewati
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm text-slate-800">
          {step === 1 && (
            <div className="space-y-3">
              <h3 className="font-bold text-slate-900">1. Pilih Kota atau GPS Lokal</h3>
              <p className="text-xs text-slate-600">
                Jadwal sholat dihitung dengan metode Kemenag RI (Subuh 20°, Isya 18°, Asar Shafi).
                Koordinat GPS hanya diproses lokal di perangkat Anda.
              </p>
              <select
                value={draft.city_id ?? ''}
                onChange={(e) => handleCitySelect(e.target.value)}
                className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
              >
                {draft.city_id === 'GPS-LOCAL' && (
                  <option value="GPS-LOCAL">Lokasi GPS Lokal ({draft.lat}, {draft.lng})</option>
                )}
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}, {c.region} ({c.timezone})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleDetectGps()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                <LocateFixed className="h-4 w-4" />
                Deteksi Lokasi GPS Lokal
              </button>
              {gpsStatus && (
                <p className="rounded-xl bg-slate-50 p-2 text-xs text-slate-700">{gpsStatus}</p>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <h3 className="font-bold text-slate-900">2. Cakupan Hafalan &amp; Target Harian</h3>
              <p className="text-xs text-slate-600">
                Pilih juz yang masuk antrean kuis sambung ayat adaptif (default Juz 30).
              </p>
              <div className="grid max-h-36 grid-cols-6 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
                {Array.from({ length: 30 }, (_, i) => i + 1).map((juz) => {
                  const active = draft.hifz_scope.ids.includes(juz);
                  return (
                    <button
                      key={juz}
                      type="button"
                      onClick={() => toggleJuz(juz)}
                      className={`rounded-lg py-1.5 text-xs font-semibold ${
                        active ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {juz}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Ayat Baru / Hari</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={draft.daily_new_limit}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        daily_new_limit: Math.max(1, Math.min(20, Number(e.target.value) || 5)),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Soal / Sesi</span>
                  <input
                    type="number"
                    min={3}
                    max={20}
                    value={draft.daily_target_questions}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        daily_target_questions: Math.max(
                          3,
                          Math.min(20, Number(e.target.value) || 5)
                        ),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-emerald-700" />
                <h3 className="font-bold text-slate-900">3. Izin Notifikasi &amp; Alarm Adzan</h3>
              </div>
              <p className="text-xs text-slate-600">
                Digunakan untuk pengingat adzan dan kuis mikro (minimal 10 menit setelah adzan).
              </p>

              {isNativePlatform() ? (
                <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                  <p>• Android 13+: Izinkan notifikasi (`POST_NOTIFICATIONS`).</p>
                  <p>• Android 12+/14+: Aktifkan izin Alarm &amp; Pengingat tepat waktu (`SCHEDULE_EXACT_ALARM`) di pengaturan sistem.</p>
                  <p>• Perangkat Xiaomi, Oppo, dan Vivo: Nonaktifkan pembatasan baterai untuk aplikasi ini.</p>
                </div>
              ) : (
                <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <p>
                    Mode Web/PWA memiliki keterbatasan alarm latar belakang saat browser ditutup.
                    Gunakan APK Android untuk alarm adzan tepat waktu.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleRequestNotif()}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white"
              >
                Aktifkan Izin Notifikasi
              </button>
              {notifGranted !== null && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {notifGranted
                    ? 'Izin notifikasi diberikan.'
                    : 'Izin belum diberikan. Anda bisa mengaktifkannya nanti di Pengaturan.'}
                </p>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-emerald-700" />
                <h3 className="font-bold text-slate-900">4. Panduan Fitur Utama</h3>
              </div>
              <div className="space-y-2.5 text-xs leading-relaxed text-slate-700">
                <div className="rounded-xl border border-slate-200 p-3">
                  <strong className="flex items-center gap-1.5 text-slate-900">
                    <BookOpen className="h-3.5 w-3.5 text-emerald-700" />
                    Mode Hifz &amp; Heatmap Mushaf
                  </strong>
                  <p className="mt-1">
                    Aktifkan tombol Hifz untuk menyamarkan ayat (ketuk untuk mengintip). Warna kartu
                    menunjukkan status hafalan tanpa hukuman streak kaku.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <strong className="text-slate-900">Cari Ibarat (Offline)</strong>
                  <p className="mt-1">
                    Cari istilah Arab (tanpa harakat) maupun Indonesia di seluruh Al-Qur&apos;an dan
                    kitab kuning yang sudah diunduh, lalu lompat langsung ke halamannya.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <strong className="text-slate-900">Tanya Kitab AI (RAG Lokal · BYOK)</strong>
                  <p className="mt-1">
                    Masukkan API Key gratis (Gemini/Groq) di Setelan jika ingin ringkasan berbasis
                    rujukan ibarat lokal. Kunci tidak pernah disimpan di server dan dikosongkan saat
                    ekspor cadangan JSON.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
          >
            Kembali
          </button>
          <div className="flex gap-1.5">
            {Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1).map((dot) => (
              <span
                key={dot}
                className={`h-1.5 w-4 rounded-full ${
                  dot === step ? 'bg-emerald-700' : 'bg-slate-300'
                }`}
              />
            ))}
          </div>
          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(TOTAL_STEPS, s + 1))}
              className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white"
            >
              Lanjut
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void finishOnboarding()}
              className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Mulai'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}