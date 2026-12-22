/**
 * Normalisasi Teks Arab sesuai spesifikasi algoritma:
 * 1. Hapus harakat/diakritik vokal (U+064B-U+065F, U+0670)
 * 2. Hapus tanda waqaf/tajwid/ornamen Mushaf (U+06D6-U+06ED, tatweel U+0640)
 * 3. Seragamkan bentuk Alif & Hamzah -> ا
 * 4. Seragamkan Ya / Alif Maqshurah -> ي
 * 5. Seragamkan Ta Marbutah -> ه (untuk pencocokan rima akhir)
 * 6. Rapikan spasi ganda & trim
 */
export function normalizeArabic(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىي]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Mengambil 2 huruf terakhir dari teks yang telah dinormalisasi untuk pencocokan rima (fashilah).
 */
export function getArabicRhyme(normalizedText: string): string {
  const clean = normalizedText.replace(/[^\u0621-\u064A]/g, '');
  return clean.slice(-2);
}

/**
 * Verifikasi integritas checksum SHA-256 dataset lokal.
 */
export async function verifySha256(content: ArrayBuffer, expectedHex: string): Promise<boolean> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', content);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  return hashHex.toLowerCase() === expectedHex.toLowerCase();
}
