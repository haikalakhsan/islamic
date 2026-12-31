export interface Surah {
  surah_number: number;
  name_arabic: string;
  name_simple: string;
  name_indonesian: string;
  revelation_place: 'makkah' | 'madinah';
  verses_count: number;
  bismillah_pre: boolean;
}

export interface Verse {
  verse_key: string;             // contoh: "78:1"
  surah_number: number;
  ayah_number: number;
  juz_number: number;
  page_number: number;           // 1..604
  text_uthmani: string;          // bersih dari Basmalah kecuali 1:1
  text_normalized: string;       // hasil normalizeArabic(text_uthmani)
  text_search_imla: string;      // padanan Imla'i tanpa harakat untuk FTS
  translation_id: string;        // bersih dari tag HTML footnote
  word_count: number;
  audio_url_path: string;
}
