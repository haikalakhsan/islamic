import {
  CalculationMethod,
  Coordinates,
  HighLatitudeRule,
  Madhab,
  PrayerTimes,
} from 'adhan';
import { db } from '../db';
import type { PrayerTimesCache, UserPreferences } from '../types/srs';
import { addDays, formatTimeHHMM, getLocalDateString } from '../utils/date';

/**
 * Menghitung jadwal sholat dengan metode baku Kemenag RI:
 * - Subuh: 20.0°
 * - Isya: 18.0°
 * - Mazhab Asar: Shafi
 * - HighLatitudeRule: MiddleOfTheNight
 * - Ihtiyat default: Subuh +2, Terbit -2, Zuhur +2, Asar +2, Maghrib +2, Isya +2 menit
 */
export function calculateDailyPrayerTimes(
  dateStr: string,
  prefs: UserPreferences
): PrayerTimesCache {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dateObj = new Date(year, month - 1, day);
  const coords = new Coordinates(prefs.lat, prefs.lng);

  const params = CalculationMethod.Other();
  params.fajrAngle = 20.0;
  params.ishaAngle = 18.0;
  params.madhab = Madhab.Shafi;
  params.highLatitudeRule = HighLatitudeRule.MiddleOfTheNight;
  params.adjustments = {
    fajr: prefs.prayer_adjustments.fajr,
    sunrise: prefs.prayer_adjustments.sunrise,
    dhuhr: prefs.prayer_adjustments.dhuhr,
    asr: prefs.prayer_adjustments.asr,
    maghrib: prefs.prayer_adjustments.maghrib,
    isha: prefs.prayer_adjustments.isha,
  };

  const times = new PrayerTimes(coords, dateObj, params);

  return {
    date_local: dateStr,
    fajr: formatTimeHHMM(times.fajr, prefs.timezone),
    sunrise: formatTimeHHMM(times.sunrise, prefs.timezone),
    dhuhr: formatTimeHHMM(times.dhuhr, prefs.timezone),
    asr: formatTimeHHMM(times.asr, prefs.timezone),
    maghrib: formatTimeHHMM(times.maghrib, prefs.timezone),
    isha: formatTimeHHMM(times.isha, prefs.timezone),
    city_id: prefs.city_id,
    calc_method: prefs.calc_method,
  };
}

/**
 * Rolling cache 30 hari. Wajib forceRebuild = true saat lokasi, zona waktu, metode, atau ihtiyat berubah.
 */
export async function syncPrayerTimesCache(
  prefs: UserPreferences,
  forceRebuild = false
): Promise<PrayerTimesCache[]> {
  const today = getLocalDateString(new Date(), prefs.timezone);

  if (forceRebuild) {
    await db.prayer_times_cache.clear();
  }

  const remaining = await db.prayer_times_cache
    .where('date_local')
    .aboveOrEqual(today)
    .count();

  if (forceRebuild || remaining < 7) {
    const batch: PrayerTimesCache[] = [];
    for (let i = 0; i < 30; i++) {
      const targetDate = addDays(today, i);
      batch.push(calculateDailyPrayerTimes(targetDate, prefs));
    }
    await db.prayer_times_cache.bulkPut(batch);
  }

  return db.prayer_times_cache
    .where('date_local')
    .aboveOrEqual(today)
    .limit(30)
    .toArray();
}
