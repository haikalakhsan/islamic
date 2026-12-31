import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { db } from '../db';
import type { AdhanPrayerName, PrayerTimesCache, UserPreferences } from '../types/preferences';
import { formatTimeHHMM, getLocalDateString } from '../utils/date';

const PRAYER_LABELS: Record<AdhanPrayerName, string> = {
  fajr: 'Subuh',
  dhuhr: 'Zuhur',
  asr: 'Asar',
  maghrib: 'Maghrib',
  isha: 'Isya',
};

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!isNativePlatform()) {
    return typeof Notification !== 'undefined' && Notification.permission === 'granted';
  }
  const status = await LocalNotifications.requestPermissions();
  return status.display === 'granted';
}

/**
 * Menjadwalkan notifikasi Adzan & Kuis Mikro 7 hari ke depan pada APK Android:
 * - allowWhileIdle: true
 * - offset kuis mikro minimal 10 menit (sebelum/sesudah sholat)
 * - pengingat perpanjangan jadwal pada hari ke-6
 */
export async function scheduleWeeklyAlarms(
  cache: PrayerTimesCache[],
  prefs: UserPreferences,
): Promise<void> {
  if (!isNativePlatform()) return;

  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length > 0) {
    await LocalNotifications.cancel({ notifications: pending.notifications });
  }

  const notifications: LocalNotificationSchema[] = [];
  let notifId = 1000;
  const now = new Date();
  const safeOffset = Math.max(10, prefs.micro_quiz_offset_minutes);
  const offsetSign = prefs.micro_quiz_timing === 'before' ? -1 : 1;
  const cityLabel = prefs.city_name ?? 'lokasi Anda';

  cache.slice(0, 7).forEach((day, dayIndex) => {
    const prayers: AdhanPrayerName[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

    prayers.forEach((p) => {
      const adhanAt = new Date(day.times_iso[p]);
      if (Number.isNaN(adhanAt.getTime())) return;

      if (adhanAt > now && prefs.adhan_enabled_prayers.includes(p)) {
        const hhmm = formatTimeHHMM(adhanAt, day.timezone);
        notifications.push({
          id: notifId++,
          title: `Waktu Sholat ${PRAYER_LABELS[p]}`,
          body: `Sudah masuk waktu ${PRAYER_LABELS[p]} (${hhmm}) untuk ${cityLabel}.`,
          schedule: { at: adhanAt, allowWhileIdle: true },
          sound: prefs.adhan_sound === 'silent_vibrate' ? undefined : 'adhan_short.wav',
        });
      }

      if (
        !prefs.is_pause_mode &&
        prefs.micro_quiz_enabled &&
        prefs.micro_quiz_prayers.includes(p)
      ) {
        const quizAt = new Date(adhanAt.getTime() + offsetSign * safeOffset * 60_000);
        if (quizAt > now) {
          const timingLabel = prefs.micro_quiz_timing === 'before' ? 'Menjelang' : "Ba'da";
          notifications.push({
            id: notifId++,
            title: `Murojaah Kilat ${timingLabel} ${PRAYER_LABELS[p]}`,
            body: `Luangkan ~90 detik untuk ${prefs.daily_target_questions} soal sambung ayat jatuh tempo.`,
            schedule: { at: quizAt, allowWhileIdle: true },
            extra: { route: '/quiz/session' },
          });
        }
      }
    });

    if (dayIndex === 5) {
      const [y, m, d] = day.date_local.split('-').map(Number);
      const renewAt = new Date(y, m - 1, d, 20, 0, 0);
      if (renewAt > now) {
        notifications.push({
          id: notifId++,
          title: 'Perbarui Jadwal Adzan Otomatis',
          body: 'Buka aplikasi sebentar agar jadwal adzan 7 hari berikutnya tetap tepat waktu.',
          schedule: { at: renewAt, allowWhileIdle: true },
        });
      }
    }
  });

  if (notifications.length > 0) {
    await LocalNotifications.schedule({ notifications });
  }
}

/**
 * Dipanggil saat aplikasi kembali aktif atau setelah perangkat reboot (BOOT_COMPLETED).
 */
export async function rescheduleAlarmsFromCache(): Promise<void> {
  if (!isNativePlatform()) return;
  const prefRow = await db.preferences.get('user_preferences');
  if (!prefRow || typeof prefRow.value !== 'object' || prefRow.value === null) return;
  const prefs = prefRow.value as UserPreferences;
  const today = getLocalDateString(new Date(), prefs.timezone);
  const cache = await db.prayer_times_cache
    .where('date_local')
    .aboveOrEqual(today)
    .limit(7)
    .toArray();
  if (cache.length > 0) {
    await scheduleWeeklyAlarms(cache, prefs);
  }
}
