const INDONESIAN_STOP_WORDS = new Set<string>([
  'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'pada', 'adalah', 'itu', 'ini',
  'dengan', 'atau', 'juga', 'serta', 'oleh', 'akan', 'tentang', 'dalam', 'sebagai',
  'apa', 'saja', 'apakah', 'bagaimana', 'siapa', 'kapan', 'dimana', 'mengapa',
  'kenapa', 'mana', 'bila', 'jika', 'maka', 'agar', 'supaya', 'bahwa', 'sebutkan',
  'jelaskan', 'tolong', 'mohon', 'ada', 'sudah', 'telah', 'sedang', 'lagi',
  'bisa', 'dapat', 'nya', 'kah', 'lah',
]);

const ISLAMIC_SPELLING_CANONICAL: Readonly<Record<string, string>> = {
  sholat: 'salat',
  shalat: 'salat',
  solat: 'salat',
  salat: 'salat',
  wudhu: 'wudu',
  wudlu: 'wudu',
  wudu: 'wudu',
  berwudhu: 'wudu',
  berwudu: 'wudu',
  qurban: 'kurban',
  kurban: 'kurban',
  berkurban: 'kurban',
  berqurban: 'kurban',
  dzikir: 'zikir',
  dhikir: 'zikir',
  zikir: 'zikir',
  ramadhan: 'ramadan',
  ramadan: 'ramadan',
  dzuhur: 'zuhur',
  dhuhur: 'zuhur',
  zuhur: 'zuhur',
  ashar: 'asar',
  asar: 'asar',
  magrib: 'maghrib',
  maghrib: 'maghrib',
  isha: 'isya',
  isya: 'isya',
  alquran: 'quran',
  quran: 'quran',
  shadaqah: 'sedekah',
  sadaqah: 'sedekah',
  sedekah: 'sedekah',
  hadits: 'hadis',
  hadith: 'hadis',
  hadis: 'hadis',
  aqidah: 'akidah',
  akidah: 'akidah',
  fiqih: 'fikih',
  fiqh: 'fikih',
  fikih: 'fikih',
  sunnah: 'sunah',
  sunah: 'sunah',
  tayammum: 'tayamum',
  tayamum: 'tayamum',
  niyat: 'niat',
};

export function canonicalizeIndonesianToken(token: string): string {
  const cleaned = token
    .toLowerCase()
    .replace(/al-qur'?an/g, 'quran')
    .replace(/[^a-z0-9]/g, '');
  if (!cleaned) return '';
  return ISLAMIC_SPELLING_CANONICAL[cleaned] ?? cleaned;
}

export function normalizeIndonesianText(text: string): string {
  if (!text.trim()) return '';
  return text
    .toLowerCase()
    .replace(/al-qur'?an/g, 'quran')
    .replace(/qur'?an/g, 'quran')
    .replace(/do'?a/g, 'doa')
    .split(/[\s,.;:!?()[\]{}"/\\]+/)
    .map(canonicalizeIndonesianToken)
    .filter(Boolean)
    .join(' ');
}

export function tokenizeIndonesianQuery(query: string, removeStopWords = true): string[] {
  const normalized = normalizeIndonesianText(query);
  if (!normalized) return [];
  const tokens = normalized.split(' ').filter((t) => t.length >= 2);
  if (!removeStopWords) return tokens;
  const filtered = tokens.filter((t) => !INDONESIAN_STOP_WORDS.has(t));
  return filtered.length > 0 ? filtered : tokens;
}
