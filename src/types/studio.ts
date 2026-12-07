export type VisualTheme = 'dusk-glass' | 'blueprint-editorial';

export type WorkspaceView = 'upload' | 'images' | 'mode' | 'preview' | 'library';

export type TextModificationLevel = 'none' | 'low' | 'medium' | 'high';

export type SummaryStyle = 'prose' | 'outline' | 'exam';

export type ImageStrategy = 'keep-all' | 'ai-filter';

export type ReaderTheme = 'white' | 'sepia' | 'night';

export type LineHeightPreset = 1.3 | 1.5 | 1.8;

export type ImageSourceKind = 'pdf' | 'ai-chart' | 'ai-image' | 'user';

export interface ExtractedImage {
  id: string; // e.g., "img_01" or "img_gen_01"
  tag: string; // e.g., "[IMG_01]" or "[IMG_GEN_01]"
  pageNumber: number;
  x: number;
  y: number; // PDF bottom-up coordinate
  yRatio: number; // 0..1 bottom-up
  width: number;
  height: number;
  blob: Blob;
  objectUrl: string;
  base64: string;
  mimeType: 'image/png';
  selected: boolean;
  source?: ImageSourceKind;
  caption?: string;
  /** Added manually by the user from the EPUB preview editor (always kept). */
  userAdded?: boolean;
}

export type BlockType = 'h1' | 'h2' | 'p' | 'list-item' | 'blockquote' | 'image';

export interface DocumentBlock {
  id: string;
  type: BlockType;
  text: string;
  imageId?: string;
  pageNumber: number;
  fontSize?: number;
}

export interface Chapter {
  id: string;
  title: string;
  blocks: DocumentBlock[];
}

export interface PageBlockRange {
  pageNumber: number;
  startIndex: number;
  endIndex: number;
}

export interface ParsedPdfDocument {
  fileName: string;
  fileSize: number;
  totalPages: number;
  bodyFontSize: number;
  cleanedNoiseLines: number;
  wordCount: number;
  images: ExtractedImage[];
  blocks: DocumentBlock[];
  pageRanges: PageBlockRange[];
  /** Scanned pages (no text layer) whose text was read with OCR. */
  ocrPages?: number[];
  /** Scanned pages that could not be read (no OCR available): kept as images. */
  scannedPagesWithoutOcr?: number[];
}

export interface PdfProgressState {
  stage: 'idle' | 'loading' | 'images' | 'text' | 'cleaning' | 'done' | 'error';
  currentPage: number;
  totalPages: number;
  message: string;
  percent: number;
}

export interface ConversionConfig {
  textModification: TextModificationLevel;
  includeImages: boolean;
  includeCharts: boolean;
  createMissingImages: boolean;
  imageStrategy: ImageStrategy;
  targetPages: number;
  style: SummaryStyle;
}

export interface SummaryProgressState {
  status: 'idle' | 'running' | 'done' | 'error';
  currentChunk: number;
  totalChunks: number;
  message: string;
  error?: string;
}

export interface EpubMetadata {
  title: string;
  creator: string;
  language: string;
  studioTitle: string;
  /** Color assigned to the book (generated cover + library shelf). */
  bookColor: string;
}
