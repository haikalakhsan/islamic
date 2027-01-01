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

const CHANNEL_ADHAN_DEFAULT = 'adhan-system-default';
const CHANNEL_ADHAN_SHORT = 'adhan-short-custom';
const CHANNEL_ADHAN_SILENT = 'adhan-silent-vibrate';
const CHANNEL_MICRO_QUIZ = 'micro-quiz-reminders';

let channelsReady = false;

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export async function checkNotificationPermission(): Promise<boolean> {
  if (!isNativePlatform()) {
    return typeof Notification !== 'undefined' && Notification.permission === 'granted';
  }
  const status = await LocalNotifications.checkPermissions();
  return status.display === 'granted';
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!isNativePlatform()) {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    const result = await Notification.requestPermission();
    return result === 'granted';
  }
  const status = await LocalNotifications.requestPermissions();
  return status.display === 'granted';
}

/**
 * Android 8+ mewajibkan Notification Channel untuk suara notifikasi kustom.
 * Catatan: untuk CHANNEL_ADHAN_SHORT, salin file audio ke:
 * android/app/src/main/res/raw/adhan_short.mp3
 */
async function ensureAndroidChannels(): Promise<void> {
  if (channelsReady || Capacitor.getPlatform() !== 'android') return;

  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ADHAN_DEFAULT,
      name: 'Adzan (Suara Sistem)',
      description: 'Pengingat masuk waktu sholat dengan nada default sistem.',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL_ADHAN_SHORT,
      name: 'Adzan Singkat',
      description: 'Pengingat waktu sholat dengan audio adzan_short.mp3 dari res/raw.',
      importance: 5,
      visibility: 1,
      sound: 'adhan_short.mp3',
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL_ADHAN_SILENT,
      name: 'Adzan (Hening / Getar)',
      description: 'Pengingat waktu sholat tanpa suara.',
      importance: 3,
      visibility: 1,
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: CHANNEL_MICRO_QUIZ,
      name: 'Pengingat Kuis Mikro',
      description: 'Pengingat murojaah kilat sebelum atau sesudah sholat.',
      importance: 3,
      visibility: 1,
      vibration: true,
    });
    channelsReady = true;
  } catch (err) {
    console.warn('Gagal membuat channel notifikasi Android:', err);
  }
}

function resolveAdhanChannel(sound: UserPreferences['adhan_sound']): string {
  if (sound === 'adhan_short') return CHANNEL_ADHAN_SHORT;
  if (sound === 'silent_vibrate') return CHANNEL_ADHAN_SILENT;
  return CHANNEL_ADHAN_DEFAULT;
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

  const granted = await checkNotificationPermission();
  if (!granted) return;

  const isAndroid = Capacitor.getPlatform() === 'android';
  const isIos = Capacitor.getPlatform() === 'ios';

  if (isAndroid) {
    await ensureAndroidChannels();
  }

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
  const adhanChannelId = resolveAdhanChannel(prefs.adhan_sound);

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
          ...(isAndroid ? { channelId: adhanChannelId } : {}),
          ...(isIos && prefs.adhan_sound === 'adhan_short' ? { sound: 'adhan_short.wav' } : {}),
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
            ...(isAndroid ? { channelId: CHANNEL_MICRO_QUIZ } : {}),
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
          ...(isAndroid ? { channelId: CHANNEL_MICRO_QUIZ } : {}),
        });
      }
    }
  });

  if (notifications.length > 0) {
    try {
      await LocalNotifications.schedule({ notifications });
    } catch (err) {
      // Pada Android 14+, SCHEDULE_EXACT_ALARM dapat berstatus ditolak pada instalasi baru.
      console.warn('Gagal menjadwalkan alarm tepat waktu (cek izin Alarm & pengingat):', err);
    }
  }
}

/**
 * Dipanggil saat aplikasi diluncurkan atau kembali aktif (foreground).
 * Untuk reboot perangkat, pemulihan jadwal menggunakan receiver bawaan @capacitor/local-notifications.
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