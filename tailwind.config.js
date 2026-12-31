/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        quran: ['"KFGQPC Uthmanic Script HAFS"', '"Amiri Quran"', 'serif'],
      },
      colors: {
        reader: {
          light: { bg: '#F8FAFC', card: '#FFFFFF', text: '#0F172A', muted: '#475569' },
          sepia: { bg: '#EFE7D6', card: '#FBF6EC', text: '#2D2418', muted: '#5C4D3A' },
          dark: { bg: '#0F172A', card: '#1E293B', text: '#F8FAFC', muted: '#CBD5E1' },
        },
      },
    },
  },
  plugins: [],
};
