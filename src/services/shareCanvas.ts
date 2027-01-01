import type { ReaderTheme } from '../types/preferences';

export interface QuoteCardPayload {
  textArabic: string;
  translationId: string;
  referenceLabel: string;
  theme?: ReaderTheme;
}

interface ThemePalette {
  bg: string;
  card: string;
  border: string;
  arabic: string;
  body: string;
  muted: string;
}

const PALETTES: Readonly<Record<ReaderTheme, ThemePalette>> = {
  light: {
    bg: '#F3F4F6',
    card: '#FFFFFF',
    border: '#D1D5DB',
    arabic: '#111827',
    body: '#374151',
    muted: '#6B7280',
  },
  sepia: {
    bg: '#EFE7D6',
    card: '#FBF6EC',
    border: '#D6C7A9',
    arabic: '#2D2418',
    body: '#4A3C2A',
    muted: '#74624B',
  },
  dark: {
    bg: '#0F172A',
    card: '#1E293B',
    border: '#334155',
    arabic: '#F8FAFC',
    body: '#CBD5E1',
    muted: '#94A3B8',
  },
};

export function formatShareText(payload: QuoteCardPayload): string {
  return [
    payload.textArabic.trim(),
    '',
    `"${payload.translationId.trim()}"`,
    `— ${payload.referenceLabel.trim()}`,
  ].join('\n');
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Menghasilkan kartu gambar PNG dari HTML5 Canvas.
 * Wajib menunggu document.fonts.ready agar font Arab lokal siap sebelum dirender.
 */
export async function renderQuoteCardToBlob(payload: QuoteCardPayload): Promise<Blob> {
  if ('fonts' in document) {
    await document.fonts.ready;
  }

  const palette = PALETTES[payload.theme ?? 'sepia'];
  const width = 1080;
  const paddingX = 96;
  const maxTextWidth = width - paddingX * 2;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Canvas 2D context tidak tersedia pada WebView ini');
  }

  mCtx.font = '56px "KFGQPC Uthmanic Script HAFS", "Amiri Quran", serif';
  const arabicLines = wrapTextLines(mCtx, payload.textArabic, maxTextWidth);

  mCtx.font = '32px system-ui, -apple-system, sans-serif';
  const translationLines = wrapTextLines(mCtx, `"${payload.translationId.trim()}"`, maxTextWidth);

  const arabicLineHeight = 112;
  const transLineHeight = 50;
  const height = Math.max(
    1080,
    240 + arabicLines.length * arabicLineHeight + 60 + translationLines.length * transLineHeight + 180,
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal membuat konteks rendering Canvas');
  }

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = palette.card;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 4;
  ctx.fillRect(48, 48, width - 96, height - 96);
  ctx.strokeRect(48, 48, width - 96, height - 96);

  let cursorY = 180;
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  ctx.fillStyle = palette.arabic;
  ctx.font = '56px "KFGQPC Uthmanic Script HAFS", "Amiri Quran", serif';
  for (const line of arabicLines) {
    ctx.fillText(line, width / 2, cursorY, maxTextWidth);
    cursorY += arabicLineHeight;
  }

  cursorY += 40;
  ctx.direction = 'ltr';
  ctx.fillStyle = palette.body;
  ctx.font = '32px system-ui, -apple-system, sans-serif';
  for (const line of translationLines) {
    ctx.fillText(line, width / 2, cursorY, maxTextWidth);
    cursorY += transLineHeight;
  }

  ctx.fillStyle = palette.muted;
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(`— ${payload.referenceLabel.trim()}`, width / 2, height - 110, maxTextWidth);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Gagal mengonversi Canvas ke PNG'));
      }
    }, 'image/png');
  });
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Fallback SVG bila ligatur Arab HTML5 Canvas terputus pada WebView Android tertentu.
 */
export function buildQuoteCardSvgFallback(payload: QuoteCardPayload): string {
  const palette = PALETTES[payload.theme ?? 'sepia'];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">
  <rect width="1080" height="1080" fill="${palette.bg}" />
  <rect x="48" y="48" width="984" height="984" fill="${palette.card}" stroke="${palette.border}" stroke-width="4" />
  <foreignObject x="96" y="120" width="888" height="820">
    <div xmlns="http://www.w3.org/1999/xhtml" style="display:flex;flex-direction:column;justify-content:center;align-items:center;height:100%;text-align:center;font-family:system-ui,sans-serif;">
      <p dir="rtl" style="font-family:'KFGQPC Uthmanic Script HAFS','Amiri Quran',serif;font-size:48px;line-height:2.1;color:${palette.arabic};margin:0 0 28px 0;">${escapeXml(payload.textArabic)}</p>
      <p style="font-size:28px;line-height:1.6;color:${palette.body};margin:0 0 28px 0;">&ldquo;${escapeXml(payload.translationId)}&rdquo;</p>
      <p style="font-size:24px;font-weight:600;color:${palette.muted};margin:0;">— ${escapeXml(payload.referenceLabel)}</p>
    </div>
  </foreignObject>
</svg>`;
}

export interface ShareQuoteCardInput {
  title: string;
  subtitle: string;
  textArabic: string;
  translation: string;
  theme?: ReaderTheme;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Membagikan kartu kutipan via Web Share API, unduh PNG, fallback SVG, atau salin teks.
 */
export async function shareQuoteCard(
  input: ShareQuoteCardInput,
): Promise<'shared' | 'downloaded' | 'copied' | 'cancelled'> {
  const payload: QuoteCardPayload = {
    textArabic: input.textArabic,
    translationId: input.translation,
    referenceLabel: `${input.title} (${input.subtitle})`,
    theme: input.theme ?? 'sepia',
  };

  let blob: Blob;
  try {
    blob = await renderQuoteCardToBlob(payload);
  } catch {
    try {
      const svg = buildQuoteCardSvgFallback(payload);
      triggerBlobDownload(new Blob([svg], { type: 'image/svg+xml' }), 'kutipan-hifz.svg');
      return 'downloaded';
    } catch {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(formatShareText(payload));
      }
      return 'copied';
    }
  }

  const file = new File([blob], 'kutipan-hifz.png', { type: 'image/png' });
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: input.title,
        text: formatShareText(payload),
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  triggerBlobDownload(blob, 'kutipan-hifz.png');
  return 'downloaded';
}