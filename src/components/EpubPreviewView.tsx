import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bold,
  BookImage,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Images as ImagesIcon,
  ImagePlus,
  Italic,
  Library as LibraryIcon,
  ListTree,
  Loader2,
  Minus,
  PenLine,
  Pilcrow,
  Redo2,
  Plus,
  Trash2,
  Type,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { readableTextColor } from '../lib/epub/cover';
import {
  DEFAULT_ILLUSTRATION_STYLE,
  ILLUSTRATION_STYLES,
  type IllustrationStyleId,
  getIllustrationStyle,
} from '../lib/ai/illustrationStyles';
import type { AddVisualRequest, AgentEditRequest, AgentScope } from '../App';
import { AgentPanel, type AgentTarget } from './AgentPanel';
import { TocPanel } from './TocPanel';
import { countChapterWords } from '../lib/document/chapterBuilder';
import { getThemeTokens } from '../lib/theme';
import type {
  Chapter,
  DocumentBlock,
  EpubMetadata,
  ExtractedImage,
  LineHeightPreset,
  ReaderTheme,
  VisualTheme,
} from '../types/studio';

interface EpubPreviewViewProps {
  theme: VisualTheme;
  chapters: Chapter[];
  images: ExtractedImage[];
  metadata: EpubMetadata;
  onUpdateMetadata: (meta: EpubMetadata) => void;
  onRenameChapter: (chapterId: string, newTitle: string) => void;
  onUpdateBlockText: (chapterId: string, blockId: string, text: string) => void;
  onDeleteBlock: (chapterId: string, blockId: string) => void;
  onMoveBlock: (chapterId: string, blockId: string, dir: -1 | 1) => void;
  onUpdateImageCaption: (imageId: string, caption: string) => void;
  onAddVisual: (req: AddVisualRequest) => Promise<string | void>;
  onAgentEdit: (req: AgentEditRequest, onProgress?: (msg: string) => void) => Promise<string>;
  onEditChapterBlocks: (
    chapterId: string,
    fn: (blocks: DocumentBlock[]) => DocumentBlock[],
  ) => void;
  onUndo: () => void;
  canUndo: boolean;
  onRedo: () => void;
  canRedo: boolean;
  hasApiKey: boolean;
  onDownloadEpub: () => Promise<void>;
  isDownloading: boolean;
  coverUrl: string | null;
  onSetCover: (file: File) => Promise<void>;
  onRemoveCover: () => void;
  onSaveToLibrary: () => Promise<void>;
  isSavingLibrary: boolean;
  libraryStatus: string | null;
}

type PanelId = 'book' | 'toc' | 'edit' | 'ai' | 'reading';

/** Device proportions (bezel included), close to a 6.8" e-reader. */
const DEVICE_RATIO = 0.7;

const PAPER: Record<ReaderTheme, { bg: string; fg: string }> = {
  white: { bg: '#F7F7F4', fg: '#141414' },
  sepia: { bg: '#F4ECD8', fg: '#3B2F21' },
  night: { bg: '#121212', fg: '#E5E7EB' },
};

const BOOK_COLORS = [
  '#2E5296',
  '#192041',
  '#E03F35',
  '#D661A3',
  '#7C3AED',
  '#0D9488',
  '#227B36',
  '#D97706',
  '#FFC82C',
  '#95C6EF',
  '#555555',
];

function renderInlineFormatted(text: string): React.ReactNode {
  // Parse **bold** and *italic* safely for preview
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function stripBullet(text: string): string {
  return text.replace(/^([•●▪◦▸‣\-*]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/, '');
}

function bulletPrefix(text: string): string {
  return text.slice(0, text.length - stripBullet(text).length);
}

function nextBulletPrefix(prefix: string): string {
  const m = prefix.match(/^(\d{1,3})([.)])(\s+)$/);
  return m ? `${Number(m[1]) + 1}${m[2]}${m[3]}` : prefix || '- ';
}

function newBlockId(): string {
  return `edit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Caret/selection offsets (in characters) relative to an element's text. */
function getSelectionOffsets(el: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  pre.setEnd(range.endContainer, range.endOffset);
  return { start, end: pre.toString().length };
}

function setSelectionOffsets(el: HTMLElement, start: number, end: number = start) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let startSet = false;
  let node = walker.nextNode() as Text | null;
  if (!node) {
    range.setStart(el, 0);
    range.collapse(true);
  }
  while (node) {
    const len = node.data.length;
    if (!startSet && start <= pos + len) {
      range.setStart(node, Math.max(0, start - pos));
      startSet = true;
    }
    if (startSet && end <= pos + len) {
      range.setEnd(node, Math.max(0, end - pos));
      break;
    }
    pos += len;
    const next = walker.nextNode() as Text | null;
    if (!next) {
      if (!startSet) range.setStart(node, len);
      range.setEnd(node, len);
    }
    node = next;
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function textOf(el: HTMLElement): string {
  return (el.textContent ?? '').replace(/\u00a0/g, ' ');
}

function normalizeEditedText(raw: string): string {
  return raw.replace(/\u00a0/g, ' ').replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/** Image that falls back to its embedded base64 data if the object URL fails. */
const PreviewImage: React.FC<{ img: ExtractedImage }> = ({ img }) => {
  const [useData, setUseData] = useState(false);
  return (
    <img
      src={useData ? `data:${img.mimeType};base64,${img.base64}` : img.objectUrl}
      onError={() => {
        if (!useData && img.base64) setUseData(true);
      }}
      alt={img.caption || `Figura ${img.id}`}
      style={{
        maxWidth: '100%',
        height: 'auto',
        display: 'block',
        margin: '0 auto',
        borderRadius: '4px',
      }}
    />
  );
};

interface SelectionInfo {
  chapterId: string;
  startBlockId: string;
  blockId: string;
  text: string;
  context: string;
  top: number;
  left: number;
}

type VisualKind = AddVisualRequest['kind'];

export const EpubPreviewView: React.FC<EpubPreviewViewProps> = ({
  theme,
  chapters,
  images,
  metadata,
  onUpdateMetadata,
  onRenameChapter,
  onUpdateBlockText,
  onDeleteBlock,
  onMoveBlock,
  onUpdateImageCaption,
  onAddVisual,
  onAgentEdit,
  onEditChapterBlocks,
  onUndo,
  canUndo,
  onRedo,
  canRedo,
  hasApiKey,
  onDownloadEpub,
  isDownloading,
  coverUrl,
  onSetCover,
  onRemoveCover,
  onSaveToLibrary,
  isSavingLibrary,
  libraryStatus,
}) => {
  const t = getThemeTokens(theme);

  const [fontSizeEm, setFontSizeEm] = useState<number>(1.05);
  const [lineHeight, setLineHeight] = useState<LineHeightPreset>(1.5);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('white');
  const [activeChapterIdx, setActiveChapterIdx] = useState<number>(0);

  // Inline TOC editing state
  const [editingKey, setEditingKey] = useState<string | null>(null);

  // Document editing state
  const [editMode, setEditMode] = useState<boolean>(false);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [busyKind, setBusyKind] = useState<VisualKind | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editNotice, setEditNotice] = useState<string | null>(null);
  const [stylePickerOpen, setStylePickerOpen] = useState(false);
  const [illustrationStyle, setIllustrationStyle] = useState<IllustrationStyleId>(
    () =>
      getIllustrationStyle(localStorage.getItem('folio.illustrationStyle') ?? DEFAULT_ILLUSTRATION_STYLE).id,
  );
  const [captionDraft, setCaptionDraft] = useState<string>('');
  const articleRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadRef = useRef<SelectionInfo | null>(null);
  const suppressBlurRef = useRef(false);
  const [pendingFocus, setPendingFocus] = useState<{
    blockId: string;
    start: number;
    end?: number;
  } | null>(null);

  // AI assistant panel state
  const [agentScope, setAgentScope] = useState<AgentScope>('chapter');
  const [agentTarget, setAgentTarget] = useState<AgentTarget | null>(null);
  const [agentFocusSignal, setAgentFocusSignal] = useState(0);

  const safeChapterIdx = Math.min(activeChapterIdx, Math.max(0, chapters.length - 1));
  const currentChapter = chapters[safeChapterIdx];

  const imagesById = useMemo(
    () => new Map<string, ExtractedImage>(images.map((i) => [i.id, i])),
    [images],
  );

  const totalWords = useMemo(() => countChapterWords(chapters), [chapters]);

  const visualStats = useMemo(() => {
    let totalImgs = 0;
    let aiImgs = 0;
    for (const ch of chapters) {
      for (const blk of ch.blocks) {
        if (blk.type === 'image' && blk.imageId) {
          const img = imagesById.get(blk.imageId);
          if (img) {
            totalImgs++;
            if (img.source === 'ai-chart' || img.source === 'ai-image') aiImgs++;
          }
        }
      }
    }
    return { totalImgs, aiImgs };
  }, [chapters, imagesById]);


  const adjustFont = (delta: number) => {
    setFontSizeEm((prev) => {
      const next = Math.round((prev + delta) * 100) / 100;
      return Math.max(0.85, Math.min(1.8, next));
    });
  };

  // ---- Selection tracking (mark text → add chart / image) ----
  const updateSelection = useCallback(() => {
    const sel = window.getSelection();
    const article = articleRef.current;
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !article) {
      setSelection(null);
      return;
    }
    const text = sel.toString().trim();
    if (text.length < 2) {
      setSelection(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!article.contains(range.commonAncestorContainer)) {
      setSelection(null);
      return;
    }
    // Anchor the visual after the block where the selection ends
    const endNode = range.endContainer;
    const endEl = (endNode.nodeType === Node.ELEMENT_NODE
      ? (endNode as Element)
      : endNode.parentElement) as Element | null;
    const blockEl = endEl?.closest<HTMLElement>('[data-block-id]');
    const startNode = range.startContainer;
    const startEl = (startNode.nodeType === Node.ELEMENT_NODE
      ? (startNode as Element)
      : startNode.parentElement) as Element | null;
    const startBlockEl = startEl?.closest<HTMLElement>('[data-block-id]');
    const chapterId = article.dataset.chapterId;
    if (!blockEl || !chapterId) {
      setSelection(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    setSelection({
      chapterId,
      startBlockId: startBlockEl?.dataset.blockId ?? blockEl.dataset.blockId!,
      blockId: blockEl.dataset.blockId!,
      text,
      context: blockEl.innerText,
      top: rect.top,
      left: rect.left + rect.width / 2,
    });
  }, []);

  useEffect(() => {
    const onSelChange = () => {
      // Hide while the selection collapses; recompute on mouseup/keyup
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) setSelection(null);
    };
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, []);

  useEffect(() => {
    setSelection(null);
  }, [safeChapterIdx, chapters]);

  useEffect(() => {
    if (!selection) setStylePickerOpen(false);
  }, [selection]);

  const runAddVisual = async (
    kind: VisualKind,
    info: SelectionInfo,
    file?: File,
    style?: IllustrationStyleId,
  ) => {
    setEditError(null);
    setEditNotice(null);
    setBusyKind(kind);
    try {
      const notice = await onAddVisual({
        chapterId: info.chapterId,
        afterBlockId: info.blockId,
        kind,
        selectedText: info.text,
        contextText: info.context,
        file,
        style,
      });
      if (notice) setEditNotice(notice);
      window.getSelection()?.removeAllRanges();
      setSelection(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'No se pudo agregar el visual.');
    } finally {
      setBusyKind(null);
    }
  };

  const handleToolbarAction = (kind: VisualKind) => {
    if (!selection || busyKind) return;
    if (kind === 'upload') {
      pendingUploadRef.current = selection;
      fileInputRef.current?.click();
      return;
    }
    if (kind === 'image') {
      setStylePickerOpen((o) => !o);
      return;
    }
    void runAddVisual(kind, selection);
  };

  const handlePickIllustrationStyle = (id: IllustrationStyleId) => {
    if (!selection || busyKind) return;
    setIllustrationStyle(id);
    localStorage.setItem('folio.illustrationStyle', id);
    setStylePickerOpen(false);
    void runAddVisual('image', selection, undefined, id);
  };

  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const info = pendingUploadRef.current;
    pendingUploadRef.current = null;
    if (file && info) void runAddVisual('upload', info, file);
  };

  // ---- Undo / Redo shortcuts (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y) ----
  const undoRedoRef = useRef({ onUndo, onRedo });
  undoRedoRef.current = { onUndo, onRedo };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const isUndo = key === 'z' && !e.shiftKey;
      const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);
      if (!isUndo && !isRedo) return;

      const target = e.target as HTMLElement | null;
      // Leave native undo to regular form fields (metadata, AI instructions...)
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      e.preventDefault();
      const editable = target?.closest<HTMLElement>('[data-editable-for]');
      if (editable && isUndo) {
        // First Ctrl+Z discards the not-yet-saved typing in the focused block
        const original = editable.dataset.display ?? '';
        if (textOf(editable) !== original) {
          editable.textContent = original;
          setSelectionOffsets(editable, original.length);
          return;
        }
      }
      if (editable) {
        suppressBlurRef.current = true;
        editable.blur();
        suppressBlurRef.current = false;
      }
      if (isUndo) undoRedoRef.current.onUndo();
      else undoRedoRef.current.onRedo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- Inline text editing helpers ----
  useLayoutEffect(() => {
    if (!pendingFocus) {
      suppressBlurRef.current = false;
      return;
    }
    const el = articleRef.current?.querySelector<HTMLElement>(
      `[data-editable-for="${CSS.escape(pendingFocus.blockId)}"]`,
    );
    if (el) {
      el.focus();
      setSelectionOffsets(el, pendingFocus.start, pendingFocus.end ?? pendingFocus.start);
    }
    setPendingFocus(null);
    suppressBlurRef.current = false;
  }, [pendingFocus, chapters]);

  const getActiveEditable = (): HTMLElement | null => {
    const active = document.activeElement as HTMLElement | null;
    const el = active?.closest<HTMLElement>('[data-editable-for]') ?? null;
    return el && articleRef.current?.contains(el) ? el : null;
  };

  /** Commits a structural change and keeps the caret where the user expects it. */
  const commitStructural = (
    fn: (blocks: DocumentBlock[]) => DocumentBlock[],
    focus: { blockId: string; start: number; end?: number },
  ) => {
    if (!currentChapter) return;
    suppressBlurRef.current = true;
    onEditChapterBlocks(currentChapter.id, fn);
    setPendingFocus(focus);
  };

  /** Bold / italic toggle over the selection in the focused block. */
  const applyFormat = (kind: 'bold' | 'italic') => {
    const el = getActiveEditable();
    if (!el || !currentChapter) return;
    const blockId = el.dataset.editableFor!;
    const prefix = el.dataset.prefix ?? '';
    const text = textOf(el);
    const offs = getSelectionOffsets(el);
    if (!offs) return;
    let { start, end } = offs;
    while (start < end && text[start] === ' ') start++;
    while (end > start && text[end - 1] === ' ') end--;
    const mk = kind === 'bold' ? '**' : '*';
    const n = mk.length;
    const sel = text.slice(start, end);

    let next: string;
    let ns: number;
    let ne: number;
    const wrappedOutside =
      text.slice(start - n, start) === mk &&
      text.slice(end, end + n) === mk &&
      (kind === 'bold' || (text[start - 2] !== '*' && text[end + 1] !== '*'));
    const wrappedInside =
      sel.length > n * 2 &&
      sel.startsWith(mk) &&
      sel.endsWith(mk) &&
      (kind === 'bold' || !sel.startsWith('**'));

    if (wrappedOutside) {
      next = text.slice(0, start - n) + sel + text.slice(end + n);
      ns = start - n;
      ne = end - n;
    } else if (wrappedInside) {
      next = text.slice(0, start) + sel.slice(n, -n) + text.slice(end);
      ns = start;
      ne = end - n * 2;
    } else {
      next = text.slice(0, start) + mk + sel + mk + text.slice(end);
      ns = start + n;
      ne = end + n;
    }

    commitStructural(
      (blocks) => blocks.map((b) => (b.id === blockId ? { ...b, text: prefix + next } : b)),
      { blockId, start: ns, end: ne },
    );
  };

  /** "Punto y aparte": splits the focused block at the caret into two paragraphs. */
  const splitParagraph = (elArg?: HTMLElement | null) => {
    const el = elArg ?? getActiveEditable();
    if (!el || !currentChapter) return;
    const blockId = el.dataset.editableFor!;
    const blk = currentChapter.blocks.find((b) => b.id === blockId);
    if (!blk) return;
    const prefix = el.dataset.prefix ?? '';
    const text = textOf(el);
    const offs = getSelectionOffsets(el) ?? { start: text.length, end: text.length };
    const before = normalizeEditedText(text.slice(0, offs.start));
    const after = normalizeEditedText(text.slice(offs.end));
    const isList = blk.type === 'list-item';
    const newBlk: DocumentBlock = {
      id: newBlockId(),
      type: isList ? 'list-item' : 'p',
      text: (isList ? nextBulletPrefix(prefix) : '') + after,
      pageNumber: blk.pageNumber,
    };
    commitStructural(
      (blocks) =>
        blocks.flatMap((b) => (b.id === blockId ? [{ ...b, text: prefix + before }, newBlk] : [b])),
      { blockId: newBlk.id, start: 0 },
    );
  };

  /** Backspace at the start of a block joins it with the previous text block. */
  const mergeWithPrevious = (el: HTMLElement): boolean => {
    if (!currentChapter) return false;
    const blockId = el.dataset.editableFor!;
    const blocks = currentChapter.blocks;
    const idx = blocks.findIndex((b) => b.id === blockId);
    const prev = blocks[idx - 1];
    if (idx <= 0 || !prev || prev.type === 'image') return false;
    const cur = normalizeEditedText(textOf(el));
    const prevPrefix = prev.type === 'list-item' ? bulletPrefix(prev.text) : '';
    const prevDisplay = prev.text.slice(prevPrefix.length).trimEnd();
    const sep = prevDisplay && cur ? ' ' : '';
    commitStructural(
      (bl) =>
        bl
          .filter((b) => b.id !== blockId)
          .map((b) => (b.id === prev.id ? { ...b, text: prevPrefix + prevDisplay + sep + cur } : b)),
      { blockId: prev.id, start: prevDisplay.length + sep.length },
    );
    return true;
  };

  const editableProps = (
    chapterId: string,
    blockId: string,
    original: string,
    prefix: string = '',
    display: string = original,
  ) =>
    editMode
      ? {
          contentEditable: true as const,
          suppressContentEditableWarning: true,
          spellCheck: true,
          'data-editable-for': blockId,
          'data-prefix': prefix,
          'data-display': display,
          'data-placeholder': 'Escribí aquí…',
          onBlur: (e: React.FocusEvent<HTMLElement>) => {
            if (suppressBlurRef.current) return;
            const edited = normalizeEditedText(textOf(e.currentTarget));
            if (!edited) {
              onDeleteBlock(chapterId, blockId);
              return;
            }
            const stored = prefix + edited;
            if (stored !== original) onUpdateBlockText(chapterId, blockId, stored);
          },
          onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            const el = e.currentTarget;
            if (e.key === 'Enter') {
              e.preventDefault();
              splitParagraph(el);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              el.textContent = display;
              el.blur();
            } else if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
              e.preventDefault();
              applyFormat('bold');
            } else if ((e.ctrlKey || e.metaKey) && (e.key === 'i' || e.key === 'I')) {
              e.preventDefault();
              applyFormat('italic');
            } else if (e.key === 'Backspace') {
              const offs = getSelectionOffsets(el);
              if (offs && offs.start === 0 && offs.end === 0 && mergeWithPrevious(el)) {
                e.preventDefault();
              }
            }
          },
          onPaste: (e: React.ClipboardEvent<HTMLElement>) => {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain').replace(/\s*\n+\s*/g, ' ');
            document.execCommand('insertText', false, text);
          },
          className: 'folio-editable',
        }
      : {};

  const openAgentForSelection = (info: SelectionInfo) => {
    setAgentTarget({
      chapterId: info.chapterId,
      startBlockId: info.startBlockId,
      endBlockId: info.blockId,
      text: info.text,
    });
    setAgentScope('selection');
    setPanel('ai');
    setAgentFocusSignal((n) => n + 1);
  };

  const runAgent = async (
    scope: AgentScope,
    instruction: string,
    onProgress: (msg: string) => void,
  ): Promise<string> => {
    if (!currentChapter) throw new Error('No hay contenido.');
    const tgt = scope === 'selection' ? agentTarget : null;
    const result = await onAgentEdit(
      {
        scope,
        instruction,
        chapterId: tgt?.chapterId ?? currentChapter.id,
        startBlockId: tgt?.startBlockId,
        endBlockId: tgt?.endBlockId,
        selectedText: tgt?.text,
      },
      onProgress,
    );
    if (scope === 'selection') setAgentTarget(null);
    return result;
  };

  const blockControls = (chapterId: string, blockId: string, idx: number, total: number) =>
    editMode ? (
      <span
        className="folio-block-tools"
        contentEditable={false}
        onMouseDown={(e) => e.preventDefault()}
      >
        <button
          type="button"
          title="Subir bloque"
          disabled={idx === 0}
          onClick={() => onMoveBlock(chapterId, blockId, -1)}
        >
          <ArrowUp className="h-3 w-3" />
        </button>
        <button
          type="button"
          title="Bajar bloque"
          disabled={idx === total - 1}
          onClick={() => onMoveBlock(chapterId, blockId, 1)}
        >
          <ArrowDown className="h-3 w-3" />
        </button>
        <button
          type="button"
          title="Eliminar bloque"
          onClick={() => onDeleteBlock(chapterId, blockId)}
          className="folio-danger"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </span>
    ) : null;

  // ---- Kindle device layout & pagination ----
  const stageRef = useRef<HTMLDivElement | null>(null);
  const screenRef = useRef<HTMLDivElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const pendingPageRef = useRef<'first' | 'last' | { anchorId: string } | null>(null);
  const wheelLockRef = useRef(0);
  const [panel, setPanel] = useState<PanelId>('book');
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const [screenSize, setScreenSize] = useState({ w: 0, h: 0 });
  const [pageIdx, setPageIdx] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [showCover, setShowCover] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);

  const COL_GAP = 40;
  const stride = screenSize.w + COL_GAP;
  const NAV_SPACE = 112; // room for the page-turn buttons beside the device
  const devH = Math.max(0, Math.min(stageSize.h, (stageSize.w - NAV_SPACE) / DEVICE_RATIO));
  const devW = devH * DEVICE_RATIO;
  const bezelSide = devW * 0.06;
  const bezelTop = devW * 0.07;
  const bezelBottom = devW * 0.12;
  const baseFontPx = Math.max(9, devW * 0.033) * fontSizeEm;
  const paper = PAPER[readerTheme];

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() =>
      setStageSize({ w: stage.clientWidth, h: stage.clientHeight }),
    );
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  const deviceReady = devW > 0 && Boolean(currentChapter);
  useEffect(() => {
    const el = screenRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScreenSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [deviceReady]);

  const recomputePages = useCallback(() => {
    const el = screenRef.current;
    const art = articleRef.current;
    if (!el || !art || screenSize.w === 0) return;
    const st = screenSize.w + COL_GAP;
    const width = Math.max(el.scrollWidth, art.scrollWidth);
    const count = Math.max(1, Math.round((width + COL_GAP) / st));
    setPageCount(count);
    const pending = pendingPageRef.current;
    pendingPageRef.current = null;
    let target: number | null = null;
    if (pending === 'first') target = 0;
    else if (pending === 'last') target = count - 1;
    else if (pending) {
      const anchor = el.querySelector<HTMLElement>(`#preview-${CSS.escape(pending.anchorId)}`);
      if (anchor) {
        const offs =
          anchor.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
        target = Math.max(0, Math.floor((offs + 2) / st));
      } else {
        target = 0;
      }
    }
    setPageIdx((p) => Math.max(0, Math.min(count - 1, target ?? p)));
  }, [screenSize.w]);

  useLayoutEffect(() => {
    recomputePages();
    // Images change the layout once decoded: re-measure when they finish loading
    const imgs = Array.from(articleRef.current?.querySelectorAll('img') ?? []).filter(
      (img) => !img.complete,
    );
    imgs.forEach((img) => img.addEventListener('load', recomputePages, { once: true }));
    return () => imgs.forEach((img) => img.removeEventListener('load', recomputePages));
  }, [
    recomputePages,
    chapters,
    safeChapterIdx,
    fontSizeEm,
    lineHeight,
    editMode,
    screenSize.h,
    images,
  ]);

  useLayoutEffect(() => {
    const el = screenRef.current;
    if (el && stride > COL_GAP) el.scrollLeft = pageIdx * stride;
  }, [pageIdx, stride, pageCount]);

  // The browser may scroll the page container itself (e.g. caret moving while editing)
  const onScreenScroll = () => {
    const el = screenRef.current;
    if (!el || stride <= COL_GAP) return;
    const p = Math.round(el.scrollLeft / stride);
    if (p !== pageIdx) setPageIdx(p);
    else if (Math.abs(el.scrollLeft - p * stride) > 1) el.scrollLeft = p * stride;
  };

  const hasPrev = !showCover;
  const hasNext = showCover || pageIdx < pageCount - 1 || safeChapterIdx < chapters.length - 1;

  const nextPage = () => {
    if (showCover) {
      setShowCover(false);
      if (safeChapterIdx !== 0) {
        pendingPageRef.current = 'first';
        setActiveChapterIdx(0);
      } else {
        setPageIdx(0);
      }
      return;
    }
    if (pageIdx < pageCount - 1) setPageIdx(pageIdx + 1);
    else if (safeChapterIdx < chapters.length - 1) {
      pendingPageRef.current = 'first';
      setActiveChapterIdx(safeChapterIdx + 1);
    }
  };

  const prevPage = () => {
    if (showCover) return;
    if (pageIdx > 0) setPageIdx(pageIdx - 1);
    else if (safeChapterIdx > 0) {
      pendingPageRef.current = 'last';
      setActiveChapterIdx(safeChapterIdx - 1);
    } else {
      setShowCover(true);
    }
  };

  const goToChapter = (idx: number, anchorId?: string) => {
    setShowCover(false);
    pendingPageRef.current = anchorId ? { anchorId } : 'first';
    if (idx === safeChapterIdx) recomputePages();
    else setActiveChapterIdx(idx);
  };

  const navRef = useRef({ nextPage, prevPage });
  navRef.current = { nextPage, prevPage };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        navRef.current.nextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        navRef.current.prevPage();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onDeviceWheel = (e: React.WheelEvent) => {
    const now = Date.now();
    if (now - wheelLockRef.current < 350 || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 8) return;
    wheelLockRef.current = now;
    const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (d > 0) nextPage();
    else prevPage();
  };

  // Tap zones (reading mode only): left third = back, right third = forward
  const onScreenClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (editMode) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    if (rel < 0.3) prevPage();
    else if (rel > 0.7) nextPage();
  };

  /** Images that end up in the book (selected PDF figures, uploads and AI visuals). */
  const bookImages = useMemo(() => images.filter((img) => img.selected || img.userAdded), [images]);

  const applyCoverFile = async (file: File) => {
    setCoverBusy(true);
    setCoverError(null);
    try {
      await onSetCover(file);
      setShowCover(true);
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : 'No se pudo cargar la portada.');
    } finally {
      setCoverBusy(false);
    }
  };

  const handleCoverFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await applyCoverFile(file);
  };

  const handleCoverFromBookImage = async (img: ExtractedImage) => {
    setCoverPickerOpen(false);
    const file = new File([img.blob], `${img.id}.png`, { type: img.blob.type || img.mimeType });
    await applyCoverFile(file);
  };

  const progressPct = chapters.length
    ? Math.round(((safeChapterIdx + (pageIdx + 1) / pageCount) / chapters.length) * 100)
    : 0;
  const coverTextColor = readableTextColor(metadata.bookColor);

  const TABS: Array<{ id: PanelId; num: number; label: string; Icon: LucideIcon }> = [
    { id: 'book', num: 1, label: 'Libro y portada', Icon: BookImage },
    { id: 'toc', num: 2, label: 'Índice', Icon: ListTree },
    { id: 'edit', num: 3, label: 'Editar texto', Icon: PenLine },
    { id: 'ai', num: 4, label: 'Asistente IA', Icon: Bot },
    { id: 'reading', num: 5, label: 'Lectura', Icon: Type },
  ];
  const activeTab = TABS.find((tb) => tb.id === panel) ?? TABS[0];

  const fmtBtn = `inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2.5 text-xs disabled:opacity-35 ${t.secondaryBtn}`;

  return (
    <div className="flex h-full w-full min-h-0 gap-3">
      <style>{`
        .kindle-article { --page-h: ${screenSize.h}px; }
        .kindle-article h1, .kindle-article h2 { text-align: left; hyphens: manual; }
        .kindle-article h2 { break-after: avoid-column; }
        .kindle-article figure { break-inside: avoid-column; }
        .kindle-article figure img { max-height: calc(var(--page-h) * 0.62); width: auto; max-width: 100%; }
        .folio-block { position: relative; }
        .folio-editable { outline: none; border-radius: 3px; transition: background-color .15s, box-shadow .15s; cursor: text; }
        .folio-editable:hover { box-shadow: 0 0 0 1px rgba(127,127,127,.35); }
        .folio-editable:focus { box-shadow: 0 0 0 2px rgba(21,101,184,.55); background-color: rgba(21,101,184,.06); }
        .folio-editable:empty::before { content: attr(data-placeholder); opacity: .4; font-style: italic; }
        .folio-editable:empty { min-height: 1.4em; }
        .folio-block-tools { position: absolute; top: -0.15em; right: 0; display: none; gap: 2px; font-size: 12px; user-select: none; padding: 2px; border-radius: 7px; background: var(--paper); box-shadow: 0 1px 6px rgba(0,0,0,.18); z-index: 2; }
        .folio-block:hover > .folio-block-tools, .folio-block:focus-within > .folio-block-tools { display: flex; }
        .folio-block-tools button { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 5px; border: 1px solid rgba(127,127,127,.35); background: rgba(127,127,127,.12); color: inherit; opacity: .85; }
        .folio-block-tools button:hover:not(:disabled) { opacity: 1; background: rgba(127,127,127,.25); }
        .folio-block-tools button:disabled { opacity: .25; }
        .folio-block-tools button.folio-danger:hover { background: rgba(220,38,38,.18); color: #DC2626; border-color: rgba(220,38,38,.5); }
      `}</style>
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChosen} />
      <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={handleCoverFile} />
      {coverPickerOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-6 backdrop-blur-sm"
            onClick={() => setCoverPickerOpen(false)}
          >
            <div
              role="dialog"
              aria-label="Elegir imagen del libro para la tapa"
              onClick={(e) => e.stopPropagation()}
              className={`flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl p-5 ${t.cardClass}`}
            >
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-[22px] leading-[1.23] font-bold tracking-[-0.5px] text-white">
                    Elegí la imagen de tapa
                  </h3>
                  <p className={`mt-1 text-xs ${t.mutedText}`}>
                    Se recorta al centro en formato vertical (1600×2560).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCoverPickerOpen(false)}
                  aria-label="Cerrar"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="studio-scroll grid min-h-0 grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4">
                {bookImages.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => void handleCoverFromBookImage(img)}
                    className="group flex flex-col overflow-hidden rounded-xl border border-white/15 bg-black/25 text-left transition-colors hover:border-white/70 focus-visible:border-white focus-visible:outline-none"
                  >
                    <span className="relative block aspect-[5/8] w-full overflow-hidden bg-white/95">
                      <img
                        src={img.objectUrl}
                        alt={img.caption || `Figura ${img.id}`}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </span>
                    <span className="truncate px-2.5 py-1.5 text-[11px] text-white/75">
                      {img.caption || `Pág. ${img.pageNumber}`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* ───────────── Left: ordered editing options ───────────── */}
      <aside className={`flex w-[300px] shrink-0 flex-col gap-1.5 rounded-2xl p-3 ${t.cardClass}`}>
        {/* Ordered option tabs */}
        <div className="grid shrink-0 grid-cols-5 gap-1">
          {TABS.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setPanel(tb.id)}
              title={`${tb.num}. ${tb.label}`}
              className={`flex flex-col items-center gap-0.5 rounded-xl py-1.5 transition-colors ${
                panel === tb.id ? t.pillActive : t.pillInactive
              }`}
            >
              <tb.Icon className="h-4 w-4" />
              <span className="font-mono-tech text-[9px]">{tb.num}</span>
            </button>
          ))}
        </div>
        <div className="shrink-0 border-b border-white/15 px-1 pt-1 pb-2 text-xs font-semibold">
          {activeTab.num}. {activeTab.label}
        </div>

        {/* 1. Book & cover */}
        {panel === 'book' && (
          <div className="min-h-0 flex-1 space-y-3 overflow-hidden px-1 py-1">
            <div>
              <label className={`mb-1 block text-[11px] font-medium ${t.mutedText}`}>Título</label>
              <input
                type="text"
                value={metadata.title}
                onChange={(e) => onUpdateMetadata({ ...metadata, title: e.target.value })}
                className={`w-full rounded-lg px-2.5 py-1.5 text-xs ${t.inputClass}`}
              />
            </div>
            <div>
              <label className={`mb-1 block text-[11px] font-medium ${t.mutedText}`}>Autor / Cátedra</label>
              <input
                type="text"
                value={metadata.creator}
                onChange={(e) => onUpdateMetadata({ ...metadata, creator: e.target.value })}
                className={`w-full rounded-lg px-2.5 py-1.5 text-xs ${t.inputClass}`}
              />
            </div>

            <div>
              <label className={`mb-1 block text-[11px] font-medium ${t.mutedText}`}>
                Color del libro (portada y estante)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {BOOK_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={c}
                    onClick={() => onUpdateMetadata({ ...metadata, bookColor: c })}
                    className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${
                      metadata.bookColor.toLowerCase() === c.toLowerCase()
                        ? 'border-current'
                        : 'border-transparent'
                    }`}
                    style={{ background: c }}
                  />
                ))}
                <label
                  title="Elegir otro color"
                  className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-current/30"
                  style={{
                    background:
                      'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)',
                  }}
                >
                  <input
                    type="color"
                    value={metadata.bookColor}
                    onChange={(e) => onUpdateMetadata({ ...metadata, bookColor: e.target.value })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>

            <div>
              <label className={`mb-1 block text-[11px] font-medium ${t.mutedText}`}>
                Portada (se guarda en el EPUB)
              </label>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowCover(true)}
                  title="Ver la portada en el lector"
                  className="relative h-[104px] w-[65px] shrink-0 overflow-hidden rounded-md border border-current/20 shadow-md"
                  style={{ background: metadata.bookColor }}
                >
                  {coverUrl ? (
                    <img src={coverUrl} alt="Portada" className="h-full w-full object-cover" />
                  ) : (
                    <span
                      className="flex h-full w-full items-center justify-center p-1 text-center text-[7px] leading-tight font-semibold uppercase"
                      style={{ color: coverTextColor, fontFamily: 'Georgia, serif' }}
                    >
                      {metadata.title}
                    </span>
                  )}
                </button>
                <div className="flex flex-1 flex-col gap-1.5">
                  <button
                    type="button"
                    disabled={coverBusy}
                    onClick={() => coverInputRef.current?.click()}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] disabled:opacity-50 ${t.secondaryBtn}`}
                  >
                    {coverBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                    {coverUrl ? 'Cambiar imagen' : 'Cargar imagen'}
                  </button>
                  <button
                    type="button"
                    disabled={coverBusy || bookImages.length === 0}
                    onClick={() => setCoverPickerOpen(true)}
                    title={bookImages.length === 0 ? 'El libro no tiene imágenes' : 'Usar una imagen del libro como tapa'}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] disabled:opacity-50 ${t.secondaryBtn}`}
                  >
                    <ImagesIcon className="h-3.5 w-3.5" /> Usar imagen del libro
                  </button>
                  {coverUrl && (
                    <button
                      type="button"
                      onClick={onRemoveCover}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] ${t.secondaryBtn}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Quitar imagen
                    </button>
                  )}
                  <p className={`text-[10px] leading-snug ${t.mutedText}`}>
                    {coverUrl
                      ? 'Se recorta a 1600×2560 (formato Kindle).'
                      : 'Sin imagen se genera una portada con el color y el título.'}
                  </p>
                </div>
              </div>
              {coverError && <p className="mt-1 text-[11px] text-red-400">{coverError}</p>}
            </div>
          </div>
        )}

        {/* 2. Table of contents */}
        {panel === 'toc' && (
          <div className="min-h-0 flex-1 overflow-hidden py-1">
            <TocPanel
              t={t}
              chapters={chapters}
              activeIdx={safeChapterIdx}
              onGo={goToChapter}
              onRenameChapter={onRenameChapter}
              onRenameHeading={onUpdateBlockText}
            />
          </div>
        )}

        {/* 3. Text editing */}
        {panel === 'edit' && (
          <div className="min-h-0 flex-1 space-y-3 overflow-hidden px-1 py-1">
            <button
              type="button"
              onClick={() => {
                setEditMode((v) => !v);
                setEditError(null);
              }}
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
                editMode ? t.primaryBtn : t.secondaryBtn
              }`}
            >
              <PenLine className="h-3.5 w-3.5" />
              {editMode ? 'Edición activada · tocá para terminar' : 'Activar edición del documento'}
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={onUndo} disabled={!canUndo} title="Deshacer (Ctrl+Z)" className={fmtBtn}>
                <Undo2 className="h-3.5 w-3.5" /> Deshacer
              </button>
              <button type="button" onClick={onRedo} disabled={!canRedo} title="Rehacer (Ctrl+Shift+Z)" className={fmtBtn}>
                <Redo2 className="h-3.5 w-3.5" /> Rehacer
              </button>
            </div>

            <div>
              <span className={`font-mono-tech mb-1 block text-[10px] font-semibold uppercase tracking-wider ${t.mutedText}`}>
                Formato
              </span>
              <div className="flex gap-1.5" onMouseDown={(e) => e.preventDefault()}>
                <button type="button" disabled={!editMode} title="Negrita (Ctrl+B)" onClick={() => applyFormat('bold')} className={fmtBtn}>
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button type="button" disabled={!editMode} title="Cursiva (Ctrl+I)" onClick={() => applyFormat('italic')} className={fmtBtn}>
                  <Italic className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!editMode}
                  title="Punto y aparte (Enter)"
                  onClick={() => splitParagraph()}
                  className={`${fmtBtn} flex-1`}
                >
                  <Pilcrow className="h-3.5 w-3.5" /> Punto y aparte
                </button>
              </div>
            </div>

            <ul className={`space-y-1 text-[11px] leading-snug ${t.mutedText}`}>
              <li><strong className="text-white">Clic</strong> en un texto para editarlo · <strong className="text-white">Esc</strong> cancela</li>
              <li><strong className="text-white">Enter</strong> punto y aparte · <strong className="text-white">Retroceso</strong> al inicio une párrafos</li>
              <li><strong className="text-white">Marcá</strong> un fragmento: formato, IA o agregar gráfico/imagen</li>
              <li><strong className="text-white">Ctrl+Z</strong> deshace · <strong className="text-white">Ctrl+Shift+Z</strong> rehace</li>
            </ul>

            {(busyKind || editError || editNotice) && (
              <div className={`rounded-lg px-2.5 py-2 text-[11px] ${editError ? 'border border-red-500/40 bg-red-500/10 text-red-400' : t.cardSubtleClass}`}>
                {busyKind ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {busyKind === 'upload'
                      ? 'Procesando imagen...'
                      : busyKind === 'chart'
                        ? 'Generando gráfico...'
                        : `Generando ilustración (${getIllustrationStyle(illustrationStyle).label})...`}
                  </span>
                ) : editError ? (
                  editError
                ) : (
                  <span className="flex items-start gap-1.5">
                    <span className="flex-1">{editNotice}</span>
                    <button type="button" onClick={() => setEditNotice(null)} aria-label="Cerrar aviso">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* 4. AI assistant */}
        {panel === 'ai' && currentChapter && (
          <div className="min-h-0 flex-1 overflow-hidden px-1 py-1">
            <AgentPanel
              t={t}
              embedded
              hasApiKey={hasApiKey}
              target={agentTarget}
              onClearTarget={() => setAgentTarget(null)}
              scope={agentScope}
              onScopeChange={setAgentScope}
              chapterTitle={currentChapter.title}
              chapterCount={chapters.length}
              focusSignal={agentFocusSignal}
              onRun={runAgent}
            />
          </div>
        )}

        {/* 5. Reading options */}
        {panel === 'reading' && (
          <div className="min-h-0 flex-1 space-y-3 px-1 py-1.5">
            <div>
              <span className={`mb-1 block text-[11px] font-medium ${t.mutedText}`}>Tamaño de letra</span>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => adjustFont(-0.1)} disabled={fontSizeEm <= 0.85} className={fmtBtn}>
                  A<Minus className="h-3 w-3" />
                </button>
                <span className={`font-mono-tech flex-1 text-center text-[11px] font-semibold ${t.titleText}`}>
                  {fontSizeEm.toFixed(2)}em
                </span>
                <button type="button" onClick={() => adjustFont(0.1)} disabled={fontSizeEm >= 1.8} className={fmtBtn}>
                  A<Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
            <div>
              <span className={`mb-1 block text-[11px] font-medium ${t.mutedText}`}>Interlineado</span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { val: 1.3 as LineHeightPreset, label: 'Compacto' },
                    { val: 1.5 as LineHeightPreset, label: 'Normal' },
                    { val: 1.8 as LineHeightPreset, label: 'Amplio' },
                  ] as const
                ).map((lh) => (
                  <button
                    key={lh.val}
                    type="button"
                    onClick={() => setLineHeight(lh.val)}
                    className={`rounded-lg px-2 py-1.5 text-[11px] ${lineHeight === lh.val ? t.pillActive : t.pillInactive}`}
                  >
                    {lh.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className={`mb-1 block text-[11px] font-medium ${t.mutedText}`}>Pantalla</span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'white' as ReaderTheme, label: 'Blanco' },
                    { id: 'sepia' as ReaderTheme, label: 'Sepia' },
                    { id: 'night' as ReaderTheme, label: 'Noche' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setReaderTheme(p.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] ${
                      readerTheme === p.id ? t.pillActive : t.pillInactive
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full border border-current/40" style={{ background: PAPER[p.id].bg }} />
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <p className={`text-[11px] ${t.mutedText}`}>
              Pasá de página con las flechas del teclado, la rueda del mouse, los botones al costado o tocando los bordes
              de la pantalla.
            </p>
          </div>
        )}

        {/* Export footer */}
        <div className="mt-auto space-y-1.5 border-t border-current/12 pt-2.5">
          <div className={`font-mono-tech text-center text-[10px] ${t.mutedText}`}>
            {chapters.length} cap · {totalWords.toLocaleString('es-AR')} pal. · {visualStats.totalImgs} fig.
            {visualStats.aiImgs > 0 ? ` (${visualStats.aiImgs} IA)` : ''}
          </div>
          <button
            type="button"
            disabled={isDownloading}
            onClick={onDownloadEpub}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs disabled:opacity-60 ${t.primaryBtn}`}
          >
            {isDownloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {isDownloading ? 'Empaquetando EPUB 3...' : 'Descargar .epub'}
          </button>
          <button
            type="button"
            disabled={isSavingLibrary}
            onClick={onSaveToLibrary}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-1.5 text-xs disabled:opacity-60 ${t.secondaryBtn}`}
          >
            {isSavingLibrary ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LibraryIcon className="h-3.5 w-3.5" />}
            Guardar en biblioteca
          </button>
          {libraryStatus && <p className={`text-center text-[10px] ${t.mutedText}`}>{libraryStatus}</p>}
        </div>
      </aside>

      {/* ───────────── Center: the e-reader device ───────────── */}
      <div ref={stageRef} className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center gap-4 overflow-hidden">
        {(busyKind || editError || editNotice) && panel !== 'edit' && (
          <div
            className={`absolute top-2 left-1/2 z-20 max-w-[min(560px,90%)] -translate-x-1/2 rounded-2xl px-3 py-1 text-[11px] shadow-lg ${
              editError ? 'bg-red-600 text-white' : t.cardClass
            }`}
          >
            {busyKind ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" /> Generando visual...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                {editError ?? editNotice}
                <button
                  type="button"
                  onClick={() => {
                    setEditError(null);
                    setEditNotice(null);
                  }}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={prevPage}
          disabled={!hasPrev}
          title="Página anterior (←)"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-25 ${t.cardClass}`}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        {devW > 0 && (
          <div
            onWheel={onDeviceWheel}
            className="relative shrink-0"
            style={{
              width: devW,
              height: devH,
              padding: `${bezelTop}px ${bezelSide}px ${bezelBottom}px`,
              borderRadius: devW * 0.05,
              background: 'linear-gradient(160deg, #26272b 0%, #111214 55%, #0a0a0b 100%)',
              border: '2px solid #000',
              boxShadow:
                '0 24px 60px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.08), inset 0 0 0 1px rgba(255,255,255,.03)',
            }}
          >
            {/* Screen */}
            <div
              className="relative flex h-full w-full flex-col overflow-hidden"
              style={{
                background: paper.bg,
                color: paper.fg,
                borderRadius: Math.max(2, devW * 0.006),
                boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.35), inset 0 2px 6px rgba(0,0,0,.18)',
                fontSize: baseFontPx,
                ['--paper' as string]: paper.bg,
              }}
            >
              {/* Header */}
              <div
                className="flex shrink-0 items-center justify-center truncate px-[8%] text-center"
                style={{ height: '2.6em', fontSize: '0.62em', opacity: 0.55, fontFamily: 'var(--font-sans)' }}
              >
                {metadata.title}
              </div>

              {/* Paginated text */}
              <div className="min-h-0 flex-1" style={{ padding: '0 8%' }}>
                <div
                  ref={screenRef}
                  onScroll={onScreenScroll}
                  onClick={onScreenClick}
                  className="h-full w-full overflow-hidden"
                >
                  {currentChapter ? (
                    <article
                      ref={articleRef}
                      className="kindle-article"
                      data-chapter-id={currentChapter.id}
                      onMouseUp={() => setTimeout(updateSelection, 0)}
                      onKeyUp={(e) => {
                        if (e.shiftKey || e.key.startsWith('Arrow')) updateSelection();
                      }}
                      onInput={() => recomputePages()}
                      style={{
                        height: screenSize.h || '100%',
                        width: screenSize.w || '100%',
                        columnWidth: screenSize.w ? `${screenSize.w}px` : undefined,
                        columnGap: `${COL_GAP}px`,
                        columnFill: 'auto',
                        lineHeight,
                        fontFamily: 'Georgia, "Bookerly", "Times New Roman", serif',
                        textAlign: 'justify',
                        hyphens: 'auto',
                      }}
                    >
                          <h1
                            key={`title:${currentChapter.id}:${currentChapter.title}`}
                            {...(editMode
                              ? {
                                  contentEditable: true as const,
                                  suppressContentEditableWarning: true,
                                  className: 'folio-editable',
                                  onBlur: (e: React.FocusEvent<HTMLElement>) => {
                                    const edited = normalizeEditedText(e.currentTarget.innerText);
                                    if (edited && edited !== currentChapter.title) {
                                      onRenameChapter(currentChapter.id, edited);
                                    } else {
                                      e.currentTarget.innerText = currentChapter.title;
                                    }
                                  },
                                  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
                                    if (e.key === 'Enter' || e.key === 'Escape') {
                                      e.preventDefault();
                                      if (e.key === 'Escape') e.currentTarget.innerText = currentChapter.title;
                                      e.currentTarget.blur();
                                    }
                                  },
                                }
                              : {})}
                            style={{
                              fontFamily: 'var(--font-sans)',
                              fontSize: '1.65em',
                              lineHeight: 1.2,
                              fontWeight: 700,
                              marginBottom: '0.75em',
                            }}
                          >
                            {currentChapter.title}
                          </h1>

                          {currentChapter.blocks.map((blk, blkIdx) => {
                            const chId = currentChapter.id;
                            const total = currentChapter.blocks.length;
                            // Remount editable nodes when their text changes so React never
                            // reconciles against DOM the user mutated.
                            const rkey = `${blk.id}:${blk.text}`;
                            const tools = blockControls(chId, blk.id, blkIdx, total);
                            if (!editMode && blk.type !== 'image' && !blk.text.trim()) return null;

                            if (blk.type === 'h2') {
                              return (
                                <div key={rkey} className="folio-block" data-block-id={blk.id}>
                                  <h2
                                    id={`preview-${blk.id}`}
                                    {...editableProps(chId, blk.id, blk.text)}
                                    style={{
                                      fontFamily: 'var(--font-sans)',
                                      fontSize: '1.25em',
                                      lineHeight: 1.3,
                                      fontWeight: 600,
                                      marginTop: '1.3em',
                                      marginBottom: '0.5em',
                                    }}
                                  >
                                    {editMode ? blk.text : renderInlineFormatted(blk.text)}
                                  </h2>
                                  {tools}
                                </div>
                              );
                            }

                            if (blk.type === 'list-item') {
                              const stripped = stripBullet(blk.text);
                              const prefix = blk.text.slice(0, blk.text.length - stripped.length) || '- ';
                              return (
                                <div
                                  key={rkey}
                                  className="folio-block"
                                  data-block-id={blk.id}
                                  style={{
                                    display: 'flex',
                                    gap: '0.55em',
                                    marginLeft: '0.8em',
                                    marginBottom: '0.45em',
                                  }}
                                >
                                  <span aria-hidden="true" contentEditable={false}>•</span>
                                  <span
                                    style={{ flex: 1 }}
                                    {...editableProps(chId, blk.id, blk.text, prefix, stripped)}
                                  >
                                    {editMode ? stripped : renderInlineFormatted(stripped)}
                                  </span>
                                  {tools}
                                </div>
                              );
                            }

                            if (blk.type === 'blockquote') {
                              return (
                                <div key={rkey} className="folio-block" data-block-id={blk.id}>
                                  <blockquote
                                    {...editableProps(chId, blk.id, blk.text)}
                                    style={{
                                      margin: '1em 0 1em 0.8em',
                                      paddingLeft: '0.9em',
                                      borderLeft: '0.2em solid currentColor',
                                      fontStyle: 'italic',
                                      opacity: 0.9,
                                    }}
                                  >
                                    {editMode ? blk.text : renderInlineFormatted(blk.text)}
                                  </blockquote>
                                  {tools}
                                </div>
                              );
                            }

                            if (blk.type === 'image') {
                              const img = blk.imageId ? imagesById.get(blk.imageId) : undefined;
                              if (!img) return null;
                              const captionKey = `cap:${blk.id}`;
                              return (
                                <figure
                                  key={blk.id}
                                  className="folio-block"
                                  data-block-id={blk.id}
                                  style={{
                                    margin: '1.2em 0',
                                    textAlign: 'center',
                                    userSelect: editMode ? 'none' : undefined,
                                    outline: editMode ? '1px dashed rgba(127,127,127,.45)' : undefined,
                                    outlineOffset: '6px',
                                    borderRadius: '4px',
                                  }}
                                >
                                  <PreviewImage img={img} />
                                  {editMode && editingKey === captionKey ? (
                                    <span
                                      className="font-sans"
                                      style={{ display: 'flex', gap: '0.4em', marginTop: '0.45em', fontSize: '0.75em' }}
                                    >
                                      <input
                                        autoFocus
                                        value={captionDraft}
                                        placeholder="Epígrafe de la figura"
                                        onChange={(e) => setCaptionDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            onUpdateImageCaption(img.id, captionDraft);
                                            setEditingKey(null);
                                          }
                                          if (e.key === 'Escape') setEditingKey(null);
                                        }}
                                        onBlur={() => {
                                          onUpdateImageCaption(img.id, captionDraft);
                                          setEditingKey(null);
                                        }}
                                        style={{
                                          flex: 1,
                                          padding: '0.3em 0.6em',
                                          borderRadius: '6px',
                                          border: '1px solid rgba(127,127,127,.5)',
                                          background: 'transparent',
                                          color: 'inherit',
                                        }}
                                      />
                                    </span>
                                  ) : (
                                    <figcaption
                                      className="font-mono-tech"
                                      title={editMode ? 'Clic para editar el epígrafe' : undefined}
                                      onClick={
                                        editMode
                                          ? () => {
                                              setCaptionDraft(img.caption ?? '');
                                              setEditingKey(captionKey);
                                            }
                                          : undefined
                                      }
                                      style={{
                                        fontSize: '0.72em',
                                        marginTop: '0.45em',
                                        opacity: 0.65,
                                        cursor: editMode ? 'text' : undefined,
                                      }}
                                    >
                                      {img.caption ? img.caption : `Figura · Pág. ${img.pageNumber}`}
                                      {editMode ? ` · ${img.tag}` : ''}
                                    </figcaption>
                                  )}
                                  {editMode && (
                                    <div
                                      className="font-sans"
                                      style={{ display: 'flex', justifyContent: 'center', gap: '0.5em', marginTop: '0.6em' }}
                                    >
                                      <button
                                        type="button"
                                        disabled={blkIdx === 0}
                                        onClick={() => onMoveBlock(chId, blk.id, -1)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-current/25 px-2 py-1 text-[11px] opacity-80 hover:opacity-100 disabled:opacity-30"
                                      >
                                        <ArrowUp className="h-3 w-3" /> Subir
                                      </button>
                                      <button
                                        type="button"
                                        disabled={blkIdx === total - 1}
                                        onClick={() => onMoveBlock(chId, blk.id, 1)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-current/25 px-2 py-1 text-[11px] opacity-80 hover:opacity-100 disabled:opacity-30"
                                      >
                                        <ArrowDown className="h-3 w-3" /> Bajar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onDeleteBlock(chId, blk.id)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/50 px-2 py-1 text-[11px] text-red-500 hover:bg-red-500/10"
                                      >
                                        <Trash2 className="h-3 w-3" /> Quitar del documento
                                      </button>
                                    </div>
                                  )}
                                </figure>
                              );
                            }

                            return (
                              <div key={rkey} className="folio-block" data-block-id={blk.id}>
                                <p
                                  {...editableProps(chId, blk.id, blk.text)}
                                  style={{ marginBottom: '0.85em' }}
                                >
                                  {editMode ? blk.text : renderInlineFormatted(blk.text)}
                                </p>
                                {tools}
                              </div>
                            );
                          })}
                    </article>
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm opacity-60">
                      No hay contenido para mostrar todavía.
                    </div>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div
                className="flex shrink-0 items-center justify-between px-[8%]"
                style={{ height: '2.8em', fontSize: '0.58em', opacity: 0.6, fontFamily: 'var(--font-sans)' }}
              >
                <span className="truncate pr-2">
                  Cap. {safeChapterIdx + 1} de {chapters.length}
                </span>
                <span className="shrink-0">
                  Pág. {pageIdx + 1} de {pageCount} · {progressPct}%
                </span>
              </div>

              {/* Cover screen */}
              {showCover && (
                <button
                  type="button"
                  onClick={nextPage}
                  title="Abrir el libro"
                  className="absolute inset-0 z-10 block h-full w-full overflow-hidden"
                  style={{ background: metadata.bookColor }}
                >
                  {coverUrl ? (
                    <img src={coverUrl} alt="Portada" className="h-full w-full object-cover" />
                  ) : (
                    <span
                      className="flex h-full w-full flex-col items-center justify-center gap-[1.2em] px-[12%] text-center"
                      style={{ color: coverTextColor, fontFamily: 'Georgia, serif' }}
                    >
                      <span style={{ fontSize: '1.7em', fontWeight: 600, lineHeight: 1.2, textTransform: 'uppercase' }}>
                        {metadata.title}
                      </span>
                      <span style={{ width: '2.5em', height: 3, background: 'currentColor', opacity: 0.7 }} />
                      {metadata.creator && <span style={{ fontSize: '0.85em', opacity: 0.85 }}>{metadata.creator}</span>}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={nextPage}
          disabled={!hasNext}
          title="Página siguiente (→)"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-25 ${t.cardClass}`}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {selection &&
        createPortal(
          <div
            onMouseDown={(e) => e.preventDefault()}
            style={{
              position: 'fixed',
              top: Math.max(8, selection.top - 46),
              left: selection.left,
              transform: 'translateX(-50%)',
              zIndex: 1000,
            }}
            className={`flex items-center gap-1 rounded-xl p-1 text-xs shadow-2xl ${t.cardClass}`}
          >
            {editMode && getActiveEditable() && (
              <>
                <button
                  type="button"
                  title="Negrita (Ctrl+B)"
                  onClick={() => applyFormat('bold')}
                  className={`inline-flex items-center rounded-lg px-2 py-1.5 ${t.secondaryBtn}`}
                >
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Cursiva (Ctrl+I)"
                  onClick={() => applyFormat('italic')}
                  className={`inline-flex items-center rounded-lg px-2 py-1.5 ${t.secondaryBtn}`}
                >
                  <Italic className="h-3.5 w-3.5" />
                </button>
                <span className="mx-0.5 h-5 w-px bg-current opacity-20" />
              </>
            )}
            <button
              type="button"
              disabled={Boolean(busyKind)}
              title="Pedirle a la IA que modifique el fragmento marcado"
              onClick={() => {
                openAgentForSelection(selection);
                window.getSelection()?.removeAllRanges();
                setSelection(null);
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 disabled:opacity-40 ${t.primaryBtn}`}
            >
              <Bot className="h-3.5 w-3.5" /> Pedir a IA
            </button>
            <span className="mx-0.5 h-5 w-px bg-current opacity-20" />
            <span className={`hidden px-1 text-[10px] lg:inline ${t.mutedText}`}>Agregar debajo:</span>
            <button
              type="button"
              disabled={Boolean(busyKind) || !hasApiKey}
              title={hasApiKey ? 'Generar un gráfico con IA sobre el texto marcado' : 'Requiere API Key de Gemini'}
              onClick={() => handleToolbarAction('chart')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 disabled:opacity-40 ${t.secondaryBtn}`}
            >
              <BarChart3 className="h-3.5 w-3.5" /> Gráfico IA
            </button>
            <button
              type="button"
              disabled={Boolean(busyKind) || !hasApiKey}
              title={hasApiKey ? 'Generar una ilustración con IA sobre el texto marcado (elegí un estilo)' : 'Requiere API Key de Gemini'}
              onClick={() => handleToolbarAction('image')}
              aria-expanded={stylePickerOpen}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 disabled:opacity-40 ${
                stylePickerOpen ? t.pillActive : t.secondaryBtn
              }`}
            >
              Ilustración IA
              <ChevronDown className={`h-3 w-3 transition-transform ${stylePickerOpen ? 'rotate-180' : ''}`} />
            </button>
            <button
              type="button"
              disabled={Boolean(busyKind)}
              title="Subir una imagen desde tu computadora"
              onClick={() => handleToolbarAction('upload')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 disabled:opacity-40 ${t.secondaryBtn}`}
            >
              <ImagePlus className="h-3.5 w-3.5" /> Subir imagen
            </button>

            {stylePickerOpen && (
              <div
                role="menu"
                aria-label="Estilo de la ilustración"
                className={`absolute top-full right-0 mt-2 w-[340px] rounded-xl p-3 shadow-2xl ${t.cardClass}`}
              >
                <p className="mb-2 px-0.5 text-[11px] font-medium text-white/70">Elegí un estilo</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {ILLUSTRATION_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      role="menuitem"
                      onClick={() => handlePickIllustrationStyle(st.id)}
                      className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors ${
                        st.id === illustrationStyle
                          ? 'border-white/70 bg-white/15 text-white'
                          : 'border-white/10 text-white/85 hover:border-white/40 hover:bg-white/10'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-6 w-6 shrink-0 rounded-md border border-white/25"
                        style={{ background: st.swatch }}
                      />
                      <span className="truncate">{st.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
};
