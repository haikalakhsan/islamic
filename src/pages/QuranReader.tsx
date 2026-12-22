import { useState } from 'react';
import { Eye, EyeOff, Volume2 } from 'lucide-react';
import { useQuran } from '../hooks/useQuran';
import { getHeatmapClass } from '../services/srsEngine';

export function QuranReader() {
  const [selectedSurah, setSelectedSurah] = useState<number>(78);
  const [isHifzBlur, setIsHifzBlur] = useState<boolean>(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());

  const { surahs, verses, progressMap } = useQuran(selectedSurah);
  const currentSurah = surahs.find((s) => s.surah_number === selectedSurah);

  const toggleReveal = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between gap-2">
        <select
          value={selectedSurah}
          onChange={(e) => {
            setSelectedSurah(Number(e.target.value));
            setRevealedKeys(new Set());
          }}
          className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
        >
          {surahs.map((s) => (
            <option key={s.surah_number} value={s.surah_number}>
              {s.surah_number}. {s.name_simple} ({s.name_indonesian})
            </option>
          ))}
        </select>
        <button
          onClick={() => setIsHifzBlur((b) => !b)}
          className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
            isHifzBlur ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-800'
          }`}
        >
          {isHifzBlur ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          Hifz
        </button>
      </div>

      {/* Header Basmalah terpisah dari teks ayat 1 untuk seluruh surat selain Al-Fatihah (1) dan At-Taubah (9) */}
      {currentSurah?.bismillah_pre && (
        <div
          dir="rtl"
          className="font-quran py-4 text-center text-2xl leading-[2.2] text-slate-900"
        >
          بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
        </div>
      )}

      <div className="space-y-3">
        {verses.map((v) => {
          const prog = progressMap.get(v.verse_key);
          const blurred = isHifzBlur && !revealedKeys.has(v.verse_key);

          return (
            <div
              key={v.verse_key}
              onClick={() => isHifzBlur && toggleReveal(v.verse_key)}
              className={`rounded-2xl border p-4 transition ${getHeatmapClass(prog)} ${
                isHifzBlur ? 'cursor-pointer' : ''
              }`}
            >
              <div className="mb-2 flex items-center justify-between text-xs opacity-70">
                <span>
                  {v.verse_key} · Hal {v.page_number} · Juz {v.juz_number}
                </span>
                <Volume2 className="h-4 w-4" />
              </div>
              <p
                dir="rtl"
                className={`font-quran text-right text-2xl leading-[2.2] ${
                  blurred ? 'select-none blur-md' : ''
                }`}
              >
                {v.text_uthmani}
              </p>
              <p className="mt-2 text-xs text-slate-600">{v.translation_id}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
