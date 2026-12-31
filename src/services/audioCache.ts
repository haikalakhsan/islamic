import type { Verse } from '../types/quran';

export const AUDIO_CACHE_NAME = 'hifz-audio-v1';
export const EVERYAYAH_BASE_URL = 'https://everyayah.com/data/Alafasy_64kbps/';

export function buildVerseAudioUrl(audioUrlPath: string): string {
  const trimmed = audioUrlPath.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `${EVERYAYAH_BASE_URL}${trimmed.replace(/^\/+/, '')}`;
}

export async function isSurahAudioCached(verses: Verse[]): Promise<boolean> {
  if (typeof caches === 'undefined' || verses.length === 0) return false;
  const cache = await caches.open(AUDIO_CACHE_NAME);
  for (const v of verses) {
    const match = await cache.match(buildVerseAudioUrl(v.audio_url_path));
    if (!match) return false;
  }
  return true;
}

export async function cacheSurahAudio(
  verses: Verse[],
  onProgress?: (done: number, total: number) => void
): Promise<{ cached: number; failed: number }> {
  if (typeof caches === 'undefined') {
    throw new Error('Cache API tidak tersedia di lingkungan ini (pastikan menggunakan HTTPS).');
  }

  const cache = await caches.open(AUDIO_CACHE_NAME);
  let cached = 0;
  let failed = 0;

  for (let i = 0; i < verses.length; i++) {
    const url = buildVerseAudioUrl(verses[i].audio_url_path);
    try {
      const existing = await cache.match(url);
      if (existing) {
        cached += 1;
      } else {
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await cache.put(url, res.clone());
        cached += 1;
      }
    } catch {
      failed += 1;
    }
    onProgress?.(i + 1, verses.length);
  }

  return { cached, failed };
}

export async function removeSurahAudioCache(verses: Verse[]): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(AUDIO_CACHE_NAME);
  for (const v of verses) {
    await cache.delete(buildVerseAudioUrl(v.audio_url_path));
  }
}

export async function resolveAudioPlaybackSrc(
  audioUrlPath: string
): Promise<{ src: string; isObjectUrl: boolean }> {
  const remoteUrl = buildVerseAudioUrl(audioUrlPath);

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      const cached = await cache.match(remoteUrl);
      if (cached) {
        const blob = await cached.blob();
        return { src: URL.createObjectURL(blob), isObjectUrl: true };
      }
    } catch {
      // Lanjut ke URL online jika gagal membaca cache
    }
  }

  return { src: remoteUrl, isObjectUrl: false };
}