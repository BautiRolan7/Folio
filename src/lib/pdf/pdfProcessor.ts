import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  DocumentBlock,
  ExtractedImage,
  PageBlockRange,
  ParsedPdfDocument,
  PdfProgressState,
} from '../../types/studio';

import {
  type PxRect,
  cropCanvas,
  detectPictureRegions,
  findSpreadGutter,
  ocrCanvas,
  releaseOcr,
} from './scanOcr';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type Matrix6 = [number, number, number, number, number, number];

function multiplyMatrix(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function getTransformedBounds(m: Matrix6): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  const corners: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [cx, cy] of corners) {
    const px = m[0] * cx + m[2] * cy + m[4];
    const py = m[1] * cx + m[3] * cy + m[5];
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.abs(maxX - minX),
    height: Math.abs(maxY - minY),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolvePdfObject(store: any, objId: string): Promise<any> {
  return new Promise((resolve) => {
    try {
      if (store.has(objId)) {
        resolve(store.get(objId));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 1500);

      store.get(objId, (obj: unknown) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(obj);
        }
      });
    } catch {
      resolve(null);
    }
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = reader.result as string;
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function pdfImageObjToPng(imgObj: any): Promise<{
  blob: Blob;
  width: number;
  height: number;
  base64: string;
} | null> {
  if (!imgObj) return null;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let width = 0;
  let height = 0;

  if (
    typeof ImageBitmap !== 'undefined' &&
    imgObj instanceof ImageBitmap
  ) {
    width = imgObj.width;
    height = imgObj.height;
    if (width < 12 || height < 12) return null;
    canvas.width = width;
    canvas.height = height;
    ctx.drawImage(imgObj, 0, 0);
  } else if (
    imgObj.bitmap &&
    typeof ImageBitmap !== 'undefined' &&
    imgObj.bitmap instanceof ImageBitmap
  ) {
    width = imgObj.bitmap.width;
    height = imgObj.bitmap.height;
    if (width < 12 || height < 12) return null;
    canvas.width = width;
    canvas.height = height;
    ctx.drawImage(imgObj.bitmap, 0, 0);
  } else if (
    imgObj instanceof HTMLCanvasElement ||
    imgObj instanceof HTMLImageElement
  ) {
    width = imgObj.width;
    height = imgObj.height;
    if (width < 12 || height < 12) return null;
    canvas.width = width;
    canvas.height = height;
    ctx.drawImage(imgObj, 0, 0);
  } else if (imgObj.data && imgObj.width && imgObj.height) {
    width = imgObj.width;
    height = imgObj.height;
    if (width < 12 || height < 12) return null;

    canvas.width = width;
    canvas.height = height;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const src = imgObj.data as Uint8Array | Uint8ClampedArray;
    const kind = imgObj.kind as number | undefined;

    if (kind === 1) {
      // GRAYSCALE_1BPP
      const rowBytes = Math.ceil(width / 8);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const byte = src[y * rowBytes + (x >> 3)];
          const bit = (byte >> (7 - (x & 7))) & 1;
          const v = bit ? 255 : 0;
          const idx = (y * width + x) * 4;
          rgba[idx] = v;
          rgba[idx + 1] = v;
          rgba[idx + 2] = v;
          rgba[idx + 3] = 255;
        }
      }
    } else if (kind === 2 || src.length === width * height * 3) {
      // RGB_24BPP
      for (let i = 0, j = 0; i < width * height; i++, j += 3) {
        const idx = i * 4;
        rgba[idx] = src[j];
        rgba[idx + 1] = src[j + 1];
        rgba[idx + 2] = src[j + 2];
        rgba[idx + 3] = 255;
      }
    } else if (src.length === width * height * 4) {
      // RGBA_32BPP
      rgba.set(src);
    } else if (src.length === width * height) {
      // 8-bit grayscale
      for (let i = 0; i < src.length; i++) {
        const idx = i * 4;
        const v = src[i];
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    } else {
      return null;
    }

    const imageData = new ImageData(rgba, width, height);
    ctx.putImageData(imageData, 0, 0);
  } else {
    return null;
  }

  // Skip solid-color decorative bars/lines (e.g. thin horizontal rules rendered as images)
  if (width < 20 || height < 20) return null;

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) return null;

  const base64 = await blobToBase64(blob);
  return { blob, width, height, base64 };
}

interface RawSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  fontName: string;
}

interface TextLine {
  pageNumber: number;
  text: string;
  x: number;
  y: number;
  yRatio: number;
  fontSize: number;
  isNoise?: boolean;
  /** Reading column within the page (0 = leftmost). Two-page spreads / multi-column layouts. */
  column: number;
}

/** Horizontal extent of a span; estimates it when the PDF reports no width (common in OCR layers). */
function spanRight(span: RawSpan): number {
  const w = span.width > 0 ? span.width : span.str.length * span.fontSize * 0.5;
  return span.x + w;
}

/**
 * Finds vertical gutters that split a page into reading columns: the gap between the two
 * pages of a scanned spread, or between text columns. Returns the x of each cut, ascending.
 * A gutter is a vertical strip in the middle band of the region that (almost) no text crosses,
 * with a substantial amount of text on both sides. Splits recursively (spread of 2-column pages).
 */
function detectColumnCuts(spans: RawSpan[], x0: number, x1: number, depth = 0): number[] {
  const width = x1 - x0;
  const textSpans = spans.filter((sp) => sp.str.trim().length > 0);
  if (depth > 2 || width < 120 || textSpans.length < 12) return [];

  const BIN = 2;
  const nBins = Math.max(1, Math.ceil(width / BIN));
  const crossing = new Array<number>(nBins).fill(0);
  for (const sp of textSpans) {
    const a = Math.max(0, Math.floor((sp.x - x0) / BIN));
    const b = Math.min(nBins - 1, Math.floor((spanRight(sp) - x0) / BIN));
    for (let i = a; i <= b; i++) crossing[i]++;
  }

  // Tolerate a few spans crossing the gutter (e.g. a centered title or running header).
  const tolerance = Math.max(1, Math.floor(textSpans.length * 0.03));
  const minGap = Math.max(8, width * 0.025);
  const lo = Math.floor((width * 0.2) / BIN);
  const hi = Math.ceil((width * 0.8) / BIN);

  let best: { start: number; end: number } | null = null;
  let runStart = -1;
  for (let i = lo; i <= hi + 1; i++) {
    const free = i <= hi && crossing[i] <= tolerance;
    if (free && runStart < 0) runStart = i;
    if (!free && runStart >= 0) {
      const run = { start: runStart, end: i - 1 };
      if (!best || run.end - run.start > best.end - best.start) best = run;
      runStart = -1;
    }
  }
  if (!best || (best.end - best.start + 1) * BIN < minGap) return [];

  const cut = x0 + ((best.start + best.end + 1) / 2) * BIN;
  const left = textSpans.filter((sp) => (sp.x + spanRight(sp)) / 2 < cut);
  const right = textSpans.filter((sp) => (sp.x + spanRight(sp)) / 2 >= cut);
  const chars = (list: RawSpan[]) => list.reduce((acc, sp) => acc + sp.str.trim().length, 0);
  const total = chars(textSpans);
  const distinctRows = (list: RawSpan[]) => new Set(list.map((sp) => Math.round(sp.y / 3))).size;
  if (
    chars(left) < total * 0.15 ||
    chars(right) < total * 0.15 ||
    distinctRows(left) < 4 ||
    distinctRows(right) < 4
  ) {
    return [];
  }

  return [
    ...detectColumnCuts(left, x0, cut, depth + 1),
    cut,
    ...detectColumnCuts(right, cut, x1, depth + 1),
  ];
}

function columnOf(x: number, cuts: number[]): number {
  let col = 0;
  while (col < cuts.length && x >= cuts[col]) col++;
  return col;
}

function groupSpansIntoLines(
  spans: RawSpan[],
  pageNumber: number,
  pageBottom: number,
  pageHeight: number,
  column = 0,
): TextLine[] {
  if (spans.length === 0) return [];

  // Sort top-to-bottom (descending Y), then left-to-right (ascending X)
  const sorted = [...spans].sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > Math.max(2, Math.min(a.fontSize, b.fontSize) * 0.45)) {
      return dy;
    }
    return a.x - b.x;
  });

  const lineGroups: RawSpan[][] = [];
  for (const span of sorted) {
    const lastGroup = lineGroups[lineGroups.length - 1];
    if (!lastGroup) {
      lineGroups.push([span]);
      continue;
    }
    const refY = lastGroup[0].y;
    const tol = Math.max(2.5, Math.max(lastGroup[0].fontSize, span.fontSize) * 0.45);
    if (Math.abs(span.y - refY) <= tol) {
      lastGroup.push(span);
    } else {
      lineGroups.push([span]);
    }
  }

  const lines: TextLine[] = [];
  for (const group of lineGroups) {
    group.sort((a, b) => a.x - b.x);

    let lineText = '';
    let prevEndX: number | null = null;
    let weightedFontSizeSum = 0;
    let charWeightSum = 0;

    for (const span of group) {
      const piece = span.str;
      if (!piece) continue;

      if (prevEndX !== null) {
        const gap = span.x - prevEndX;
        const needsSpace =
          gap > span.fontSize * 0.16 &&
          !lineText.endsWith(' ') &&
          !piece.startsWith(' ');
        if (needsSpace) {
          lineText += ' ';
        }
      }

      lineText += piece;
      prevEndX = span.x + Math.max(0, span.width);

      const cleanLen = piece.trim().length;
      if (cleanLen > 0) {
        weightedFontSizeSum += span.fontSize * cleanLen;
        charWeightSum += cleanLen;
      }
    }

    const trimmed = lineText.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;

    const avgFontSize = charWeightSum > 0 ? weightedFontSizeSum / charWeightSum : group[0].fontSize;
    const avgY = group.reduce((acc, s) => acc + s.y, 0) / group.length;
    const yRatio = pageHeight > 0 ? (avgY - pageBottom) / pageHeight : 0.5;

    lines.push({
      pageNumber,
      text: trimmed,
      x: group[0].x,
      y: avgY,
      yRatio,
      fontSize: avgFontSize,
      column,
    });
  }

  return lines;
}

function computeBodyFontSizeMode(allLines: TextLine[]): number {
  const buckets = new Map<number, number>();
  for (const line of allLines) {
    const rounded = Math.round(line.fontSize * 2) / 2;
    if (rounded <= 0) continue;
    buckets.set(rounded, (buckets.get(rounded) ?? 0) + line.text.length);
  }

  let bestSize = 11;
  let bestCount = -1;
  for (const [size, count] of buckets.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestSize = size;
    }
  }
  return bestSize;
}

function normalizeHeaderFooterText(text: string): string {
  return text
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isStandalonePageNumber(text: string): boolean {
  return /^([-–—•|\s]*(p[aá]g(ina)?\.?|page|p\.?)?\s*\d{1,4}(\s*[/deof]+\s*\d{1,4})?[-–—•|\s]*)$/i.test(
    text.trim(),
  );
}

function cleanAcademicNoise(allPagesLines: TextLine[][], totalPages: number): number {
  if (totalPages < 2) return 0;

  const topCounts = new Map<string, Set<number>>();
  const bottomCounts = new Map<string, Set<number>>();

  for (const pageLines of allPagesLines) {
    for (const line of pageLines) {
      const norm = normalizeHeaderFooterText(line.text);
      if (line.yRatio > 0.92) {
        if (!topCounts.has(norm)) topCounts.set(norm, new Set());
        topCounts.get(norm)!.add(line.pageNumber);
      } else if (line.yRatio < 0.08) {
        if (!bottomCounts.has(norm)) bottomCounts.set(norm, new Set());
        bottomCounts.get(norm)!.add(line.pageNumber);
      }
    }
  }

  let removedCount = 0;
  for (const pageLines of allPagesLines) {
    for (const line of pageLines) {
      const norm = normalizeHeaderFooterText(line.text);
      const inTop = line.yRatio > 0.92;
      const inBottom = line.yRatio < 0.08;
      if (!inTop && !inBottom) continue;

      const repeatedTop = inTop && (topCounts.get(norm)?.size ?? 0) >= 2;
      const repeatedBottom = inBottom && (bottomCounts.get(norm)?.size ?? 0) >= 2;
      const pageNumNoise = isStandalonePageNumber(line.text);

      if (repeatedTop || repeatedBottom || pageNumNoise) {
        line.isNoise = true;
        removedCount++;
      }
    }
  }

  return removedCount;
}

function computeNormalLineSpacing(allPagesLines: TextLine[][], bodyFontSize: number): number {
  const deltas: number[] = [];
  for (const pageLines of allPagesLines) {
    const clean = pageLines.filter((l) => !l.isNoise);
    for (let i = 1; i < clean.length; i++) {
      const prev = clean[i - 1];
      const curr = clean[i];
      if (
        Math.abs(prev.fontSize - bodyFontSize) <= bodyFontSize * 0.14 &&
        Math.abs(curr.fontSize - bodyFontSize) <= bodyFontSize * 0.14
      ) {
        const dy = prev.y - curr.y;
        if (dy > bodyFontSize * 0.7 && dy < bodyFontSize * 2.2) {
          deltas.push(dy);
        }
      }
    }
  }

  if (deltas.length === 0) return bodyFontSize * 1.28;
  deltas.sort((a, b) => a - b);
  return deltas[Math.floor(deltas.length * 0.45)];
}

function isListLine(text: string): boolean {
  return /^([•●▪◦▸‣\-*]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/.test(text);
}

function shouldDehyphenate(prevText: string, nextText: string): boolean {
  return (
    /[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]-$/.test(prevText) &&
    /^[a-zA-Záéíóúüñ]/.test(nextText)
  );
}

interface VectorBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  opCount: number;
}

function getPathBoundsFromConstructPath(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: any[],
  ctm: Matrix6,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const minMax = args?.[2];
  if (Array.isArray(minMax) && minMax.length === 4) {
    const [lx1, ly1, lx2, ly2] = minMax as [number, number, number, number];
    if (
      Number.isFinite(lx1) &&
      Number.isFinite(ly1) &&
      Number.isFinite(lx2) &&
      Number.isFinite(ly2)
    ) {
      const pts: Array<[number, number]> = [
        [lx1, ly1],
        [lx2, ly1],
        [lx1, ly2],
        [lx2, ly2],
      ];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [px, py] of pts) {
        const tx = ctm[0] * px + ctm[2] * py + ctm[4];
        const ty = ctm[1] * px + ctm[3] * py + ctm[5];
        if (tx < minX) minX = tx;
        if (ty < minY) minY = ty;
        if (tx > maxX) maxX = tx;
        if (ty > maxY) maxY = ty;
      }
      return { minX, minY, maxX, maxY };
    }
  }

  const coords = args?.[1];
  if (Array.isArray(coords) && coords.length >= 2) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let k = 0; k + 1 < coords.length; k += 2) {
      const px = Number(coords[k]);
      const py = Number(coords[k + 1]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      const tx = ctm[0] * px + ctm[2] * py + ctm[4];
      const ty = ctm[1] * px + ctm[3] * py + ctm[5];
      if (tx < minX) minX = tx;
      if (ty < minY) minY = ty;
      if (tx > maxX) maxX = tx;
      if (ty > maxY) maxY = ty;
    }
    if (Number.isFinite(minX)) {
      return { minX, minY, maxX, maxY };
    }
  }

  return null;
}

function clusterVectorBoxes(
  boxes: VectorBox[],
  padX = 24,
  padY = 20,
): VectorBox[] {
  const clusters: VectorBox[] = boxes.map((b) => ({ ...b }));
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const a = clusters[i];
        const b = clusters[j];
        const overlaps =
          a.minX - padX <= b.maxX + padX &&
          a.maxX + padX >= b.minX - padX &&
          a.minY - padY <= b.maxY + padY &&
          a.maxY + padY >= b.minY - padY;
        if (overlaps) {
          a.minX = Math.min(a.minX, b.minX);
          a.minY = Math.min(a.minY, b.minY);
          a.maxX = Math.max(a.maxX, b.maxX);
          a.maxY = Math.max(a.maxY, b.maxY);
          a.opCount += b.opCount;
          clusters.splice(j, 1);
          merged = true;
          break;
        }
      }
      if (merged) break;
    }
  }
  return clusters;
}

function boxesOverlapSignificantly(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
): boolean {
  const ix1 = Math.max(a.minX, b.minX);
  const iy1 = Math.max(a.minY, b.minY);
  const ix2 = Math.min(a.maxX, b.maxX);
  const iy2 = Math.min(a.maxY, b.maxY);
  if (ix2 <= ix1 || iy2 <= iy1) return false;
  const interArea = (ix2 - ix1) * (iy2 - iy1);
  const aArea = Math.max(1, (a.maxX - a.minX) * (a.maxY - a.minY));
  const bArea = Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY));
  return interArea / Math.min(aArea, bArea) > 0.55;
}

/** How pages are laid out in the PDF. */
export type PdfPageLayout = 'auto' | 'single' | 'double';

export interface ProcessPdfOptions {
  /**
   * 'double': every sheet holds two book pages side by side (read left page, then right).
   * 'single': one page per sheet. 'auto': decide per sheet (landscape scans are split).
   */
  layout?: PdfPageLayout;
}

/** Renders a PDF page to a canvas (longest side ≈ 2200px) for OCR / picture detection. */
async function renderPageCanvas(
  page: pdfjsLib.PDFPageProxy,
): Promise<{ canvas: HTMLCanvasElement; viewport: pdfjsLib.PageViewport } | null> {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(3, 2200 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { canvas, viewport };
}

async function canvasToPng(canvas: HTMLCanvasElement): Promise<{ blob: Blob; base64: string } | null> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) return null;
  return { blob, base64: await blobToBase64(blob) };
}

type ScanItem =
  | { kind: 'text'; type: DocumentBlock['type']; text: string }
  | { kind: 'img'; canvas: HTMLCanvasElement };

/**
 * Reads a scanned sheet locally: splits two-page spreads, OCRs each page and cuts out the
 * pictures (areas with ink that isn't text). Items come in reading order.
 */
async function readScannedSheet(canvas: HTMLCanvasElement, split: boolean): Promise<ScanItem[]> {
  const halves: HTMLCanvasElement[] = [];
  if (split) {
    const gutter = findSpreadGutter(canvas);
    halves.push(cropCanvas(canvas, { x: 0, y: 0, w: gutter, h: canvas.height }));
    halves.push(cropCanvas(canvas, { x: gutter, y: 0, w: canvas.width - gutter, h: canvas.height }));
  } else {
    halves.push(canvas);
  }

  const items: ScanItem[] = [];
  for (const half of halves) {
    const ocr = await ocrCanvas(half);
    const pictures = detectPictureRegions(half, ocr.wordBoxes);

    const heights = ocr.paragraphs.map((p) => p.lineHeight).sort((a, b) => a - b);
    const bodyH = heights.length ? heights[Math.floor(heights.length / 2)] : 0;

    const placed: Array<{ y: number; item: ScanItem }> = [];
    for (const para of ocr.paragraphs) {
      // Drop text read inside a picture (labels, textures) and lone page numbers.
      const insidePic = pictures.some(
        (pic) =>
          para.bbox.x >= pic.x - 4 &&
          para.bbox.y >= pic.y - 4 &&
          para.bbox.x + para.bbox.w <= pic.x + pic.w + 4 &&
          para.bbox.y + para.bbox.h <= pic.y + pic.h + 4,
      );
      if (insidePic || isStandalonePageNumber(para.text)) continue;
      const ratio = bodyH > 0 ? para.lineHeight / bodyH : 1;
      const short = para.text.length < 160;
      const type: DocumentBlock['type'] =
        short && ratio >= 1.7 ? 'h1' : short && ratio >= 1.3 ? 'h2' : isListLine(para.text) ? 'list-item' : 'p';
      placed.push({ y: para.bbox.y, item: { kind: 'text', type, text: para.text } });
    }
    for (const pic of pictures) {
      const pad = 6;
      const rect: PxRect = {
        x: Math.max(0, pic.x - pad),
        y: Math.max(0, pic.y - pad),
        w: Math.min(half.width - Math.max(0, pic.x - pad), pic.w + pad * 2),
        h: Math.min(half.height - Math.max(0, pic.y - pad), pic.h + pad * 2),
      };
      placed.push({ y: pic.y, item: { kind: 'img', canvas: cropCanvas(half, rect) } });
    }
    placed.sort((a, b) => a.y - b.y);
    items.push(...placed.map((p) => p.item));
  }
  return items;
}

export async function processPdfFile(
  file: File,
  onProgress: (progress: PdfProgressState) => void,
  options: ProcessPdfOptions = {},
): Promise<ParsedPdfDocument> {
  onProgress({
    stage: 'loading',
    currentPage: 0,
    totalPages: 0,
    message: 'Cargando documento PDF en memoria...',
    percent: 4,
  });

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;

  const images: ExtractedImage[] = [];
  const allPagesLines: TextLine[][] = [];
  const pageImagesMap = new Map<number, ExtractedImage[]>();

  let imageCounter = 0;
  const pageColumnCuts = new Map<number, number[]>();
  const pageScanItems = new Map<number, Array<{ kind: 'text'; type: DocumentBlock['type']; text: string } | { kind: 'img'; image: ExtractedImage }>>();
  const scannedPagesWithoutOcr: number[] = [];
  const layout = options.layout ?? 'auto';

  const makeImage = async (
    canvas: HTMLCanvasElement,
    pageNum: number,
    x: number,
    y: number,
    yRatio: number,
  ): Promise<ExtractedImage | null> => {
    const png = await canvasToPng(canvas);
    if (!png) return null;
    imageCounter++;
    const num = String(imageCounter).padStart(2, '0');
    return {
      id: `img_${num}`,
      tag: `[IMG_${num}]`,
      pageNumber: pageNum,
      x,
      y,
      yRatio,
      width: canvas.width,
      height: canvas.height,
      blob: png.blob,
      objectUrl: URL.createObjectURL(png.blob),
      base64: png.base64,
      mimeType: 'image/png',
      selected: true,
      source: 'pdf',
    };
  };

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    onProgress({
      stage: 'images',
      currentPage: pageNum,
      totalPages,
      message: `Extrayendo texto e imágenes de la página ${pageNum} de ${totalPages}...`,
      percent: Math.round(8 + (pageNum / totalPages) * 72),
    });

    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const viewBox = viewport.viewBox as [number, number, number, number];
    const pageBottom = viewBox[1];
    const pageWidth = viewBox[2] - viewBox[0];
    const pageHeight = viewBox[3] - viewBox[1];

    // 1. Extract raster images + detect vector chart/diagram regions via OperatorList
    const opList = await page.getOperatorList();
    const ctmStack: Matrix6[] = [];
    let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
    const pageImgs: ExtractedImage[] = [];
    const pageScanCandidates: ExtractedImage[] = [];
    const seenPositions = new Set<string>();
    const rasterBoxes: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
    const vectorPrimitives: VectorBox[] = [];

    const drawOps = new Set<number>([
      pdfjsLib.OPS.stroke,
      pdfjsLib.OPS.closeStroke,
      pdfjsLib.OPS.fill,
      pdfjsLib.OPS.eoFill,
      pdfjsLib.OPS.fillStroke,
      pdfjsLib.OPS.eoFillStroke,
      pdfjsLib.OPS.closeFillStroke,
      pdfjsLib.OPS.closeEOFillStroke,
    ]);

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === pdfjsLib.OPS.save) {
        ctmStack.push([...ctm] as Matrix6);
      } else if (fn === pdfjsLib.OPS.restore) {
        const popped = ctmStack.pop();
        if (popped) ctm = popped;
      } else if (fn === pdfjsLib.OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrix(ctm, args as Matrix6);
      } else if (fn === pdfjsLib.OPS.paintFormXObjectBegin) {
        ctmStack.push([...ctm] as Matrix6);
        if (Array.isArray(args) && Array.isArray(args[0]) && args[0].length >= 6) {
          ctm = multiplyMatrix(ctm, args[0] as Matrix6);
        }
      } else if (fn === pdfjsLib.OPS.paintFormXObjectEnd) {
        const popped = ctmStack.pop();
        if (popped) ctm = popped;
      } else if (
        fn === pdfjsLib.OPS.paintImageXObject ||
        fn === pdfjsLib.OPS.paintInlineImageXObject
      ) {
        const bounds = getTransformedBounds(ctm);
        // Ignore tiny decorative hairlines or offscreen artifacts
        if (bounds.width < 18 || bounds.height < 18) continue;
        // Scanned page (or two-page spread) painted as one big image: decide after reading the text layer.
        const coversPage = (bounds.width * bounds.height) / Math.max(1, pageWidth * pageHeight) >= 0.7;

        const posKey = `${Math.round(bounds.minX)}_${Math.round(bounds.minY)}_${Math.round(bounds.width)}_${Math.round(bounds.height)}`;
        if (seenPositions.has(posKey)) continue;
        seenPositions.add(posKey);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let imgObj: any = null;
        if (fn === pdfjsLib.OPS.paintImageXObject && typeof args?.[0] === 'string') {
          const objId = args[0] as string;
          const store = objId.startsWith('g_') ? page.commonObjs : page.objs;
          imgObj = await resolvePdfObject(store, objId);
        } else if (fn === pdfjsLib.OPS.paintInlineImageXObject && args?.[0]) {
          imgObj = args[0];
        }

        const converted = await pdfImageObjToPng(imgObj);
        if (!converted) continue;

        imageCounter++;
        const idStr = `img_${String(imageCounter).padStart(2, '0')}`;
        const tagStr = `[IMG_${String(imageCounter).padStart(2, '0')}]`;
        const anchorY = bounds.minY + bounds.height * 0.55;
        const yRatio = pageHeight > 0 ? (anchorY - pageBottom) / pageHeight : 0.5;

        const extracted: ExtractedImage = {
          id: idStr,
          tag: tagStr,
          pageNumber: pageNum,
          x: bounds.minX,
          y: anchorY,
          yRatio,
          width: converted.width,
          height: converted.height,
          blob: converted.blob,
          objectUrl: URL.createObjectURL(converted.blob),
          base64: converted.base64,
          mimeType: 'image/png',
          selected: true,
          source: 'pdf',
        };

        if (coversPage) {
          pageScanCandidates.push(extracted);
          continue;
        }

        images.push(extracted);
        pageImgs.push(extracted);
        rasterBoxes.push({
          minX: bounds.minX,
          minY: bounds.minY,
          maxX: bounds.maxX,
          maxY: bounds.maxY,
        });
      } else if (fn === pdfjsLib.OPS.constructPath && Array.isArray(args)) {
        const nextFn = opList.fnArray[i + 1];
        if (drawOps.has(nextFn)) {
          const pb = getPathBoundsFromConstructPath(args, ctm);
          if (pb) {
            const pw = pb.maxX - pb.minX;
            const ph = pb.maxY - pb.minY;
            const isFullPageBg = pw > pageWidth * 0.9 && ph > pageHeight * 0.9;
            if (!isFullPageBg && (pw >= 4 || ph >= 4)) {
              const segCount = Array.isArray(args[0]) ? Math.max(1, args[0].length) : 1;
              vectorPrimitives.push({ ...pb, opCount: segCount });
            }
          }
        }
      } else if (fn === pdfjsLib.OPS.paintImageMaskXObject) {
        const bounds = getTransformedBounds(ctm);
        if (bounds.width >= 14 && bounds.height >= 14) {
          vectorPrimitives.push({
            minX: bounds.minX,
            minY: bounds.minY,
            maxX: bounds.maxX,
            maxY: bounds.maxY,
            opCount: 2,
          });
        }
      }
    }

    // Crop clustered vector charts/diagrams (e.g., Excel/TikZ/Matplotlib plots or flowcharts)
    const vectorClusters = clusterVectorBoxes(vectorPrimitives).filter((cl) => {
      const cw = cl.maxX - cl.minX;
      const ch = cl.maxY - cl.minY;
      const isFullPage = cw > pageWidth * 0.88 && ch > pageHeight * 0.88;
      if (isFullPage || cw < 95 || ch < 60 || cl.opCount < 5) return false;
      return !rasterBoxes.some((rb) => boxesOverlapSignificantly(cl, rb));
    });

    if (vectorClusters.length > 0) {
      const scale = 2.0;
      const vp2 = page.getViewport({ scale });
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = Math.max(1, Math.floor(vp2.width));
      pageCanvas.height = Math.max(1, Math.floor(vp2.height));
      const pCtx = pageCanvas.getContext('2d');
      if (pCtx) {
        pCtx.fillStyle = '#FFFFFF';
        pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        await page.render({ canvasContext: pCtx, viewport: vp2 }).promise;

        for (const cl of vectorClusters) {
          const [px1, py1] = vp2.convertToViewportPoint(cl.minX - 10, cl.maxY + 10);
          const [px2, py2] = vp2.convertToViewportPoint(cl.maxX + 10, cl.minY - 10);
          const cx = Math.max(0, Math.floor(Math.min(px1, px2)));
          const cy = Math.max(0, Math.floor(Math.min(py1, py2)));
          const cw = Math.min(pageCanvas.width - cx, Math.ceil(Math.abs(px2 - px1)));
          const ch = Math.min(pageCanvas.height - cy, Math.ceil(Math.abs(py2 - py1)));
          if (cw < 40 || ch < 40) continue;

          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = cw;
          cropCanvas.height = ch;
          const cCtx = cropCanvas.getContext('2d');
          if (!cCtx) continue;
          cCtx.drawImage(pageCanvas, cx, cy, cw, ch, 0, 0, cw, ch);

          const blob = await new Promise<Blob | null>((resolve) =>
            cropCanvas.toBlob((b) => resolve(b), 'image/png'),
          );
          if (!blob) continue;

          imageCounter++;
          const idStr = `img_${String(imageCounter).padStart(2, '0')}`;
          const tagStr = `[IMG_${String(imageCounter).padStart(2, '0')}]`;
          const anchorY = cl.minY + (cl.maxY - cl.minY) * 0.55;
          const yRatio = pageHeight > 0 ? (anchorY - pageBottom) / pageHeight : 0.5;

          const extractedVec: ExtractedImage = {
            id: idStr,
            tag: tagStr,
            pageNumber: pageNum,
            x: cl.minX,
            y: anchorY,
            yRatio,
            width: cw,
            height: ch,
            blob,
            objectUrl: URL.createObjectURL(blob),
            base64: await blobToBase64(blob),
            mimeType: 'image/png',
            selected: true,
            source: 'pdf',
            caption: `Gráfico extraído del PDF (Pág. ${pageNum})`,
          };

          images.push(extractedVec);
          pageImgs.push(extractedVec);
        }
      }
    }

    pageImagesMap.set(pageNum, pageImgs);

    // 2. Extract geometric text spans
    const textContent = await page.getTextContent();
    const rawSpans: RawSpan[] = [];
    for (const item of textContent.items) {
      if (!('str' in item) || !item.str) continue;
      const tr = item.transform as number[];
      const fontSize = Math.hypot(tr[0], tr[1]) || Math.hypot(tr[2], tr[3]) || item.height || 11;
      rawSpans.push({
        str: item.str,
        x: tr[4],
        y: tr[5],
        width: item.width || 0,
        fontSize,
        fontName: item.fontName || '',
      });
    }

    // A full-page image is a scan.
    // - Without a text layer: read it locally (OCR) and cut out its real pictures.
    // - With a text layer (already OCR'd PDF): keep the text, cut out only the pictures.
    const textChars = rawSpans.reduce((acc, sp) => acc + sp.str.trim().length, 0);
    if (pageScanCandidates.length > 0) {
      let keepScans = false;
      onProgress({
        stage: 'text',
        currentPage: pageNum,
        totalPages,
        message:
          textChars < 20
            ? `Reconociendo el texto escaneado de la página ${pageNum} de ${totalPages}...`
            : `Buscando imágenes en la página escaneada ${pageNum} de ${totalPages}...`,
        percent: Math.round(8 + (pageNum / totalPages) * 72),
      });
      try {
        const rendered = await renderPageCanvas(page);
        if (!rendered) throw new Error('render');
        const { canvas, viewport } = rendered;
        const toPdf = (px: number, py: number) => viewport.convertToPdfPoint(px, py) as [number, number];

        if (textChars < 20) {
          const split =
            layout === 'double' || (layout === 'auto' && canvas.width > canvas.height * 1.15);
          const sheetItems = await readScannedSheet(canvas, split);
          const textLen = sheetItems.reduce((acc, it) => acc + (it.kind === 'text' ? it.text.length : 0), 0);
          if (textLen < 20 && !sheetItems.some((it) => it.kind === 'img')) {
            keepScans = true; // nothing readable and no distinct picture: keep the whole sheet
          } else {
            const out: Array<{ kind: 'text'; type: DocumentBlock['type']; text: string } | { kind: 'img'; image: ExtractedImage }> = [];
            for (const it of sheetItems) {
              if (it.kind === 'text') {
                out.push(it);
              } else {
                const img = await makeImage(it.canvas, pageNum, 0, 0, 0.5);
                if (img) {
                  images.push(img);
                  out.push({ kind: 'img', image: img });
                }
              }
            }
            pageScanItems.set(pageNum, out);
          }
        } else {
          // Text layer present: mask its words and keep only the pictures of the scan.
          const textBoxes: PxRect[] = rawSpans.map((sp) => {
            const [ax, ay] = viewport.convertToViewportPoint(sp.x, sp.y + sp.fontSize) as [number, number];
            const [bx, by] = viewport.convertToViewportPoint(spanRight(sp), sp.y - sp.fontSize * 0.25) as [number, number];
            return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
          });
          for (const pic of detectPictureRegions(canvas, textBoxes)) {
            const [pdfX, pdfTop] = toPdf(pic.x, pic.y);
            const [, pdfBottom] = toPdf(pic.x, pic.y + pic.h);
            const anchorY = pdfBottom + (pdfTop - pdfBottom) * 0.55;
            const img = await makeImage(
              cropCanvas(canvas, pic),
              pageNum,
              pdfX,
              anchorY,
              pageHeight > 0 ? (anchorY - pageBottom) / pageHeight : 0.5,
            );
            if (img) {
              images.push(img);
              pageImgs.push(img);
            }
          }
        }
      } catch {
        // OCR engine unavailable (e.g. offline on first use): keep the scan so nothing is lost.
        keepScans = true;
        if (textChars < 20) scannedPagesWithoutOcr.push(pageNum);
      }
      for (const scan of pageScanCandidates) {
        if (keepScans) {
          images.push(scan);
          pageImgs.push(scan);
        } else {
          URL.revokeObjectURL(scan.objectUrl);
        }
      }
    }

    // Two-page spreads / multi-column pages: read each column top-to-bottom, left to right.
    const pageLeft = viewBox[0];
    let cuts = detectColumnCuts(rawSpans, pageLeft, pageLeft + pageWidth);
    if (layout === 'double' && !cuts.some((c) => Math.abs(c - (pageLeft + pageWidth / 2)) < pageWidth * 0.12)) {
      cuts = [...cuts, pageLeft + pageWidth / 2].sort((a, b) => a - b);
    }
    pageColumnCuts.set(pageNum, cuts);
    const spansByColumn: RawSpan[][] = Array.from({ length: cuts.length + 1 }, () => []);
    for (const sp of rawSpans) {
      spansByColumn[columnOf((sp.x + spanRight(sp)) / 2, cuts)].push(sp);
    }
    const lines = spansByColumn.flatMap((colSpans, col) =>
      groupSpansIntoLines(colSpans, pageNum, pageBottom, pageHeight, col),
    );
    allPagesLines.push(lines);
  }

  void releaseOcr();

  onProgress({
    stage: 'cleaning',
    currentPage: totalPages,
    totalPages,
    message: 'Limpiando encabezados repetitivos y reconstruyendo párrafos...',
    percent: 88,
  });

  const flatLines = allPagesLines.flat();
  const bodyFontSize = computeBodyFontSizeMode(flatLines);
  const cleanedNoiseLines = cleanAcademicNoise(allPagesLines, totalPages);
  const normalLineSpacing = computeNormalLineSpacing(allPagesLines, bodyFontSize);

  const blocks: DocumentBlock[] = [];
  const pageRanges: PageBlockRange[] = [];
  let blockCounter = 0;

  type FlowItem =
    | { kind: 'line'; y: number; x: number; col: number; line: TextLine }
    | { kind: 'img'; y: number; x: number; col: number; image: ExtractedImage };

  for (let pageIdx = 0; pageIdx < allPagesLines.length; pageIdx++) {
    const pageNum = pageIdx + 1;
    const cleanLines = allPagesLines[pageIdx].filter((l) => !l.isNoise);
    const pageImgs = pageImagesMap.get(pageNum) ?? [];

    const cuts = pageColumnCuts.get(pageNum) ?? [];
    const flowItems: FlowItem[] = [
      ...cleanLines.map((line) => ({ kind: 'line' as const, y: line.y, x: line.x, col: line.column, line })),
      ...pageImgs.map((image) => ({
        kind: 'img' as const,
        y: image.y,
        x: image.x,
        col: columnOf(image.x + 4, cuts),
        image,
      })),
    ];

    // Column by column; inside each, top-to-bottom (Y descending), left-to-right (X ascending)
    flowItems.sort((a, b) => {
      if (a.col !== b.col) return a.col - b.col;
      const dy = b.y - a.y;
      if (Math.abs(dy) > 4) return dy;
      return a.x - b.x;
    });

    const startIndex = blocks.length;

    const scanItems = pageScanItems.get(pageNum);
    if (scanItems) {
      for (const it of scanItems) {
        blockCounter++;
        if (it.kind === 'img') {
          blocks.push({ id: `blk_${blockCounter}`, type: 'image', text: it.image.tag, imageId: it.image.id, pageNumber: pageNum });
          continue;
        }
        // Last text block of this sheet (skipping pictures in between)
        let prev: DocumentBlock | undefined;
        for (let k = blocks.length - 1; k >= startIndex; k--) {
          if (blocks[k].type !== 'image') {
            prev = blocks[k];
            break;
          }
        }
        // A sentence that runs from one page of the spread (or column) into the next
        if (
          it.type === 'p' &&
          prev &&
          prev.type === 'p' &&
          prev.pageNumber === pageNum &&
          !/[.!?:»"')\]]$/.test(prev.text.trim()) &&
          /^[a-záéíóúüñ,;(]/.test(it.text)
        ) {
          prev.text = shouldDehyphenate(prev.text, it.text)
            ? prev.text.slice(0, -1) + it.text
            : `${prev.text} ${it.text}`;
          continue;
        }
        blocks.push({ id: `blk_${blockCounter}`, type: it.type, text: it.text, pageNumber: pageNum });
      }
      pageRanges.push({ pageNumber: pageNum, startIndex, endIndex: blocks.length });
      continue;
    }

    let openBlock: DocumentBlock | null = null;
    let prevLineY: number | null = null;
    let prevLineFontSize: number | null = null;
    let prevColumn: number | null = null;

    const flushOpen = () => {
      if (openBlock && openBlock.text.trim()) {
        blocks.push(openBlock);
      }
      openBlock = null;
    };

    for (const item of flowItems) {
      if (item.kind === 'img') {
        flushOpen();
        blockCounter++;
        blocks.push({
          id: `blk_${blockCounter}`,
          type: 'image',
          text: item.image.tag,
          imageId: item.image.id,
          pageNumber: pageNum,
        });
        continue;
      }

      const { line } = item;
      const ratio = line.fontSize / bodyFontSize;
      const isShortEnoughForHeading = line.text.length < 220;
      const detectedType: DocumentBlock['type'] =
        ratio >= 1.35 && isShortEnoughForHeading && !isListLine(line.text)
          ? 'h1'
          : ratio >= 1.15 && isShortEnoughForHeading && !isListLine(line.text)
            ? 'h2'
            : isListLine(line.text)
              ? 'list-item'
              : 'p';

      const dy = prevLineY !== null ? prevLineY - line.y : Infinity;
      // Jumped to the next column/page of a spread: a sentence cut mid-way continues there.
      const columnChanged = prevColumn !== null && line.column !== prevColumn;
      const continuesAcrossColumn =
        columnChanged &&
        openBlock !== null &&
        (openBlock as DocumentBlock).type === 'p' &&
        !/[.!?:»"')\]]$/.test((openBlock as DocumentBlock).text.trim()) &&
        /^[a-záéíóúüñ,;(]/.test(line.text.trim());

      if (detectedType === 'h1' || detectedType === 'h2') {
        // Join consecutive lines of the same heading if tightly spaced
        if (
          openBlock &&
          openBlock.type === detectedType &&
          prevLineFontSize !== null &&
          Math.abs(prevLineFontSize - line.fontSize) < 1.5 &&
          dy <= line.fontSize * 1.6
        ) {
          openBlock.text = `${openBlock.text} ${line.text}`;
        } else {
          flushOpen();
          blockCounter++;
          openBlock = {
            id: `blk_${blockCounter}`,
            type: detectedType,
            text: line.text,
            pageNumber: pageNum,
            fontSize: line.fontSize,
          };
        }
      } else if (detectedType === 'list-item') {
        flushOpen();
        blockCounter++;
        openBlock = {
          id: `blk_${blockCounter}`,
          type: 'list-item',
          text: line.text,
          pageNumber: pageNum,
          fontSize: line.fontSize,
        };
      } else {
        // Normal paragraph line
        if (
          openBlock &&
          (openBlock.type === 'p' || openBlock.type === 'list-item') &&
          ((!columnChanged && dy <= normalLineSpacing * 1.4) || continuesAcrossColumn)
        ) {
          if (shouldDehyphenate(openBlock.text, line.text)) {
            openBlock.text = openBlock.text.slice(0, -1) + line.text;
          } else {
            openBlock.text = `${openBlock.text} ${line.text}`;
          }
        } else {
          flushOpen();
          blockCounter++;
          openBlock = {
            id: `blk_${blockCounter}`,
            type: 'p',
            text: line.text,
            pageNumber: pageNum,
            fontSize: line.fontSize,
          };
        }
      }

      prevLineY = line.y;
      prevLineFontSize = line.fontSize;
      prevColumn = line.column;
    }

    flushOpen();

    pageRanges.push({
      pageNumber: pageNum,
      startIndex,
      endIndex: blocks.length,
    });
  }

  // Merge paragraphs split across page boundaries when appropriate
  const mergedBlocks: DocumentBlock[] = [];
  for (const blk of blocks) {
    const prev = mergedBlocks[mergedBlocks.length - 1];
    if (
      prev &&
      prev.type === 'p' &&
      blk.type === 'p' &&
      blk.pageNumber === prev.pageNumber + 1 &&
      !/[.!?:»"')\]]$/.test(prev.text.trim()) &&
      /^[a-zA-Záéíóúüñ,(]/.test(blk.text.trim())
    ) {
      if (shouldDehyphenate(prev.text, blk.text)) {
        prev.text = prev.text.slice(0, -1) + blk.text;
      } else {
        prev.text = `${prev.text} ${blk.text}`;
      }
      continue;
    }
    mergedBlocks.push(blk);
  }

  // Recompute accurate pageRanges against mergedBlocks
  const finalPageRanges: PageBlockRange[] = [];
  for (let p = 1; p <= totalPages; p++) {
    let start = mergedBlocks.findIndex((b) => b.pageNumber === p);
    if (start === -1) {
      const prevEnd = finalPageRanges[finalPageRanges.length - 1]?.endIndex ?? 0;
      finalPageRanges.push({ pageNumber: p, startIndex: prevEnd, endIndex: prevEnd });
    } else {
      let end = start;
      while (end < mergedBlocks.length && mergedBlocks[end].pageNumber === p) {
        end++;
      }
      finalPageRanges.push({ pageNumber: p, startIndex: start, endIndex: end });
    }
  }

  const wordCount = mergedBlocks
    .filter((b) => b.type !== 'image')
    .reduce((acc, b) => acc + b.text.split(/\s+/).filter(Boolean).length, 0);

  onProgress({
    stage: 'done',
    currentPage: totalPages,
    totalPages,
    message: 'PDF analizado y estructurado con éxito.',
    percent: 100,
  });

  return {
    fileName: file.name,
    fileSize: file.size,
    totalPages,
    bodyFontSize: Number(bodyFontSize.toFixed(1)),
    cleanedNoiseLines,
    wordCount,
    images,
    blocks: mergedBlocks,
    pageRanges: finalPageRanges,
    ocrPages: [...pageScanItems.keys()],
    scannedPagesWithoutOcr,
  };
}
