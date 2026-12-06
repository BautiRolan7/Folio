/**
 * Cover helpers: Kindle-friendly JPEG covers (1600×2560, ratio 1:1.6).
 */

export const COVER_W = 1600;
export const COVER_H = 2560;

export interface CoverImage {
  blob: Blob;
  objectUrl: string;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('No se pudo generar la portada.'))),
      'image/jpeg',
      quality,
    ),
  );
}

/** Relative luminance → readable text color for a background. */
export function readableTextColor(hex: string): string {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return '#FFFFFF';
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = parseInt(h, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? '#111111' : '#FFFFFF';
}

/**
 * Crops/scales a user image to fill a 1600×2560 portrait cover (center crop).
 */
export async function prepareCoverFromFile(file: File): Promise<CoverImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('El archivo seleccionado no es una imagen.');
  }
  const srcUrl = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen de portada.'));
      el.src = srcUrl;
    });
  } finally {
    URL.revokeObjectURL(srcUrl);
  }

  const canvas = document.createElement('canvas');
  canvas.width = COVER_W;
  canvas.height = COVER_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar la portada.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, COVER_W, COVER_H);

  const iw = img.naturalWidth || COVER_W;
  const ih = img.naturalHeight || COVER_H;
  const scale = Math.max(COVER_W / iw, COVER_H / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (COVER_W - dw) / 2, (COVER_H - dh) / 2, dw, dh);

  const blob = await canvasToJpeg(canvas);
  return { blob, objectUrl: URL.createObjectURL(blob) };
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Generates a typographic cover from the book color when no image was uploaded. */
export async function renderColorCover(
  title: string,
  author: string,
  color: string,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = COVER_W;
  canvas.height = COVER_H;
  const ctx = canvas.getContext('2d')!;
  const fg = readableTextColor(color);

  ctx.fillStyle = color;
  ctx.fillRect(0, 0, COVER_W, COVER_H);

  // Subtle spine shading
  const grad = ctx.createLinearGradient(0, 0, COVER_W, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.18)');
  grad.addColorStop(0.06, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.12, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, COVER_W, COVER_H);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // Title
  let size = 150;
  let lines: string[] = [];
  do {
    ctx.font = `600 ${size}px Georgia, "Times New Roman", serif`;
    lines = wrapLines(ctx, (title || 'Apunte de Estudio').toUpperCase(), COVER_W * 0.78);
    size -= 10;
  } while (lines.length > 6 && size > 70);
  const lh = size * 1.25;
  let y = COVER_H * 0.38 - ((lines.length - 1) * lh) / 2;
  for (const line of lines) {
    ctx.fillText(line, COVER_W / 2, y);
    y += lh;
  }

  // Rule
  ctx.globalAlpha = 0.7;
  ctx.fillRect(COVER_W / 2 - 80, y + 30, 160, 5);
  ctx.globalAlpha = 1;

  // Author
  if (author.trim()) {
    ctx.font = `400 64px Georgia, "Times New Roman", serif`;
    ctx.fillText(author.trim(), COVER_W / 2, COVER_H * 0.86);
  }

  return canvasToJpeg(canvas);
}
