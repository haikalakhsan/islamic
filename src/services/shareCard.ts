export interface ShareQuoteInput {
  title: string;
  subtitle: string;
  textArabic: string;
  translation: string;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export async function createQuoteCardBlob(input: ShareQuoteInput): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak didukung di perangkat ini.');

  const grad = ctx.createLinearGradient(0, 0, 1080, 1080);
  grad.addColorStop(0, '#064e3b');
  grad.addColorStop(1, '#022c22');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1080);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, 984, 984);

  ctx.fillStyle = '#a7f3d0';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(input.title, 540, 130);

  ctx.fillStyle = '#d1fae5';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillText(input.subtitle, 540, 172);

  ctx.direction = 'rtl';
  ctx.fillStyle = '#ffffff';
  ctx.font = '48px "KFGQPC Uthmanic Script HAFS", "Amiri Quran", serif';
  const arabicLines = wrapLines(ctx, input.textArabic, 880, 5);
  let y = 320;
  for (const line of arabicLines) {
    ctx.fillText(line, 540, y);
    y += 90;
  }

  ctx.direction = 'ltr';
  ctx.fillStyle = '#ecfdf5';
  ctx.font = '30px system-ui, sans-serif';
  const transLines = wrapLines(ctx, `"${input.translation}"`, 860, 6);
  y = Math.max(y + 40, 620);
  for (const line of transLines) {
    ctx.fillText(line, 540, y);
    y += 48;
  }

  ctx.fillStyle = '#6ee7b7';
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillText('Hifz & Kitab Offline · Bagikan dengan Rujukan', 540, 985);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal membuat gambar kartu.'));
    }, 'image/png');
  });
}

export function buildShareText(input: ShareQuoteInput): string {
  return `${input.title} (${input.subtitle})\n\n${input.textArabic}\n\n"${input.translation}"`;
}

export async function shareQuoteCard(input: ShareQuoteInput): Promise<'shared' | 'downloaded'> {
  const text = buildShareText(input);
  const blob = await createQuoteCardBlob(input);
  const fileName = `${input.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ title: input.title, text, files: [file] });
    return 'shared';
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);

  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text).catch(() => undefined);
  }
  return 'downloaded';
}

export function openWhatsAppShare(input: ShareQuoteInput): void {
  const url = `https://wa.me/?text=${encodeURIComponent(buildShareText(input))}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}