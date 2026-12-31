import {
  CalculationMethod,
  Coordinates,
  HighLatitudeRule,
  Madhab,
  PrayerTimes,
} from 'adhan';
import { db } from '../db';
import type { City, PrayerName, PrayerTimesCache, UserPreferences } from '../types/preferences';
import { addDays, getLocalDateString, nowUtcIso } from '../utils/date';

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Menghitung jarak Haversine (km) antara dua titik koordinat di bumi.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Menurunkan kota & zona waktu IANA terdekat dari dataset lokal tanpa panggilan server.
 */
export function findNearestCity(
  lat: number,
  lng: number,
  cities: ReadonlyArray<City>,
): City | null {
  if (cities.length === 0) return null;
  let nearest = cities[0];
  let minDistance = haversineDistanceKm(lat, lng, nearest.lat, nearest.lng);

  for (let i = 1; i < cities.length; i++) {
    const dist = haversineDistanceKm(lat, lng, cities[i].lat, cities[i].lng);
    if (dist < minDistance) {
      minDistance = dist;
      nearest = cities[i];
    }
  }
  return nearest;
}

/**
 * Menghitung jadwal sholat dengan metode baku Kemenag RI:
 * - Subuh: 20.0°, Isya: 18.0°, Mazhab Asar: Shafi, HighLatitudeRule: MiddleOfTheNight
 * - Elevasi default: 0 m (permukaan laut) sesuai standar pustaka adhan
 * - Pembulatan: bawaan adhan (nearest minute) sebelum diformat HH:mm
 * - Ihtiyat default: Subuh +2, Terbit -2, Zuhur +2, Asar +2, Maghrib +2, Isya +2 menit
 */
export function calculateDailyPrayerTimes(
  dateStr: string,
  prefs: Pick<UserPreferences, 'lat' | 'lng' | 'timezone' | 'city_id' | 'calc_method' | 'prayer_adjustments'>,
): PrayerTimesCache {
  const lat = prefs.lat ?? -6.1783;
  const lng = prefs.lng ?? 106.6319;
  const [year, month, day] = dateStr.split('-').map(Number);
  const dateObj = new Date(year, month - 1, day);
  const coords = new Coordinates(lat, lng);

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
  const times_iso: Record<PrayerName, string> = {
    fajr: times.fajr.toISOString(),
    sunrise: times.sunrise.toISOString(),
    dhuhr: times.dhuhr.toISOString(),
    asr: times.asr.toISOString(),
    maghrib: times.maghrib.toISOString(),
    isha: times.isha.toISOString(),
  };

  return {
    date_local: dateStr,
    timezone: prefs.timezone,
    city_id: prefs.city_id,
    lat,
    lng,
    calc_method: prefs.calc_method,
    times_iso,
    computed_at: nowUtcIso(),
  };
}

/**
 * Rolling cache 30 hari. Wajib forceRebuild = true saat lokasi, zona waktu, metode, atau ihtiyat berubah.
 */
export async function syncPrayerTimesCache(
  prefs: UserPreferences,
  forceRebuild = false,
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
