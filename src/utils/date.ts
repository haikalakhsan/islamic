/**
 * Mengembalikan string tanggal lokal (YYYY-MM-DD) berdasarkan zona waktu pengguna.
 */
export function getLocalDateString(date: Date = new Date(), timeZone?: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Menambahkan sejumlah hari ke string YYYY-MM-DD tanpa bug pergeseran UTC.
 */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Menghitung selisih hari (endDate - startDate) dalam bilangan bulat.
 */
export function diffDays(endDateStr: string, startDateStr: string): number {
  const [y1, m1, d1] = startDateStr.split('-').map(Number);
  const [y2, m2, d2] = endDateStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(0, Math.round((t2 - t1) / 86_400_000));
}

/**
 * Format objek Date menjadi jam lokal HH:mm.
 */
export function formatTimeHHMM(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(date)
    .replace('.', ':');
}
