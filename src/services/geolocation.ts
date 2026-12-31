import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { City } from '../types/preferences';

export interface LocalLocationResult {
  lat: number;
  lng: number;
  city_id: string;
  city_name: string;
  timezone: string;
  distanceKm: number | null;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

export function findNearestCity(lat: number, lng: number, cities: City[]): { city: City; distanceKm: number } | null {
  if (cities.length === 0) return null;
  let best = cities[0];
  let bestDist = haversineKm(lat, lng, best.lat, best.lng);

  for (let i = 1; i < cities.length; i++) {
    const candidate = cities[i];
    const dist = haversineKm(lat, lng, candidate.lat, candidate.lng);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }

  return { city: best, distanceKm: Number(bestDist.toFixed(1)) };
}

function getWebCoordinates(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Fitur GPS tidak didukung di browser ini.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => {
        reject(new Error('Izin lokasi ditolak atau sinyal GPS belum tersedia.'));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  });
}

/**
 * Mengambil koordinat GPS lokal (tidak pernah dikirim ke server).
 */
export async function detectLocalLocation(cities: City[]): Promise<LocalLocationResult> {
  let lat: number;
  let lng: number;

  if (Capacitor.isNativePlatform()) {
    const perm = await Geolocation.requestPermissions();
    if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
      throw new Error('Izin lokasi Android belum diaktifkan.');
    }
    const position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: false,
      timeout: 10000,
    });
    lat = Number(position.coords.latitude.toFixed(6));
    lng = Number(position.coords.longitude.toFixed(6));
  } else {
    const coords = await getWebCoordinates();
    lat = coords.lat;
    lng = coords.lng;
  }

  const nearest = findNearestCity(lat, lng, cities);
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';

  if (nearest) {
    return {
      lat,
      lng,
      city_id: nearest.city.id,
      city_name: `${nearest.city.name} (GPS Lokal)`,
      timezone: nearest.city.timezone || deviceTz,
      distanceKm: nearest.distanceKm,
    };
  }

  return {
    lat,
    lng,
    city_id: 'GPS-LOCAL',
    city_name: 'Lokasi GPS Lokal',
    timezone: deviceTz,
    distanceKm: null,
  };
}