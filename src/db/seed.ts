import { db } from './schema';
import type { City, UserPreferences } from '../types/preferences';
import type { Surah, Verse } from '../types/quran';
import type { Book } from '../types/library';
import { countArabicWords, normalizeArabic, toImlaSearchText } from '../utils/arabic';
import { nowUtcIso } from '../utils/date';
import { fetchChecksumManifest, verifyChecksum } from '../services/checksum';

export const DEFAULT_PREFERENCES: UserPreferences = {
  calc_method: 'KEMENAG_RI',
  timezone: 'Asia/Jakarta',
  location_mode: 'city',
  city_id: 'ID-TGR',
  city_name: 'Tangerang',
  lat: -6.1783,
  lng: 106.6319,
  prayer_adjustments: {
    fajr: 2,
    sunrise: -2,
    dhuhr: 2,
    asr: 2,
    maghrib: 2,
    isha: 2,
  },
  adhan_enabled_prayers: ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'],
  adhan_sound: 'default',
  hifz_scope: { type: 'juz', ids: [30] },
  daily_new_limit: 5,
  daily_target_questions: 5,
  micro_quiz_enabled: true,
  micro_quiz_prayers: ['fajr', 'maghrib'],
  micro_quiz_timing: 'after',
  micro_quiz_offset_minutes: 10,
  theme: 'light',
  arabic_font_scale: 1.0,
  ai_provider: null,
  ai_model: null,
  ai_api_key: null,
  is_pause_mode: false,
  active_pause_session_id: null,
  pause_started_date: null,
  onboarding_completed: false,
  updated_at: new Date(0).toISOString(),
};

const SAMPLE_CITIES: City[] = [
  { id: 'ID-TGR', name: 'Tangerang', region: 'Banten', country_code: 'ID', lat: -6.1783, lng: 106.6319, timezone: 'Asia/Jakarta' },
  { id: 'ID-JKT', name: 'Jakarta', region: 'DKI Jakarta', country_code: 'ID', lat: -6.2088, lng: 106.8456, timezone: 'Asia/Jakarta' },
  { id: 'ID-BDG', name: 'Bandung', region: 'Jawa Barat', country_code: 'ID', lat: -6.9175, lng: 107.6191, timezone: 'Asia/Jakarta' },
  { id: 'ID-SBY', name: 'Surabaya', region: 'Jawa Timur', country_code: 'ID', lat: -7.2575, lng: 112.7521, timezone: 'Asia/Jakarta' },
  { id: 'ID-MKS', name: 'Makassar', region: 'Sulawesi Selatan', country_code: 'ID', lat: -5.1477, lng: 119.4327, timezone: 'Asia/Makassar' },
];

const SAMPLE_SURAHS: Surah[] = [
  { surah_number: 1, name_arabic: 'الفاتحة', name_simple: 'Al-Fatihah', name_indonesian: 'Pembukaan', revelation_place: 'makkah', verses_count: 7, bismillah_pre: false },
  { surah_number: 78, name_arabic: 'النبأ', name_simple: "An-Naba'", name_indonesian: 'Berita Besar', revelation_place: 'makkah', verses_count: 40, bismillah_pre: true },
];

const RAW_SAMPLE_VERSES: Omit<Verse, 'text_normalized' | 'text_search_imla' | 'word_count'>[] = [
  { verse_key: '1:1', surah_number: 1, ayah_number: 1, juz_number: 1, page_number: 1, text_uthmani: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', translation_id: 'Dengan nama Allah Yang Maha Pengasih, Maha Penyayang.', audio_url_path: '001001.mp3' },
  { verse_key: '78:1', surah_number: 78, ayah_number: 1, juz_number: 30, page_number: 582, text_uthmani: 'عَمَّ يَتَسَاءَلُونَ', translation_id: 'Tentang apakah mereka saling bertanya-tanya?', audio_url_path: '078001.mp3' },
  { verse_key: '78:2', surah_number: 78, ayah_number: 2, juz_number: 30, page_number: 582, text_uthmani: 'عَنِ النَّبَإِ الْعَظِيمِ', translation_id: 'Tentang berita yang besar (hari kebangkitan),', audio_url_path: '078002.mp3' },
  { verse_key: '78:3', surah_number: 78, ayah_number: 3, juz_number: 30, page_number: 582, text_uthmani: 'الَّذِي هُمْ فِيهِ مُخْتَلِفُونَ', translation_id: 'yang dalam hal itu mereka berselisih.', audio_url_path: '078003.mp3' },
  { verse_key: '78:4', surah_number: 78, ayah_number: 4, juz_number: 30, page_number: 582, text_uthmani: 'كَلَّا سَيَعْلَمُونَ', translation_id: 'Tidak! Kelak mereka akan mengetahui,', audio_url_path: '078004.mp3' },
  { verse_key: '78:5', surah_number: 78, ayah_number: 5, juz_number: 30, page_number: 582, text_uthmani: 'ثُمَّ كَلَّا سَيَعْلَمُونَ', translation_id: 'sekali lagi tidak! Kelak mereka akan mengetahui.', audio_url_path: '078005.mp3' },
];

async function fetchVerifiedJson<T>(
  url: string,
  expectedSha256?: string,
): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const rawText = await res.text();
    if (expectedSha256 && !/^0+$/.test(expectedSha256)) {
      const ok = await verifyChecksum(rawText, expectedSha256);
      if (!ok) {
        console.warn(`Checksum mismatch for ${url}`);
        return null;
      }
    }
    return JSON.parse(rawText) as T;
  } catch {
    return null;
  }
}

export async function ensureDatabaseSeeded(): Promise<void> {
  const prefRow = await db.preferences.get('user_preferences');
  if (!prefRow) {
    await db.preferences.put({
      key: 'user_preferences',
      value: { ...DEFAULT_PREFERENCES, updated_at: nowUtcIso() },
    });
  }

  let checksums: Record<string, string> = {};
  try {
    const manifest = await fetchChecksumManifest('/data/checksums.json');
    checksums = manifest.files;
  } catch {
    checksums = {};
  }

  const cityCount = await db.cities.count();
  if (cityCount === 0) {
    const cities = await fetchVerifiedJson<City[]>('/data/cities.json', checksums['cities.json']);
    await db.cities.bulkPut(cities ?? SAMPLE_CITIES);
  }

  const surahCount = await db.surahs.count();
  if (surahCount === 0) {
    const [surahs, verses] = await Promise.all([
      fetchVerifiedJson<Surah[]>('/data/surahs.json', checksums['surahs.json']),
      fetchVerifiedJson<Verse[]>('/data/verses.json', checksums['verses.json']),
    ]);

    if (surahs && verses) {
      await db.surahs.bulkPut(surahs);
      await db.verses.bulkPut(verses);
    } else {
      await db.surahs.bulkPut(SAMPLE_SURAHS);
      const fallbackVerses: Verse[] = RAW_SAMPLE_VERSES.map((v) => ({
        ...v,
        text_normalized: normalizeArabic(v.text_uthmani),
        text_search_imla: toImlaSearchText(v.text_uthmani),
        word_count: countArabicWords(v.text_uthmani),
      }));
      await db.verses.bulkPut(fallbackVerses);
    }
  }

  const bookCount = await db.books.count();
  if (bookCount === 0) {
    const bookIndex = await fetchVerifiedJson<{ books: Book[] }>(
      '/data/books/index.json',
      checksums['books/index.json'],
    );
    if (bookIndex && Array.isArray(bookIndex.books) && bookIndex.books.length > 0) {
      await db.books.bulkPut(bookIndex.books);
    }
  }
}
