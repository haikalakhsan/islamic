const MS_PER_DAY = 86_400_000;

export function getLocalDateString(date: Date = new Date(), timezone?: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date); // YYYY-MM-DD
}

function parseDateOnlyUtc(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Format tanggal lokal tidak valid (harus YYYY-MM-DD): ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

export function addDays(dateStr: string, days: number): string {
  const utcMs = parseDateOnlyUtc(dateStr) + Math.trunc(days) * MS_PER_DAY;
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function diffDays(laterDateStr: string, earlierDateStr: string): number {
  return Math.round((parseDateOnlyUtc(laterDateStr) - parseDateOnlyUtc(earlierDateStr)) / MS_PER_DAY);
}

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

export function nowUtcIso(): string {
  return new Date().toISOString();
}
