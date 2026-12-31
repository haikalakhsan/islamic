import { describe, expect, it } from 'vitest';
import {
  areRhymesEquivalent,
  countArabicWords,
  normalizeArabic,
  toImlaSearchText,
} from '../src/utils/arabic';
import { addDays, diffDays } from '../src/utils/date';
import { tokenizeIndonesianQuery } from '../src/utils/textId';

describe('normalizeArabic & padanan Imla’i', () => {
  it('menghapus harakat, waqaf, tatweel, dan menyeragamkan alif/hamzah/ya/ta marbutah', () => {
    expect(normalizeArabic('مَدْرَسَةٌ')).toBe('مدرسه');
    expect(normalizeArabic('مُؤْمِنُونَ')).toBe('مومنون');
    expect(normalizeArabic('إِيمَانٌ')).toBe('ايمان');
    expect(normalizeArabic('آخِرَةٍ')).toBe('اخره');
    expect(normalizeArabic('مُوسَىٰ')).toBe('موسي');
  });

  it('memetakan bentuk Utsmani ke ejaan Imla’i pada indeks pencarian', () => {
    expect(normalizeArabic('ٱلصَّلَوٰةِ')).toBe('الصلوه');
    expect(toImlaSearchText('ٱلصَّلَوٰةِ')).toBe(normalizeArabic('الصلاة'));
    expect(toImlaSearchText('ٱلْكِتَٰبُ')).toBe(normalizeArabic('الكتاب'));
  });

  it('menyetarakan rima mad aridh lissukun ين dan ون', () => {
    expect(areRhymesEquivalent('مُؤْمِنُونَ', 'مُسْلِمِينَ')).toBe(true);
    expect(areRhymesEquivalent('مَدْرَسَةٌ', 'مُسْلِمِينَ')).toBe(false);
  });

  it('menghitung jumlah kata Arab yang bersih dari harakat', () => {
    expect(countArabicWords('ٱلْحَمْدُ لِلَّهِ رَبِّ')).toBe(3);
  });
});

describe('tokenizeIndonesianQuery', () => {
  it('menyeragamkan variasi ejaan ibadah dan menghapus stop words', () => {
    expect(tokenizeIndonesianQuery('Apa saja syarat sah sholat dan berwudhu?')).toEqual([
      'syarat',
      'sah',
      'salat',
      'wudu',
    ]);
    expect(tokenizeIndonesianQuery('hukum qurban')).toEqual(['hukum', 'kurban']);
  });
});

describe('date utils', () => {
  it('aman terhadap perpindahan bulan dan tahun', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2027-01-05', '2026-12-31')).toBe(5);
  });
});
