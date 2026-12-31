import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import type { AdhanSound, PrayerName, PrayerTimesCache, UserPreferences } from '../types/srs';

export type ExactAlarmStatus = 'granted' | 'denied' | 'unsupported';

export interface AlarmPermissionReport {
  notificationsGranted: boolean;
  exactAlarmStatus: ExactAlarmStatus;
  batteryGuidanceRequired: boolean;
}

export interface ScheduleAlarmsResult {
  scheduledCount: number;
  permissionGranted: boolean;
  exactAlarmStatus: ExactAlarmStatus;
  skippedReason?: 'web' | 'permission_denied';
}

const PRAYER_LABELS: Record<Exclude<PrayerName, 'sunrise'>, string> = {
  fajr: 'Subuh',
  dhuhr: 'Zuhur',
  asr: 'Asar',
  maghrib: 'Maghrib',
  isha: 'Isya',
};

const CHANNEL_IDS = {
  adhanDefault: 'adhan-default',
  adhanShort: 'adhan-short',
  adhanSilent: 'adhan-silent',
  microQuiz: 'micro-quiz',
  systemReminder: 'system-reminder',
} as const;

let channelsReady = false;

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

function isAndroidPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

function extractNotificationRoute(extra: unknown): string | null {
  if (typeof extra !== 'object' || extra === null) return null;
  if (!('route' in extra)) return null;
  const routeValue = extra.route;
  return typeof routeValue === 'string' && routeValue.length > 0 ? routeValue : null;
}

function resolveAdhanChannelAndSound(sound: AdhanSound): {
  channelId: string;
  sound: string | undefined;
} {
  if (sound === 'adhan_short') {
    return { channelId: CHANNEL_IDS.adhanShort, sound: 'adhan_short.wav' };
  }
  if (sound === 'silent_vibrate') {
    return { channelId: CHANNEL_IDS.adhanSilent, sound: undefined };
  }
  return { channelId: CHANNEL_IDS.adhanDefault, sound: 'adhan_default.wav' };
}

/**
 * Membuat notification channel terpisah di Android 8+ agar pilihan suara Adzan
 * ('default', 'adhan_short', 'silent_vibrate') dapat berganti dengan benar.
 */
async function ensureAndroidNotificationChannels(): Promise<void> {
  if (!isAndroidPlatform() || channelsReady) return;

  try {
    await Promise.all([
      LocalNotifications.createChannel({
        id: CHANNEL_IDS.adhanDefault,
        name: 'Adzan Default',
        description: 'Notifikasi masuk waktu sholat dengan audio adzan penuh/default.',
        importance: 4,
        sound: 'adhan_default.wav',
        vibration: true,
      }),
      LocalNotifications.createChannel({
        id: CHANNEL_IDS.adhanShort,
        name: 'Adzan Singkat',
        description: 'Notifikasi masuk waktu sholat dengan audio adzan singkat.',
        importance: 4,
        sound: 'adhan_short.wav',
        vibration: true,
      }),
      LocalNotifications.createChannel({
        id: CHANNEL_IDS.adhanSilent,
        name: 'Adzan Getar / Senyap',
        description: 'Pengingat masuk waktu sholat tanpa audio adzan.',
        importance: 3,
        vibration: true,
      }),
      LocalNotifications.createChannel({
        id: CHANNEL_IDS.microQuiz,
        name: 'Pengingat Kuis Mikro',
        description: 'Pengingat murojaah kilat 3–5 soal sambung ayat.',
        importance: 3,
        vibration: true,
      }),
      LocalNotifications.createChannel({
        id: CHANNEL_IDS.systemReminder,
        name: 'Pemeliharaan Jadwal',
        description: 'Pengingat perpanjangan jadwal adzan 7 hari berikutnya.',
        importance: 2,
        vibration: false,
      }),
    ]);
    channelsReady = true;
  } catch {
    // Abaikan jika perangkat/emulator menolak pembuatan channel ulang
  }
}

export async function checkAlarmPermissions(): Promise<AlarmPermissionReport> {
  if (!isNativePlatform()) {
    const granted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
    return {
      notificationsGranted: granted,
      exactAlarmStatus: 'unsupported',
      batteryGuidanceRequired: false,
    };
  }

  const notifStatus = await LocalNotifications.checkPermissions();
  let exactAlarmStatus: ExactAlarmStatus = 'unsupported';

  if (isAndroidPlatform()) {
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      exactAlarmStatus = exact.exact_alarm === 'granted' ? 'granted' : 'denied';
    } catch {
      exactAlarmStatus = 'unsupported';
    }
  }

  return {
    notificationsGranted: notifStatus.display === 'granted',
    exactAlarmStatus,
    batteryGuidanceRequired: isAndroidPlatform(),
  };
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!isNativePlatform()) {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    const result = await Notification.requestPermission();
    return result === 'granted';
  }

  const status = await LocalNotifications.requestPermissions();
  return status.display === 'granted';
}

/**
 * Membuka halaman pengaturan Alarm & Pengingat tepat waktu (Android 12+/14+).
 */
export async function openExactAlarmSettings(): Promise<ExactAlarmStatus> {
  if (!isAndroidPlatform()) return 'unsupported';

  try {
    const status = await LocalNotifications.changeExactNotificationSetting();
    return status.exact_alarm === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

/**
 * Memasang listener deep link saat notifikasi lokal (mis. kuis mikro) diketuk.
 */
export async function registerNotificationActionListener(
  onNavigate: (route: string) => void
): Promise<() => void> {
  if (!isNativePlatform()) {
    return () => undefined;
  }

  const handle = await LocalNotifications.addListener(
    'localNotificationActionPerformed',
    (action) => {
      const route = extractNotificationRoute(action.notification.extra);
      if (route) {
        onNavigate(route);
      }
    }
  );

  return () => {
    void handle.remove();
  };
}

/**
 * Menjadwalkan notifikasi Adzan & Kuis Mikro 7 hari ke depan pada APK Android:
 * - allowWhileIdle: true
 * - offset kuis mikro minimal 10 menit (di atas batas idle 9 menit Android)
 * - kuis mikro otomatis dimatikan saat Pause Mode aktif (adzan tetap berjalan)
 * - pengingat perpanjangan jadwal pada hari ke-6 (pukul 20.00 waktu lokal)
 */
export async function scheduleWeeklyAlarms(
  cache: PrayerTimesCache[],
  prefs: UserPreferences
): Promise<ScheduleAlarmsResult> {
  if (!isNativePlatform()) {
    return {
      scheduledCount: 0,
      permissionGranted: false,
      exactAlarmStatus: 'unsupported',
      skippedReason: 'web',
    };
  }

  const perm = await checkAlarmPermissions();
  if (!perm.notificationsGranted) {
    return {
      scheduledCount: 0,
      permissionGranted: false,
      exactAlarmStatus: perm.exactAlarmStatus,
      skippedReason: 'permission_denied',
    };
  }

  await ensureAndroidNotificationChannels();

  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length > 0) {
    await LocalNotifications.cancel({
      notifications: pending.notifications.map((n) => ({ id: n.id })),
    });
  }

  const notifications: LocalNotificationSchema[] = [];
  let notifId = 1000;
  const now = new Date();
  const safeOffset = Math.max(10, prefs.micro_quiz_offset_minutes);
  const adhanAudio = resolveAdhanChannelAndSound(prefs.adhan_sound);

  cache.slice(0, 7).forEach((day, dayIndex) => {
    const [y, m, d] = day.date_local.split('-').map(Number);
    if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return;

    const prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;

    prayers.forEach((p) => {
      const [hh, mm] = day[p].split(':').map(Number);
      if (Number.isNaN(hh) || Number.isNaN(mm)) return;

      const adhanAt = new Date(y, m - 1, d, hh, mm, 0);

      if (adhanAt > now && prefs.adhan_enabled_prayers.includes(p)) {
        notifications.push({
          id: notifId++,
          title: `Waktu Sholat ${PRAYER_LABELS[p]}`,
          body: `Sudah masuk waktu ${PRAYER_LABELS[p]} (${day[p]}) untuk ${prefs.city_name}.`,
          channelId: adhanAudio.channelId,
          sound: adhanAudio.sound,
          schedule: { at: adhanAt, allowWhileIdle: true },
          extra: { route: '/' },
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
            body: 'Luangkan ~90 detik untuk 3–5 soal sambung ayat jatuh tempo.',
            channelId: CHANNEL_IDS.microQuiz,
            schedule: { at: quizAt, allowWhileIdle: true },
            extra: { route: '/quiz' },
          });
        }
      }
    });

    // Pengingat perpanjangan jadwal pada hari ke-6 pukul 20.00
    if (dayIndex === 5) {
      const renewAt = new Date(y, m - 1, d, 20, 0, 0);
      if (renewAt > now) {
        notifications.push({
          id: notifId++,
          title: 'Perbarui Jadwal Adzan Otomatis',
          body: 'Buka aplikasi sebentar agar jadwal adzan 7 hari berikutnya tetap tepat waktu.',
          channelId: CHANNEL_IDS.systemReminder,
          schedule: { at: renewAt, allowWhileIdle: true },
          extra: { route: '/' },
        });
      }
    }
  });

  if (notifications.length > 0) {
    await LocalNotifications.schedule({ notifications });
  }

  return {
    scheduledCount: notifications.length,
    permissionGranted: true,
    exactAlarmStatus: perm.exactAlarmStatus,
  };
}