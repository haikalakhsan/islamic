const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670]/g;
const ARABIC_WAQAF_TATWEEL_RE = /[\u06D6-\u06ED\u0640]/g;
const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

/**
 * Pemetaan kata umum Utsmani (tanpa superscript alif) ke padanan ejaan Imla'i
 * yang sudah dinormalisasi. Hanya dipakai untuk indeks pencarian FTS,
 * BUKAN untuk mengubah teks Arab asli yang ditampilkan.
 */
const UTSMANI_TO_IMLA_MAP: Readonly<Record<string, string>> = {
  الرحمن: 'الرحمان',
  رحمن: 'رحمان',
  الكتب: 'الكتاب',
  كتب: 'كتاب',
  ملك: 'مالك',
  الصلوه: 'الصلاه',
  صلوه: 'صلاه',
  الزكوه: 'الزكاه',
  زكوه: 'زكاه',
  الحيوه: 'الحياه',
  حيوه: 'حياه',
  السموت: 'السماوات',
  سموت: 'سماوات',
  العلمين: 'العالمين',
  ذلك: 'ذالك',
  هذا: 'هاذا',
};

export interface NormalizeArabicOptions {
  stripStandaloneHamza?: boolean;
}

/**
 * Normalisasi teks Arab untuk pencarian ketat, deduplikasi opsi,
 * deteksi ayat berulang, dan rima akhir (fashilah).
 */
export function normalizeArabic(
  text: string,
  options: NormalizeArabicOptions = {},
): string {
  let out = text
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(ARABIC_WAQAF_TATWEEL_RE, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627') // أ إ آ ٱ -> ا
    .replace(/\u0624/g, '\u0648')                     // ؤ -> و
    .replace(/\u0626/g, '\u064A')                     // ئ -> ي
    .replace(/\u0649/g, '\u064A')                     // ى -> ي
    .replace(/\u0629/g, '\u0647');                    // ة -> ه

  if (options.stripStandaloneHamza) {
    out = out.replace(/\u0621/g, '');
  }

  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Membentuk representasi pencarian ejaan Imla'i terpisah dari text_normalized.
 */
export function toImlaSearchText(text: string): string {
  const normalized = normalizeArabic(text);
  if (!normalized) return '';
  return normalized
    .split(' ')
    .map((token) => UTSMANI_TO_IMLA_MAP[token] ?? token)
    .join(' ');
}

export function isArabicText(text: string): boolean {
  return ARABIC_CHAR_RE.test(text);
}

export function countArabicWords(text: string): number {
  const normalized = normalizeArabic(text);
  if (!normalized) return 0;
  return normalized.split(' ').filter(Boolean).length;
}

export function getRhymeSuffix(text: string): string {
  const normalized = normalizeArabic(text, { stripStandaloneHamza: true }).replace(/\s+/g, '');
  return normalized.slice(-2);
}

/**
 * Membandingkan rima akhir (fashilah); akhiran mad aridh lissukun "ين" dan "ون"
 * diperlakukan setara.
 */
export function areRhymesEquivalent(textA: string, textB: string): boolean {
  const suffixA = getRhymeSuffix(textA);
  const suffixB = getRhymeSuffix(textB);
  if (!suffixA || !suffixB) return false;
  if (suffixA === suffixB) return true;
  const madPair = new Set(['ين', 'ون']);
  return madPair.has(suffixA) && madPair.has(suffixB);
}
