/**
 * Local (in-browser) reading of scanned pages: OCR with tesseract.js + detection of the
 * pictures inside a scan. Nothing is sent to any server; tesseract only downloads its
 * Spanish language data once (cached by the browser).
 */
import type Tesseract from 'tesseract.js';

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OcrParagraph {
  text: string;
  bbox: PxRect;
  /** Average line height in px (to tell headings from body text). */
  lineHeight: number;
}

export interface OcrResult {
  paragraphs: OcrParagraph[];
  /** Boxes of recognized words (to mask text out when looking for pictures). */
  wordBoxes: PxRect[];
}

let workerPromise: Promise<Tesseract.Worker> | null = null;

async function getWorker(): Promise<Tesseract.Worker> {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('spa'));
    workerPromise.catch(() => {
      workerPromise = null; // allow a retry (e.g. language data failed to download)
    });
  }
  return workerPromise;
}

/** Frees the OCR engine (call when a document is done). */
export async function releaseOcr(): Promise<void> {
  if (!workerPromise) return;
  const pending = workerPromise;
  workerPromise = null;
  try {
    await (await pending).terminate();
  } catch {
    // ignore
  }
}

function rectOf(b: Tesseract.Bbox): PxRect {
  return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 };
}

/** Joins OCR lines of one paragraph, undoing end-of-line hyphenation. */
function joinLines(lines: string[]): string {
  let out = '';
  for (const raw of lines) {
    const line = raw.trim();
    // Skip empty lines and lone page numbers that tesseract glued to a paragraph
    if (!line || /^[-–—\s]*\d{1,4}[-–—\s]*$/.test(line)) continue;
    if (!out) {
      out = line;
    } else if (/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]-$/.test(out) && /^[a-záéíóúüñ]/.test(line)) {
      out = out.slice(0, -1) + line;
    } else {
      out = `${out} ${line}`;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

export async function ocrCanvas(canvas: HTMLCanvasElement): Promise<OcrResult> {
  const worker = await getWorker();
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });

  const paragraphs: OcrParagraph[] = [];
  const wordBoxes: PxRect[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      const lines = para.lines ?? [];
      for (const line of lines) {
        for (const word of line.words ?? []) {
          if (word.confidence >= 45 && word.text.trim()) wordBoxes.push(rectOf(word.bbox));
        }
      }
      if (para.confidence < 40) continue; // noise: specks, picture textures read as letters
      const text = joinLines(lines.map((l) => l.text));
      const letters = (text.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]/g) ?? []).length;
      if (letters < 2 || letters / Math.max(1, text.length) < 0.5) continue;
      const lineHeight =
        lines.length > 0
          ? lines.reduce((acc, l) => acc + (l.bbox.y1 - l.bbox.y0), 0) / lines.length
          : para.bbox.y1 - para.bbox.y0;
      paragraphs.push({ text, bbox: rectOf(para.bbox), lineHeight });
    }
  }
  return { paragraphs, wordBoxes };
}

/**
 * Finds photos/illustrations in a scanned page: areas with dense or colored "ink" that are
 * not covered by recognized text. Thin strips (scan borders, the gutter shadow) are ignored.
 */
export function detectPictureRegions(canvas: HTMLCanvasElement, textBoxes: PxRect[]): PxRect[] {
  const CELL_TARGET = 64; // cells along the longest side
  const cell = Math.max(4, Math.round(Math.max(canvas.width, canvas.height) / CELL_TARGET));
  const cols = Math.ceil(canvas.width / cell);
  const rows = Math.ceil(canvas.height / cell);

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

  // Text mask (dilated by one cell)
  const isText = new Uint8Array(cols * rows);
  for (const b of textBoxes) {
    const c0 = Math.max(0, Math.floor(b.x / cell) - 1);
    const c1 = Math.min(cols - 1, Math.floor((b.x + b.w) / cell) + 1);
    const r0 = Math.max(0, Math.floor(b.y / cell) - 1);
    const r1 = Math.min(rows - 1, Math.floor((b.y + b.h) / cell) + 1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) isText[r * cols + c] = 1;
  }

  // Paper tone: median luma, so yellowed or grey scans don't read as "ink" everywhere.
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4 * 16) {
    hist[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])]++;
  }
  const half = hist.reduce((a, b) => a + b, 0) / 2;
  let paper = 255;
  for (let v = 0, acc = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= half) {
      paper = v;
      break;
    }
  }
  const inkThreshold = Math.min(175, paper - 55);

  // Ink density / color per cell (sampled every 2px)
  const isPic = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isText[r * cols + c]) continue;
      let n = 0;
      let ink = 0;
      let colored = 0;
      const y1 = Math.min(canvas.height, (r + 1) * cell);
      const x1 = Math.min(canvas.width, (c + 1) * cell);
      for (let y = r * cell; y < y1; y += 2) {
        for (let x = c * cell; x < x1; x += 2) {
          const i = (y * canvas.width + x) * 4;
          const R = data[i];
          const G = data[i + 1];
          const B = data[i + 2];
          const max = Math.max(R, G, B);
          const min = Math.min(R, G, B);
          const luma = 0.299 * R + 0.587 * G + 0.114 * B;
          n++;
          if (luma < inkThreshold) ink++;
          if (max > 40 && (max - min) / max > 0.28) colored++;
        }
      }
      if (n > 0 && (ink / n > 0.3 || colored / n > 0.25)) isPic[r * cols + c] = 1;
    }
  }

  // Connected components
  const seen = new Uint8Array(cols * rows);
  const regions: PxRect[] = [];
  const minW = cols * 0.1;
  const minH = rows * 0.06;
  for (let start = 0; start < isPic.length; start++) {
    if (!isPic[start] || seen[start]) continue;
    const stack = [start];
    seen[start] = 1;
    let count = 0;
    let c0 = cols;
    let c1 = 0;
    let r0 = rows;
    let r1 = 0;
    while (stack.length) {
      const idx = stack.pop()!;
      count++;
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      c0 = Math.min(c0, c);
      c1 = Math.max(c1, c);
      r0 = Math.min(r0, r);
      r1 = Math.max(r1, r);
      const nb = [
        c > 0 ? idx - 1 : -1,
        c < cols - 1 ? idx + 1 : -1,
        r > 0 ? idx - cols : -1,
        r < rows - 1 ? idx + cols : -1,
      ];
      for (const j of nb) {
        if (j >= 0 && isPic[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    const bw = c1 - c0 + 1;
    const bh = r1 - r0 + 1;
    const fill = count / (bw * bh);
    if (bw < minW || bh < minH || fill < 0.35) continue;
    // Thin strips along the edges: scan borders / gutter shadow
    if (bw / bh > 8 || bh / bw > 8) continue;
    regions.push({ x: c0 * cell, y: r0 * cell, w: bw * cell, h: bh * cell });
  }

  // Merge overlapping regions
  const merged: PxRect[] = [];
  for (const reg of regions.sort((a, b) => b.w * b.h - a.w * a.h)) {
    const hit = merged.find(
      (m) => reg.x < m.x + m.w && reg.x + reg.w > m.x && reg.y < m.y + m.h && reg.y + reg.h > m.y,
    );
    if (hit) {
      const x0 = Math.min(hit.x, reg.x);
      const y0 = Math.min(hit.y, reg.y);
      hit.w = Math.max(hit.x + hit.w, reg.x + reg.w) - x0;
      hit.h = Math.max(hit.y + hit.h, reg.y + reg.h) - y0;
      hit.x = x0;
      hit.y = y0;
    } else {
      merged.push({ ...reg });
    }
  }
  return merged.map((m) => ({
    x: Math.max(0, m.x),
    y: Math.max(0, m.y),
    w: Math.min(canvas.width - m.x, m.w),
    h: Math.min(canvas.height - m.y, m.h),
  }));
}

/** Copies a region of a canvas into a new canvas. */
export function cropCanvas(src: HTMLCanvasElement, r: PxRect): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(r.w));
  out.height = Math.max(1, Math.round(r.h));
  out.getContext('2d')?.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, out.width, out.height);
  return out;
}

/**
 * Where to cut a two-page spread: the column with the least ink between 40% and 60% of the
 * width (the gutter), falling back to the middle.
 */
export function findSpreadGutter(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const mid = Math.round(canvas.width / 2);
  if (!ctx) return mid;
  const x0 = Math.round(canvas.width * 0.4);
  const x1 = Math.round(canvas.width * 0.6);
  const { data } = ctx.getImageData(x0, 0, x1 - x0, canvas.height);
  const w = x1 - x0;
  let best = mid;
  let bestInk = Infinity;
  for (let x = 0; x < w; x += 2) {
    let ink = 0;
    for (let y = 0; y < canvas.height; y += 3) {
      const i = (y * w + x) * 4;
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (luma < 140) ink++;
    }
    // Prefer positions near the middle on ties
    const score = ink + Math.abs(x0 + x - mid) * 0.002;
    if (score < bestInk) {
      bestInk = score;
      best = x0 + x;
    }
  }
  return best;
}
