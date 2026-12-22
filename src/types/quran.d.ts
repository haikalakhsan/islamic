export type RevelationPlace = 'makkah' | 'madinah';

export interface Surah {
  surah_number: number;
  name_arabic: string;
  name_simple: string;
  name_indonesian: string;
  revelation_place: RevelationPlace;
  verses_count: number;
  bismillah_pre: boolean;
}

export interface Verse {
  verse_key: string; // e.g., "78:1"
  surah_number: number;
  ayah_number: number;
  juz_number: number;
  page_number: number; // 1-604 (Mushaf Utsmani Madinah)
  text_uthmani: string; // Bersih dari Basmalah untuk ayat 1 selain Al-Fatihah
  text_normalized: string;
  translation_id: string;
  word_count: number;
  audio_url_path: string;
}

export interface City {
  id: string;
  name: string;
  region: string;
  country_code: string;
  lat: number;
  lng: number;
  timezone: string;
}
