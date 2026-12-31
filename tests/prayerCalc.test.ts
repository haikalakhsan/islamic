import { describe, expect, it } from 'vitest';
import {
  calculateDailyPrayerTimes,
  findNearestCity,
  haversineDistanceKm,
} from '../src/services/prayerCalc';
import type { City } from '../src/types/preferences';
import { formatTimeHHMM } from '../src/utils/date';

const BASE_ADJUSTMENTS = {
  fajr: 2,
  sunrise: -2,
  dhuhr: 2,
  asr: 2,
  maghrib: 2,
  isha: 2,
};

describe('prayerCalc - Kemenag RI & Haversine', () => {
  it('menghitung jadwal sholat lintas zona waktu WIB, WITA, WIT dan lintas tahun', () => {
    const wib = calculateDailyPrayerTimes('2026-12-31', {
      lat: -6.2088,
      lng: 106.8456,
      timezone: 'Asia/Jakarta',
      city_id: 'ID-JKT',
      calc_method: 'KEMENAG_RI',
      prayer_adjustments: BASE_ADJUSTMENTS,
    });
    const wita = calculateDailyPrayerTimes('2027-01-01', {
      lat: -5.1477,
      lng: 119.4327,
      timezone: 'Asia/Makassar',
      city_id: 'ID-MKS',
      calc_method: 'KEMENAG_RI',
      prayer_adjustments: BASE_ADJUSTMENTS,
    });
    const wit = calculateDailyPrayerTimes('2027-01-01', {
      lat: -2.5916,
      lng: 140.669,
      timezone: 'Asia/Jayapura',
      city_id: 'ID-DJJ',
      calc_method: 'KEMENAG_RI',
      prayer_adjustments: BASE_ADJUSTMENTS,
    });

    expect(wib.date_local).toBe('2026-12-31');
    expect(formatTimeHHMM(new Date(wib.times_iso.fajr), wib.timezone)).toMatch(/^\d{2}:\d{2}$/);
    expect(formatTimeHHMM(new Date(wita.times_iso.maghrib), wita.timezone)).toMatch(/^\d{2}:\d{2}$/);
    expect(formatTimeHHMM(new Date(wit.times_iso.isha), wit.timezone)).toMatch(/^\d{2}:\d{2}$/);
  });

  it('menemukan kota terdekat via Haversine', () => {
    const cities: City[] = [
      { id: 'ID-JKT', name: 'Jakarta', region: 'DKI', country_code: 'ID', lat: -6.2088, lng: 106.8456, timezone: 'Asia/Jakarta' },
      { id: 'ID-MKS', name: 'Makassar', region: 'Sulsel', country_code: 'ID', lat: -5.1477, lng: 119.4327, timezone: 'Asia/Makassar' },
    ];
    expect(haversineDistanceKm(-6.2, 106.8, -6.2088, 106.8456)).toBeLessThan(10);
    expect(findNearestCity(-5.15, 119.43, cities)?.id).toBe('ID-MKS');
  });
});
