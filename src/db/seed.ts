import { db } from './schema';
import type { UserPreferences } from '../types/srs';
import type { Surah, Verse, City } from '../types/quran';
import type { Book, BookContent } from '../types/library';
import { normalizeArabic, verifySha256 } from '../utils/arabic';

export const DEFAULT_PREFERENCES: UserPreferences = {
  calc_method: 'KEMENAG_RI',
  timezone: 'Asia/Jakarta',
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
  hifz_scope_juz: [30],
  daily_new_limit: 5,
  daily_target_questions: 5,
  micro_quiz_enabled: true,
  micro_quiz_prayers: ['fajr', 'maghrib'],
  micro_quiz_offset_minutes: 10,
  is_pause_mode: false,
  active_pause_session_id: null,
  pause_started_date: null,
  theme: 'light',
  arabic_font_scale: 1,
  ai_provider: null,
  ai_api_key: null,
  onboarding_completed: false,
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

const RAW_SAMPLE_VERSES: Omit<Verse, 'text_normalized' | 'word_count'>[] = [
  { verse_key: '1:1', surah_number: 1, ayah_number: 1, juz_number: 1, page_number: 1, text_uthmani: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', translation_id: 'Dengan nama Allah Yang Maha Pengasih, Maha Penyayang.', audio_url_path: '001001.mp3' },
  { verse_key: '78:1', surah_number: 78, ayah_number: 1, juz_number: 30, page_number: 582, text_uthmani: 'عَمَّ يَتَسَاءَلُونَ', translation_id: 'Tentang apakah mereka saling bertanya-tanya?', audio_url_path: '078001.mp3' },
  { verse_key: '78:2', surah_number: 78, ayah_number: 2, juz_number: 30, page_number: 582, text_uthmani: 'عَنِ النَّبَإِ الْعَظِيمِ', translation_id: 'Tentang berita yang besar (hari kebangkitan),', audio_url_path: '078002.mp3' },
  { verse_key: '78:3', surah_number: 78, ayah_number: 3, juz_number: 30, page_number: 582, text_uthmani: 'الَّذِي هُمْ فِيهِ مُخْتَلِفُونَ', translation_id: 'yang dalam hal itu mereka berselisih.', audio_url_path: '078003.mp3' },
  { verse_key: '78:4', surah_number: 78, ayah_number: 4, juz_number: 30, page_number: 582, text_uthmani: 'كَلَّا سَيَعْلَمُونَ', translation_id: 'Tidak! Kelak mereka akan mengetahui,', audio_url_path: '078004.mp3' },
  { verse_key: '78:5', surah_number: 78, ayah_number: 5, juz_number: 30, page_number: 582, text_uthmani: 'ثُمَّ كَلَّا سَيَعْلَمُونَ', translation_id: 'sekali lagi tidak! Kelak mereka akan mengetahui.', audio_url_path: '078005.mp3' },
];

const SAMPLE_BOOKS: Book[] = [
  {
    book_id: 'arbain-nawawi',
    title: "Al-Arba'in An-Nawawiyah",
    author: 'Imam Yahya bin Syaraf An-Nawawi',
    category: 'hadits',
    description: 'Kumpulan hadits pokok ajaran Islam tentang niat, iman, dan akhlak.',
    cover_color: '#0369a1',
    total_pages: 2,
    is_downloaded: 1,
    source_label: 'Sampel Awal (Domain Publik)',
    last_opened_at: null,
  },
  {
    book_id: 'ihya-ulumiddin',
    title: "Ihya' Ulumiddin",
    author: 'Imam Abu Hamid Al-Ghazali',
    category: 'tasawuf',
    description: 'Karya klasik tentang penyucian jiwa, ibadah, dan mengingat kematian.',
    cover_color: '#0f766e',
    total_pages: 2,
    is_downloaded: 1,
    source_label: 'Sampel Awal (Domain Publik)',
    last_opened_at: null,
  },
  {
    book_id: 'fathul-qarib',
    title: 'Fathul Qarib Al-Mujib',
    author: 'Ibnu Qasim Al-Ghazi',
    category: 'fiqih',
    description: "Ringkasan fiqih mazhab Syafi'i mencakup thaharah, sholat, hingga muamalah.",
    cover_color: '#047857',
    total_pages: 1,
    is_downloaded: 0,
    source_label: 'Sampel Awal (Domain Publik)',
    last_opened_at: null,
  },
];

const RAW_SAMPLE_BOOK_CONTENTS: Omit<BookContent, 'id' | 'text_normalized'>[] = [
  {
    book_id: 'arbain-nawawi',
    page_number: 1,
    chapter_title: 'Hadits 1: Niat',
    text_arabic: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى',
    translation_id: 'Sesungguhnya setiap amal tergantung pada niatnya, dan setiap orang akan mendapatkan sesuai apa yang ia niatkan.',
  },
  {
    book_id: 'arbain-nawawi',
    page_number: 2,
    chapter_title: 'Hadits 2: Iman, Islam & Ihsan',
    text_arabic: 'أَنْ تَعْبُدَ اللَّهَ كَأَنَّكَ تَرَاهُ فَإِنْ لَمْ تَكُنْ تَرَاهُ فَإِنَّهُ يَرَاكَ',
    translation_id: 'Ihsan adalah engkau beribadah kepada Allah seakan-akan melihat-Nya; jika engkau tidak melihat-Nya, maka sesungguhnya Dia melihatmu.',
  },
  {
    book_id: 'ihya-ulumiddin',
    page_number: 1,
    chapter_title: 'Kitab Dzikrul Maut: Mengingat Kematian',
    text_arabic: 'اعْلَمْ أَنَّ الْمَوْتَ مَهْبِطٌ عَظِيمٌ وَأَنَّ الْإِنْسَانَ غَافِلٌ عَنْهُ',
    translation_id: 'Ketahuilah bahwa kematian adalah peristiwa besar, sementara banyak manusia lalai mengingatnya; mengingat kematian melembutkan hati dan memperbaiki amal.',
  },
  {
    book_id: 'ihya-ulumiddin',
    page_number: 2,
    chapter_title: 'Kitab Dzikrul Maut: Persiapan Amal',
    text_arabic: 'فَمَنْ أَكْثَرَ مِنْ ذِكْرِ الْمَوْتِ أُكْرِمَ بِثَلَاثَةِ أَشْيَاءَ',
    translation_id: 'Barang siapa banyak mengingat kematian, ia akan dimuliakan dengan segera bertaubat, hati yang qanaah (merasa cukup), dan semangat beribadah.',
  },
];

async function loadChecksumsManifest(): Promise<Record<string, string> | null> {
  try {
    const res = await fetch('/data/checksums.json');
    if (!res.ok) return null;
    const raw: unknown = await res.json();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;

    const map: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string') {
        map[k] = v;
      }
    }
    return map;
  } catch {
    return null;
  }
}

function findExpectedChecksum(
  checksums: Record<string, string> | null,
  url: string
): string | null {
  if (!checksums) return null;
  const noLeadingSlash = url.replace(/^\/+/, '');
  const baseName = url.split('/').pop() ?? url;
  return checksums[url] ?? checksums[noLeadingSlash] ?? checksums[baseName] ?? null;
}

async function fetchVerifiedJson<T>(
  url: string,
  checksums: Record<string, string> | null
): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;

    const buffer = await res.arrayBuffer();
    const expectedHash = findExpectedChecksum(checksums, url);
    if (expectedHash) {
      const valid = await verifySha256(buffer, expectedHash);
      if (!valid) {
        console.warn(`Checksum SHA-256 tidak cocok untuk ${url}; dataset dilewati.`);
        return null;
      }
    }

    const decoded = new TextDecoder('utf-8').decode(buffer);
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}

function normalizeBookContents(bookId: string, rows: Partial<BookContent>[]): BookContent[] {
  return rows
    .filter((row): row is Partial<BookContent> & { text_arabic: string } => typeof row.text_arabic === 'string')
    .map((row, idx) => ({
      book_id: row.book_id ?? bookId,
      page_number: typeof row.page_number === 'number' && row.page_number > 0 ? row.page_number : idx + 1,
      chapter_title: row.chapter_title ?? `Bagian ${idx + 1}`,
      text_arabic: row.text_arabic,
      text_normalized:
        typeof row.text_normalized === 'string' && row.text_normalized.trim().length > 0
          ? row.text_normalized
          : normalizeArabic(row.text_arabic),
      translation_id: row.translation_id ?? '',
    }));
}

function buildSampleVerses(): Verse[] {
  return RAW_SAMPLE_VERSES.map((v) => ({
    ...v,
    text_normalized: normalizeArabic(v.text_uthmani),
    word_count: v.text_uthmani.trim().split(/\s+/).length,
  }));
}

export async function ensureDatabaseSeeded(): Promise<void> {
  const prefRow = await db.preferences.get('user_preferences');
  if (!prefRow) {
    await db.preferences.put({ key: 'user_preferences', value: DEFAULT_PREFERENCES });
  } else {
    const existing = prefRow.value as Partial<UserPreferences>;
    const merged: UserPreferences = {
      ...DEFAULT_PREFERENCES,
      ...existing,
      prayer_adjustments: {
        ...DEFAULT_PREFERENCES.prayer_adjustments,
        ...(existing.prayer_adjustments ?? {}),
      },
    };
    await db.preferences.put({ key: 'user_preferences', value: merged });
  }

  const checksums = await loadChecksumsManifest();

  const cityCount = await db.cities.count();
  if (cityCount === 0) {
    const cities = await fetchVerifiedJson<City[]>('/data/cities.json', checksums);
    await db.cities.bulkPut(cities && cities.length > 0 ? cities : SAMPLE_CITIES);
  }

  const surahCount = await db.surahs.count();
  if (surahCount === 0) {
    const [surahs, verses] = await Promise.all([
      fetchVerifiedJson<Surah[]>('/data/surahs.json', checksums),
      fetchVerifiedJson<Verse[]>('/data/verses.json', checksums),
    ]);

    if (surahs && surahs.length > 0 && verses && verses.length > 0) {
      await db.surahs.bulkPut(surahs);
      await db.verses.bulkPut(verses);
    } else {
      await db.surahs.bulkPut(SAMPLE_SURAHS);
      await db.verses.bulkPut(buildSampleVerses());
    }
  }

  const bookCount = await db.books.count();
  if (bookCount === 0) {
    const catalog = await fetchVerifiedJson<Book[]>('/data/books.json', checksums);
    if (catalog && catalog.length > 0) {
      await db.books.bulkPut(catalog);

      for (const book of catalog) {
        if (book.is_downloaded !== 1) continue;
        const existingRows = await db.book_contents.where('book_id').equals(book.book_id).count();
        if (existingRows > 0) continue;

        const bookRows = await fetchVerifiedJson<Partial<BookContent>[]>(
          `/data/books/${book.book_id}.json`,
          checksums
        );
        if (bookRows && bookRows.length > 0) {
          await db.book_contents.bulkAdd(normalizeBookContents(book.book_id, bookRows));
        } else {
          await db.books.update(book.book_id, { is_downloaded: 0 });
        }
      }
    } else {
      await db.books.bulkPut(SAMPLE_BOOKS);
      await db.book_contents.bulkAdd(
        RAW_SAMPLE_BOOK_CONTENTS.map((c) => ({
          ...c,
          text_normalized: normalizeArabic(c.text_arabic),
        }))
      );
    }
  }
}