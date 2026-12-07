import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiKeyModal } from './components/ApiKeyModal';
import { ConversionModeView } from './components/ConversionModeView';
import { EpubPreviewView } from './components/EpubPreviewView';
import { ImageSelectorView } from './components/ImageSelectorView';
import { type StepInfo, StepTimeline } from './components/StepTimeline';
import { SidebarNav } from './components/SidebarNav';
import { UploadWorkspaceView } from './components/UploadWorkspaceView';
import {
  DEFAULT_GEMINI_MODEL,
  generateVisualForSelection,
  processDocumentWithConfig,
  rewriteMarkdownWithInstruction,
} from './lib/ai/geminiSummarizer';
import { buildChaptersFromBlocks, countChapterWords } from './lib/document/chapterBuilder';
import { markdownToReplacementBlocks, serializeBlocksToMarkdown } from './lib/document/agentEdit';
import { createUserImageFromFile, nextImageIndex } from './lib/document/userImage';
import { generateEpub3Blob } from './lib/epub/epubGenerator';
import { type CoverImage, prepareCoverFromFile, renderColorCover } from './lib/epub/cover';
import { type LibraryBook, newLibraryId, saveLibraryBook } from './lib/library/libraryStore';
import { importEpub } from './lib/epub/epubImporter';
import { LibraryView } from './components/LibraryView';
import { type PdfPageLayout, processPdfFile } from './lib/pdf/pdfProcessor';
import type { IllustrationStyleId } from './lib/ai/illustrationStyles';
import type {
  Chapter,
  ConversionConfig,
  DocumentBlock,
  EpubMetadata,
  ExtractedImage,
  ParsedPdfDocument,
  PdfProgressState,
  SummaryProgressState,
  VisualTheme,
  WorkspaceView,
} from './types/studio';

const LS_API_KEY = 'folio_gemini_api_key';
const LS_GEMINI_MODEL = 'folio_gemini_model';
const LS_STUDIO_TITLE = 'folio_studio_title';

function cleanTitleFromFilename(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifyFilename(title: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'apunte-estudio';
}

/** Flattens edited chapters back into a block stream (h1 per chapter). */
function flattenChaptersToBlocks(chapters: Chapter[]): DocumentBlock[] {
  const out: DocumentBlock[] = [];
  for (const ch of chapters) {
    out.push({
      id: `${ch.id}_title`,
      type: 'h1',
      text: ch.title,
      pageNumber: ch.blocks[0]?.pageNumber ?? 1,
    });
    out.push(...ch.blocks);
  }
  return out;
}

/** Revokes object URLs that are no longer used by the next image list. */
function revokeUnusedUrls(prev: ExtractedImage[], next: ExtractedImage[]) {
  const stillUsed = new Set(next.map((i) => i.objectUrl));
  for (const img of prev) {
    if (!stillUsed.has(img.objectUrl)) URL.revokeObjectURL(img.objectUrl);
  }
}

export type AddVisualRequest = {
  chapterId: string;
  afterBlockId: string;
  kind: 'chart' | 'image' | 'upload';
  selectedText: string;
  contextText?: string;
  file?: File;
  caption?: string;
  /** Visual style for AI illustrations. */
  style?: IllustrationStyleId;
};

export type AgentScope = 'selection' | 'chapter' | 'document';

export type AgentEditRequest = {
  scope: AgentScope;
  instruction: string;
  chapterId?: string;
  startBlockId?: string;
  endBlockId?: string;
  selectedText?: string;
};

const IMAGE_REMOVAL_RE = /(quit|elimin|sac|borr|remov)\w*[^.]*(imagen|imágenes|figura|gráfico|grafico|ilustraci)/i;

export function App() {
  // Single visual theme: smoked glass with white borders/text
  const theme: VisualTheme = 'dusk-glass';
  const studioTitle = localStorage.getItem(LS_STUDIO_TITLE) || 'FOLIO // EPUB Studio';

  const [pdfLayout, setPdfLayout] = useState<PdfPageLayout>(() => {
    const saved = localStorage.getItem('folio.pdfLayout');
    return saved === 'single' || saved === 'double' ? saved : 'auto';
  });
  const lastPdfFileRef = useRef<File | null>(null);
  const [apiKey, setApiKey] = useState<string>(() => {
    return localStorage.getItem(LS_API_KEY) || '';
  });
  const [geminiModel, setGeminiModel] = useState<string>(() => {
    return localStorage.getItem(LS_GEMINI_MODEL) || DEFAULT_GEMINI_MODEL;
  });
  const [apiModalOpen, setApiModalOpen] = useState(false);

  const [activeView, setActiveView] = useState<WorkspaceView>('upload');

  // PDF state
  const [parsedPdf, setParsedPdf] = useState<ParsedPdfDocument | null>(null);
  const [pdfProgress, setPdfProgress] = useState<PdfProgressState>({
    stage: 'idle',
    currentPage: 0,
    totalPages: 0,
    message: '',
    percent: 0,
  });
  const [pdfError, setPdfError] = useState<string | null>(null);

  // Unified Conversion Config
  const [conversionConfig, setConversionConfig] = useState<ConversionConfig>({
    textModification: 'none',
    includeImages: true,
    includeCharts: false,
    createMissingImages: true,
    imageStrategy: 'keep-all',
    targetPages: 10,
    style: 'prose',
  });
  const [summaryProgress, setSummaryProgress] = useState<SummaryProgressState>({
    status: 'idle',
    currentChunk: 0,
    totalChunks: 0,
    message: '',
  });
  const aiAbortRef = useRef<AbortController | null>(null);

  // Processed output state
  const [processedBlocks, setProcessedBlocks] = useState<DocumentBlock[] | null>(
    null,
  );
  const [generatedImages, setGeneratedImages] = useState<ExtractedImage[]>([]);
  const [modeConfigured, setModeConfigured] = useState(false);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [metadata, setMetadata] = useState<EpubMetadata>({
    title: 'Apunte de Estudio',
    creator: 'FOLIO // EPUB Studio',
    language: 'es',
    studioTitle,
    bookColor: '#2E5296',
  });
  const [coverImage, setCoverImage] = useState<CoverImage | null>(null);
  const libraryIdRef = useRef<string>(newLibraryId());
  const libraryCreatedRef = useRef<number>(Date.now());
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [isSavingLibrary, setIsSavingLibrary] = useState(false);
  const [libraryStatus, setLibraryStatus] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [epubGenerated, setEpubGenerated] = useState(false);

  // Revoke PDF object URLs that are no longer referenced.
  // (Toggling selection creates new objects that reuse the same URLs, so only
  // URLs absent from the new list may be revoked — otherwise previews break.)
  const parsedPdfRef = useRef<ParsedPdfDocument | null>(null);
  useEffect(() => {
    const prev = parsedPdfRef.current;
    if (prev && prev !== parsedPdf) {
      revokeUnusedUrls(prev.images, parsedPdf?.images ?? []);
    }
    parsedPdfRef.current = parsedPdf;
  }, [parsedPdf]);

  const genImagesRef = useRef<ExtractedImage[]>([]);
  useEffect(() => {
    const prev = genImagesRef.current;
    if (prev !== generatedImages) {
      revokeUnusedUrls(prev, generatedImages);
    }
    genImagesRef.current = generatedImages;
  }, [generatedImages]);

  // Undo history for edits made in the EPUB preview
  const historyRef = useRef<Chapter[][]>([]);
  const redoRef = useRef<Chapter[][]>([]);
  const [historySize, setHistorySize] = useState(0);
  const [redoSize, setRedoSize] = useState(0);

  const allImages = useMemo(
    () => [...(parsedPdf?.images ?? []), ...generatedImages],
    [parsedPdf, generatedImages],
  );

  const selectedPdfImageIds = useMemo(() => {
    if (!parsedPdf) return new Set<string>();
    return new Set(parsedPdf.images.filter((i) => i.selected).map((i) => i.id));
  }, [parsedPdf]);

  const rebuildChaptersWithImages = useCallback(
    (
      blocks: DocumentBlock[],
      pdfImgs: ExtractedImage[],
      genImgs: ExtractedImage[],
      includeImages: boolean,
      includeCharts: boolean,
      title: string,
    ) => {
      const allowed = new Set<string>();
      if (includeImages) {
        for (const img of pdfImgs) {
          if (img.selected) allowed.add(img.id);
        }
      }
      for (const g of genImgs) {
        if (!g.selected) continue;
        if (g.userAdded) allowed.add(g.id);
        else if (g.source === 'ai-chart' && includeCharts) allowed.add(g.id);
        else if (g.source === 'ai-image' && includeImages) allowed.add(g.id);
        else if (!g.source && includeImages) allowed.add(g.id);
      }
      setChapters(buildChaptersFromBlocks(blocks, allowed, title));
    },
    [],
  );

  const handleSaveApiKey = useCallback((nextKey: string, nextModel: string) => {
    setApiKey(nextKey);
    if (nextKey) {
      localStorage.setItem(LS_API_KEY, nextKey);
    } else {
      localStorage.removeItem(LS_API_KEY);
    }
    const cleanModel = nextModel.trim() || DEFAULT_GEMINI_MODEL;
    setGeminiModel(cleanModel);
    localStorage.setItem(LS_GEMINI_MODEL, cleanModel);
  }, []);

  const clearHistory = () => {
    historyRef.current = [];
    redoRef.current = [];
    setHistorySize(0);
    setRedoSize(0);
  };

  const handlePdfSelected = async (file: File, layout: PdfPageLayout = pdfLayout) => {
    lastPdfFileRef.current = file;
    clearHistory();
    libraryIdRef.current = newLibraryId();
    libraryCreatedRef.current = Date.now();
    setLibraryStatus(null);
    setCoverImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
    setPdfError(null);
    setProcessedBlocks(null);
    setGeneratedImages([]);
    setModeConfigured(false);
    setChapters([]);
    setEpubGenerated(false);
    setSummaryProgress({
      status: 'idle',
      currentChunk: 0,
      totalChunks: 0,
      message: '',
    });

    try {
      const result = await processPdfFile(file, setPdfProgress, { layout });
      setParsedPdf(result);

      const cleanTitle = cleanTitleFromFilename(file.name);
      const docTitle = cleanTitle || 'Apunte de Estudio';
      setMetadata((prev) => ({
        ...prev,
        title: docTitle,
      }));

      // Initialize reasonable default targetPages based on source word count
      const equivPages = Math.max(1, Math.min(60, Math.round(result.wordCount / 280)));
      setConversionConfig((prev) => ({
        ...prev,
        targetPages: Math.max(1, Math.round(equivPages * 0.5)),
      }));

      const allowed = new Set(result.images.map((i) => i.id));
      setChapters(buildChaptersFromBlocks(result.blocks, allowed, docTitle));
      setActiveView(result.images.length > 0 ? 'images' : 'mode');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo PDF.';
      setPdfError(msg);
      setPdfProgress({
        stage: 'error',
        currentPage: 0,
        totalPages: 0,
        message: msg,
        percent: 0,
      });
    }
  };

  const handleReset = () => {
    aiAbortRef.current?.abort();
    clearHistory();
    setParsedPdf(null);
    setProcessedBlocks(null);
    setGeneratedImages([]);
    setModeConfigured(false);
    setChapters([]);
    setEpubGenerated(false);
    setPdfError(null);
    setPdfProgress({
      stage: 'idle',
      currentPage: 0,
      totalPages: 0,
      message: '',
      percent: 0,
    });
    setActiveView('upload');
  };

  const handleToggleImage = (id: string) => {
    if (!parsedPdf) return;
    let nextPdfImgs = parsedPdf.images;
    let nextGenImgs = generatedImages;

    if (parsedPdf.images.some((i) => i.id === id)) {
      nextPdfImgs = parsedPdf.images.map((img) =>
        img.id === id ? { ...img, selected: !img.selected } : img,
      );
      setParsedPdf({ ...parsedPdf, images: nextPdfImgs });
    } else {
      nextGenImgs = generatedImages.map((img) =>
        img.id === id ? { ...img, selected: !img.selected } : img,
      );
      setGeneratedImages(nextGenImgs);
    }

    rebuildChaptersWithImages(
      processedBlocks ?? parsedPdf.blocks,
      nextPdfImgs,
      nextGenImgs,
      conversionConfig.includeImages,
      conversionConfig.includeCharts,
      metadata.title,
    );
  };

  const handleSelectAllImages = (selected: boolean) => {
    if (!parsedPdf) return;
    const nextPdfImgs = parsedPdf.images.map((img) => ({ ...img, selected }));
    const nextGenImgs = generatedImages.map((img) => ({ ...img, selected }));
    setParsedPdf({ ...parsedPdf, images: nextPdfImgs });
    setGeneratedImages(nextGenImgs);

    rebuildChaptersWithImages(
      processedBlocks ?? parsedPdf.blocks,
      nextPdfImgs,
      nextGenImgs,
      conversionConfig.includeImages,
      conversionConfig.includeCharts,
      metadata.title,
    );
  };

  const handleExecuteConversion = async () => {
    if (!parsedPdf) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    try {
      const result = await processDocumentWithConfig({
        apiKey,
        model: geminiModel,
        doc: parsedPdf,
        selectedImageIds: selectedPdfImageIds,
        config: conversionConfig,
        onProgress: setSummaryProgress,
        signal: controller.signal,
      });

      clearHistory();
      setProcessedBlocks(result.blocks);
      setGeneratedImages(result.generatedImages);
      setModeConfigured(true);

      rebuildChaptersWithImages(
        result.blocks,
        parsedPdf.images,
        result.generatedImages,
        conversionConfig.includeImages,
        conversionConfig.includeCharts,
        metadata.title,
      );
      setActiveView('preview');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setSummaryProgress({
          status: 'idle',
          currentChunk: 0,
          totalChunks: 0,
          message: '',
        });
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Error inesperado al procesar el documento.';
      setSummaryProgress({
        status: 'error',
        currentChunk: 0,
        totalChunks: 0,
        message: 'Falló la generación.',
        error: message,
      });
    }
  };

  const handleCancelConversion = () => {
    aiAbortRef.current?.abort();
  };

  /**
   * Applies an edit to the chapters, records it for undo and keeps
   * processedBlocks in sync so later image toggles don't discard the edits.
   */
  const chaptersRef = useRef<Chapter[]>(chapters);
  chaptersRef.current = chapters;

  const commitChapters = (next: Chapter[]) => {
    historyRef.current = [...historyRef.current.slice(-99), chaptersRef.current];
    redoRef.current = [];
    chaptersRef.current = next;
    setHistorySize(historyRef.current.length);
    setRedoSize(0);
    setChapters(next);
    setProcessedBlocks(flattenChaptersToBlocks(next));
  };

  const restoreChapters = (next: Chapter[]) => {
    chaptersRef.current = next;
    setChapters(next);
    setProcessedBlocks(flattenChaptersToBlocks(next));
    setHistorySize(historyRef.current.length);
    setRedoSize(redoRef.current.length);
  };

  const handleUndo = () => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    redoRef.current.push(chaptersRef.current);
    restoreChapters(prev);
  };

  const handleRedo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(chaptersRef.current);
    restoreChapters(next);
  };

  const updateChapterBlocks = (
    chapterId: string,
    fn: (blocks: DocumentBlock[]) => DocumentBlock[],
  ) => {
    commitChapters(
      chaptersRef.current.map((ch) =>
        ch.id === chapterId ? { ...ch, blocks: fn(ch.blocks) } : ch,
      ),
    );
  };

  const handleRenameChapter = (chapterId: string, newTitle: string) => {
    const ch = chapters.find((c) => c.id === chapterId);
    if (!ch || ch.title === newTitle) return;
    commitChapters(
      chapters.map((c) => (c.id === chapterId ? { ...c, title: newTitle } : c)),
    );
  };

  const handleUpdateBlockText = (chapterId: string, blockId: string, text: string) => {
    const blk = chapters
      .find((c) => c.id === chapterId)
      ?.blocks.find((b) => b.id === blockId);
    if (!blk || blk.text === text) return;
    if (!text.trim()) {
      updateChapterBlocks(chapterId, (blocks) => blocks.filter((b) => b.id !== blockId));
      return;
    }
    updateChapterBlocks(chapterId, (blocks) =>
      blocks.map((b) => (b.id === blockId ? { ...b, text } : b)),
    );
  };

  const handleDeleteBlock = (chapterId: string, blockId: string) => {
    updateChapterBlocks(chapterId, (blocks) => blocks.filter((b) => b.id !== blockId));
  };

  const handleMoveBlock = (chapterId: string, blockId: string, dir: -1 | 1) => {
    updateChapterBlocks(chapterId, (blocks) => {
      const idx = blocks.findIndex((b) => b.id === blockId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= blocks.length) return blocks;
      const next = [...blocks];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleUpdateImageCaption = (imageId: string, caption: string) => {
    const clean = caption.trim() || undefined;
    if (parsedPdf?.images.some((i) => i.id === imageId)) {
      setParsedPdf({
        ...parsedPdf,
        images: parsedPdf.images.map((i) => (i.id === imageId ? { ...i, caption: clean } : i)),
      });
    } else {
      setGeneratedImages((prev) =>
        prev.map((i) => (i.id === imageId ? { ...i, caption: clean } : i)),
      );
    }
  };

  const handleAgentEdit = async (
    req: AgentEditRequest,
    onProgress?: (msg: string) => void,
  ): Promise<string> => {
    const imagesById = new Map(allImages.map((i) => [i.id, i]));
    const allowImageRemoval = IMAGE_REMOVAL_RE.test(req.instruction);
    const base = chaptersRef.current;

    const rewriteChapterRange = async (
      ch: Chapter,
      startIdx: number,
      endIdx: number,
      includeTitle: boolean,
      selectedText?: string,
    ): Promise<Chapter> => {
      const original = ch.blocks.slice(startIdx, endIdx + 1);
      const md = serializeBlocksToMarkdown(
        original,
        imagesById,
        includeTitle ? ch.title : undefined,
      );
      if (!md.trim()) return ch;
      const out = await rewriteMarkdownWithInstruction({
        apiKey,
        model: geminiModel,
        markdown: md,
        instruction: req.instruction,
        selectedFragment: selectedText,
      });
      const { title, blocks } = markdownToReplacementBlocks({
        markdown: out,
        originalBlocks: original,
        imagesById,
        allowImageRemoval,
      });
      if (blocks.length === 0 && !title) {
        throw new Error('La IA devolvió un resultado vacío; no se aplicaron cambios.');
      }
      const nextBlocks = [
        ...ch.blocks.slice(0, startIdx),
        ...blocks,
        ...ch.blocks.slice(endIdx + 1),
      ];
      return {
        ...ch,
        title: includeTitle && title ? title : ch.title,
        blocks: nextBlocks,
      };
    };

    if (req.scope === 'document') {
      const next: Chapter[] = [];
      for (let i = 0; i < base.length; i++) {
        onProgress?.(`Capítulo ${i + 1}/${base.length}: ${base[i].title}`);
        const ch = base[i];
        next.push(
          ch.blocks.length > 0
            ? await rewriteChapterRange(ch, 0, ch.blocks.length - 1, true)
            : ch,
        );
      }
      commitChapters(next);
      return `Se modificó el documento completo (${next.length} capítulos).`;
    }

    const ch = base.find((c) => c.id === req.chapterId);
    if (!ch) throw new Error('No se encontró el capítulo.');

    if (req.scope === 'chapter') {
      onProgress?.(`Capítulo: ${ch.title}`);
      const updated =
        ch.blocks.length > 0
          ? await rewriteChapterRange(ch, 0, ch.blocks.length - 1, true)
          : ch;
      commitChapters(chaptersRef.current.map((c) => (c.id === ch.id ? updated : c)));
      return `Se modificó el capítulo «${updated.title}».`;
    }

    let a = ch.blocks.findIndex((b) => b.id === req.startBlockId);
    let b = ch.blocks.findIndex((b2) => b2.id === req.endBlockId);
    if (a < 0 && b < 0) throw new Error('La selección ya no existe (¿se editó el texto?).');
    if (a < 0) a = b;
    if (b < 0) b = a;
    if (a > b) [a, b] = [b, a];
    onProgress?.('Modificando la selección...');
    const updated = await rewriteChapterRange(ch, a, b, false, req.selectedText);
    // Apply against the latest chapters (the user may have edited meanwhile)
    commitChapters(chaptersRef.current.map((c) => (c.id === ch.id ? updated : c)));
    return `Se modificó la selección (${b - a + 1} bloque${b > a ? 's' : ''}).`;
  };

  const handleAddVisual = async (req: AddVisualRequest): Promise<string | void> => {
    let image: ExtractedImage;
    let notice: string | undefined;
    if (req.kind === 'upload') {
      if (!req.file) throw new Error('No se seleccionó ninguna imagen.');
      image = await createUserImageFromFile(
        req.file,
        nextImageIndex(allImages, 'img_user_'),
        req.caption,
      );
    } else {
      const generated = await generateVisualForSelection({
        apiKey,
        model: geminiModel,
        kind: req.kind,
        selectedText: req.selectedText,
        contextText: req.contextText,
        indexNumber: nextImageIndex(allImages, 'img_gen_'),
        style: req.style,
      });
      image = generated.image;
      notice = generated.notice;
      if (req.caption?.trim()) image = { ...image, caption: req.caption.trim() };
    }

    setGeneratedImages((prev) => [...prev, image]);
    const newBlock: DocumentBlock = {
      id: `user_blk_${image.id}_${Date.now().toString(36)}`,
      type: 'image',
      text: image.tag,
      imageId: image.id,
      pageNumber: 1,
    };
    updateChapterBlocks(req.chapterId, (blocks) => {
      const idx = blocks.findIndex((b) => b.id === req.afterBlockId);
      const next = [...blocks];
      next.splice(idx >= 0 ? idx + 1 : next.length, 0, newBlock);
      return next;
    });
    return notice;
  };

  const handleSetCover = async (file: File) => {
    const next = await prepareCoverFromFile(file);
    setCoverImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return next;
    });
  };

  const handleRemoveCover = () => {
    setCoverImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  };

  const buildEpub = async () => {
    const coverJpeg =
      coverImage?.blob ??
      (await renderColorCover(metadata.title, metadata.creator, metadata.bookColor));
    const blob = await generateEpub3Blob({
      chapters,
      images: allImages,
      metadata,
      coverJpeg,
    });
    return blob;
  };

  const saveToLibrary = async (epubBlob: Blob) => {
    const now = Date.now();
    await saveLibraryBook({
      id: libraryIdRef.current,
      title: metadata.title.trim() || 'Apunte de Estudio',
      creator: metadata.creator.trim(),
      color: metadata.bookColor,
      coverBlob: coverImage?.blob,
      epubBlob,
      fileName: `${slugifyFilename(metadata.title)}.epub`,
      chapters: chapters.length,
      words: countChapterWords(chapters),
      createdAt: libraryCreatedRef.current,
      updatedAt: now,
      project: {
        chapters,
        images: allImages
          .filter((img) =>
            chapters.some((ch) => ch.blocks.some((b) => b.imageId === img.id)),
          )
          .map(({ objectUrl: _url, ...rest }) => rest),
        metadata: {
          title: metadata.title,
          creator: metadata.creator,
          language: metadata.language,
          bookColor: metadata.bookColor,
        },
      },
    });
    setLibraryRefresh((n) => n + 1);
  };

  /** Re-opens a saved library book in the EPUB editor (preview). */
  const handleEditLibraryBook = async (book: LibraryBook) => {
    aiAbortRef.current?.abort();

    let bookChapters: Chapter[];
    let bookImages: ExtractedImage[];
    let meta: { title: string; creator: string; language: string };
    const coverBlob = book.coverBlob;

    if (book.project) {
      bookChapters = book.project.chapters;
      bookImages = book.project.images.map((img) => ({
        ...img,
        objectUrl: URL.createObjectURL(img.blob),
      }));
      meta = book.project.metadata;
    } else {
      const imported = await importEpub(book.epubBlob);
      bookChapters = imported.chapters;
      bookImages = imported.images;
      meta = {
        title: imported.metadata.title || book.title,
        creator: imported.metadata.creator || book.creator,
        language: imported.metadata.language,
      };
    }

    const blocks = flattenChaptersToBlocks(bookChapters);
    const words = countChapterWords(bookChapters);
    const doc: ParsedPdfDocument = {
      fileName: book.fileName,
      fileSize: book.epubBlob.size,
      totalPages: Math.max(1, Math.round(words / 280)),
      bodyFontSize: 11,
      cleanedNoiseLines: 0,
      wordCount: words,
      images: bookImages.map((img) => ({ ...img, selected: true })),
      blocks,
      pageRanges: [],
    };

    clearHistory();
    setPdfError(null);
    setParsedPdf(doc);
    setProcessedBlocks(blocks);
    setGeneratedImages([]);
    chaptersRef.current = bookChapters;
    setChapters(bookChapters);
    setModeConfigured(true);
    setEpubGenerated(true);
    setPdfProgress({
      stage: 'done',
      currentPage: 1,
      totalPages: doc.totalPages,
      message: `«${book.title}» abierto desde la biblioteca.`,
      percent: 100,
    });
    setMetadata((prev) => ({
      ...prev,
      title: meta.title || book.title,
      creator: meta.creator,
      language: meta.language || 'es',
      bookColor: book.color,
    }));
    setCoverImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return coverBlob ? { blob: coverBlob, objectUrl: URL.createObjectURL(coverBlob) } : null;
    });
    libraryIdRef.current = book.id;
    libraryCreatedRef.current = book.createdAt;
    setLibraryStatus('Editando un libro de la biblioteca: guardá para actualizarlo.');
    setActiveView('preview');
  };

  const handleSaveToLibrary = async () => {
    if (chapters.length === 0) return;
    setIsSavingLibrary(true);
    setLibraryStatus(null);
    try {
      await saveToLibrary(await buildEpub());
      setEpubGenerated(true);
      setLibraryStatus('Guardado en la biblioteca.');
    } catch (err) {
      setLibraryStatus(err instanceof Error ? err.message : 'No se pudo guardar en la biblioteca.');
    } finally {
      setIsSavingLibrary(false);
    }
  };

  const handleDownloadEpub = async () => {
    if (!parsedPdf || chapters.length === 0) return;
    setIsDownloading(true);
    try {
      const blob = await buildEpub();
      saveToLibrary(blob)
        .then(() => setLibraryStatus('Descargado y guardado en la biblioteca.'))
        .catch(() => setLibraryStatus('Descargado (no se pudo guardar en la biblioteca).'));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugifyFilename(metadata.title)}.epub`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setEpubGenerated(true);
    } finally {
      setIsDownloading(false);
    }
  };

  // ---- User timeline: 1 Cargar · 2 Imágenes · 3 Modo · 4 Editar · 5 Descargar ----
  const activeStep =
    activeView === 'upload'
      ? 1
      : activeView === 'images'
        ? 2
        : activeView === 'mode'
          ? 3
          : activeView === 'preview'
            ? 4
            : 0;
  const [furthestStep, setFurthestStep] = useState(1);
  useEffect(() => {
    if (activeStep > 0) setFurthestStep((f) => Math.max(f, activeStep));
  }, [activeStep]);

  const pdfProcessing =
    pdfProgress.stage !== 'idle' && pdfProgress.stage !== 'done' && pdfProgress.stage !== 'error';
  const selectedImgCount = allImages.filter((i) => i.selected).length;
  const canDownload = Boolean(parsedPdf) && chapters.length > 0 && furthestStep >= 4;

  const steps: StepInfo[] = [
    {
      id: 1,
      label: 'Cargar archivo',
      subtitle: pdfProcessing
        ? `Analizando… ${pdfProgress.percent}%`
        : parsedPdf
          ? parsedPdf.fileName
          : 'Tu apunte o libro en PDF',
      status: pdfProcessing ? 'running' : activeStep === 1 ? 'current' : parsedPdf ? 'done' : 'pending',
      enabled: true,
    },
    {
      id: 2,
      label: 'Seleccionar imágenes y cuadros',
      subtitle: parsedPdf
        ? allImages.length > 0
          ? `${selectedImgCount} de ${allImages.length} seleccionadas`
          : 'El documento no tiene figuras'
        : 'Figuras y cuadros del documento real',
      status:
        activeStep === 2 ? 'current' : parsedPdf && (furthestStep > 2 || modeConfigured) ? 'done' : 'pending',
      enabled: Boolean(parsedPdf),
    },
    {
      id: 3,
      label: 'Modo de conversión',
      subtitle:
        summaryProgress.status === 'running'
          ? summaryProgress.totalChunks > 1
            ? `Procesando bloque ${summaryProgress.currentChunk}/${summaryProgress.totalChunks}`
            : 'Procesando…'
          : modeConfigured
            ? 'Conversión lista'
            : 'Texto, imágenes y gráficos',
      status:
        summaryProgress.status === 'running'
          ? 'running'
          : activeStep === 3
            ? 'current'
            : modeConfigured
              ? 'done'
              : 'pending',
      enabled: Boolean(parsedPdf),
    },
    {
      id: 4,
      label: 'Editar EPUB',
      subtitle:
        parsedPdf && chapters.length > 0 && furthestStep >= 4
          ? `${chapters.length} capítulo${chapters.length === 1 ? '' : 's'} en el lector`
          : 'Lector y edición',
      status: activeStep === 4 ? 'current' : epubGenerated ? 'done' : 'pending',
      enabled: Boolean(parsedPdf),
    },
    {
      id: 5,
      label: 'Descargar',
      subtitle: isDownloading ? 'Empaquetando…' : epubGenerated ? 'EPUB listo' : '.epub + biblioteca',
      status: isDownloading ? 'running' : epubGenerated ? 'done' : 'pending',
      enabled: canDownload,
    },
  ];

  const handleSelectStep = (id: number) => {
    if (id === 1) setActiveView('upload');
    else if (id === 2) setActiveView('images');
    else if (id === 3) setActiveView('mode');
    else if (id === 4) setActiveView('preview');
    else if (id === 5 && canDownload) {
      setActiveView('preview');
      void handleDownloadEpub();
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-black">
      {/* Black device-like frame: sidebar + rounded viewport, flush with the window edges */}
      <div className="flex min-w-0 flex-1 overflow-hidden bg-black p-2 pl-0">
        <SidebarNav
          activeView={activeView}
          onSelectView={setActiveView}
          hasKey={Boolean(apiKey.trim())}
          onOpenApiModal={() => setApiModalOpen(true)}
        />

        <main className="app-background relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[24px]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#06102a]/15 via-transparent to-[#06102a]/15"
          />

          <div className="relative z-10 flex h-full min-h-0 flex-col gap-3 px-4 pt-4 pb-4 sm:px-6">
            {activeView !== 'library' && (activeView !== 'upload' || parsedPdf) && (
              <StepTimeline variant="bar" steps={steps} onSelect={handleSelectStep} />
            )}

          {/* Active Workspace View */}
          <div
            className={`studio-scroll min-h-0 flex-1 pr-0.5 ${
              activeView === 'preview' || activeView === 'library'
                ? 'overflow-hidden'
                : 'overflow-y-auto'
            }`}
          >
            {activeView === 'library' && (
              <LibraryView refreshKey={libraryRefresh} onEdit={handleEditLibraryBook} />
            )}

            {activeView === 'upload' && (
              <UploadWorkspaceView
                theme={theme}
                parsedPdf={parsedPdf}
                progress={pdfProgress}
                errorMsg={pdfError}
                onFileSelected={(file) => void handlePdfSelected(file)}
                onReset={handleReset}
                pdfLayout={pdfLayout}
                onPdfLayoutChange={(layout) => {
                  setPdfLayout(layout);
                  localStorage.setItem('folio.pdfLayout', layout);
                  // Re-read the loaded PDF with the new layout
                  if (lastPdfFileRef.current) void handlePdfSelected(lastPdfFileRef.current, layout);
                }}
              />
            )}

            {activeView === 'images' && parsedPdf && (
              <ImageSelectorView
                theme={theme}
                images={allImages}
                onToggleImage={handleToggleImage}
                onSelectAll={handleSelectAllImages}
                onNavigate={setActiveView}
              />
            )}

            {activeView === 'mode' && parsedPdf && (
              <ConversionModeView
                theme={theme}
                parsedPdf={parsedPdf}
                selectedImageCount={selectedPdfImageIds.size}
                config={conversionConfig}
                onConfigChange={setConversionConfig}
                hasApiKey={Boolean(apiKey.trim())}
                geminiModel={geminiModel}
                onOpenApiModal={() => setApiModalOpen(true)}
                onExecute={handleExecuteConversion}
                onCancel={handleCancelConversion}
                progress={summaryProgress}
              />
            )}

            {activeView === 'preview' && parsedPdf && (
              <EpubPreviewView
                theme={theme}
                chapters={chapters}
                images={allImages}
                metadata={metadata}
                onUpdateMetadata={setMetadata}
                onRenameChapter={handleRenameChapter}
                onUpdateBlockText={handleUpdateBlockText}
                onDeleteBlock={handleDeleteBlock}
                onMoveBlock={handleMoveBlock}
                onUpdateImageCaption={handleUpdateImageCaption}
                onAddVisual={handleAddVisual}
                onAgentEdit={handleAgentEdit}
                onEditChapterBlocks={updateChapterBlocks}
                onUndo={handleUndo}
                canUndo={historySize > 0}
                onRedo={handleRedo}
                canRedo={redoSize > 0}
                hasApiKey={Boolean(apiKey.trim())}
                onDownloadEpub={handleDownloadEpub}
                isDownloading={isDownloading}
                coverUrl={coverImage?.objectUrl ?? null}
                onSetCover={handleSetCover}
                onRemoveCover={handleRemoveCover}
                onSaveToLibrary={handleSaveToLibrary}
                isSavingLibrary={isSavingLibrary}
                libraryStatus={libraryStatus}
              />
            )}
            </div>
          </div>
        </main>
      </div>

      <ApiKeyModal
        key={apiModalOpen ? 'open' : 'closed'}
        isOpen={apiModalOpen}
        apiKey={apiKey}
        model={geminiModel}
        onSave={handleSaveApiKey}
        onClose={() => setApiModalOpen(false)}
        theme={theme}
      />
    </div>
  );
}

export default App;
