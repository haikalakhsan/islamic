import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import type { PrayerName, PrayerTimesCache, UserPreferences } from '../types/srs';

const PRAYER_LABELS: Record<Exclude<PrayerName, 'sunrise'>, string> = {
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
 * - offset kuis mikro minimal 10 menit (di atas batas idle 9 menit Android)
 * - pengingat perpanjangan jadwal pada hari ke-6
 */
export async function scheduleWeeklyAlarms(
  cache: PrayerTimesCache[],
  prefs: UserPreferences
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

  cache.slice(0, 7).forEach((day, dayIndex) => {
    const prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;

    prayers.forEach((p) => {
      const [hh, mm] = day[p].split(':').map(Number);
      const [y, m, d] = day.date_local.split('-').map(Number);
      const adhanAt = new Date(y, m - 1, d, hh, mm, 0);

      if (adhanAt > now && prefs.adhan_enabled_prayers.includes(p)) {
        notifications.push({
          id: notifId++,
          title: `Waktu Sholat ${PRAYER_LABELS[p]}`,
          body: `Sudah masuk waktu ${PRAYER_LABELS[p]} (${day[p]}) untuk ${prefs.city_name}.`,
          schedule: { at: adhanAt, allowWhileIdle: true },
          sound: prefs.adhan_sound === 'silent_vibrate' ? undefined : 'adhan_short.wav',
        });
      }

      if (
        !prefs.is_pause_mode &&
        prefs.micro_quiz_enabled &&
        prefs.micro_quiz_prayers.includes(p)
      ) {
        const quizAt = new Date(adhanAt.getTime() + safeOffset * 60_000);
        if (quizAt > now) {
          notifications.push({
            id: notifId++,
            title: `Murojaah Kilat Ba'da ${PRAYER_LABELS[p]}`,
            body: 'Luangkan ~90 detik untuk 3-5 soal sambung ayat jatuh tempo.',
            schedule: { at: quizAt, allowWhileIdle: true },
            extra: { route: '/quiz' },
          });
        }
      }
    });

    // Pengingat perpanjangan jadwal pada hari ke-6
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
