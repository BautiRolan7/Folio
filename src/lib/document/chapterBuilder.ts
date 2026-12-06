import type { Chapter, DocumentBlock, ExtractedImage } from '../../types/studio';

/**
 * Splits a stream of DocumentBlocks into Chapter objects at each `h1` boundary.
 * Filters image blocks against `allowedImageIds`.
 */
export function buildChaptersFromBlocks(
  blocks: DocumentBlock[],
  allowedImageIds: Set<string>,
  fallbackTitle: string,
): Chapter[] {
  const chapters: Chapter[] = [];
  let currentChapter: Chapter | null = null;
  let chapterIdx = 0;

  const ensureChapter = (title: string) => {
    if (!currentChapter) {
      chapterIdx++;
      currentChapter = {
        id: `chapter-${chapterIdx}`,
        title: title || `Capítulo ${chapterIdx}`,
        blocks: [],
      };
      chapters.push(currentChapter);
    }
  };

  for (const blk of blocks) {
    if (blk.type === 'image') {
      if (!blk.imageId || !allowedImageIds.has(blk.imageId)) continue;
      ensureChapter(fallbackTitle);
      currentChapter!.blocks.push(blk);
      continue;
    }

    if (blk.type === 'h1') {
      // Start a new chapter only if the current chapter already has content
      if (!currentChapter || currentChapter.blocks.length > 0) {
        chapterIdx++;
        currentChapter = {
          id: `chapter-${chapterIdx}`,
          title: blk.text.trim() || `Capítulo ${chapterIdx}`,
          blocks: [],
        };
        chapters.push(currentChapter);
      } else {
        currentChapter.title = blk.text.trim() || currentChapter.title;
      }
      continue;
    }

    ensureChapter(fallbackTitle);
    currentChapter!.blocks.push(blk);
  }

  // Fallback if document had zero blocks
  if (chapters.length === 0) {
    chapters.push({
      id: 'chapter-1',
      title: fallbackTitle,
      blocks: [],
    });
  }

  return chapters;
}

const IMG_TAG_REGEX = /\[IMG_((?:GEN_|USER_)?\d+)\]/gi;

function normalizeImgId(suffix: string): string {
  const upper = suffix.toUpperCase();
  if (upper.startsWith('GEN_')) {
    const num = upper.slice(4).padStart(2, '0');
    return `img_gen_${num}`;
  }
  if (upper.startsWith('USER_')) {
    const num = upper.slice(5).padStart(2, '0');
    return `img_user_${num}`;
  }
  return `img_${upper.padStart(2, '0')}`;
}

/**
 * Parses clean Markdown returned by Gemini into DocumentBlock[],
 * extracting any [IMG_XX] markers into image blocks right below the preceding paragraph.
 */
export function parseMarkdownToBlocks(
  markdown: string,
  imagesById: Map<string, ExtractedImage>,
  allowedImageIds: Set<string>,
): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');

  let paraBuffer: string[] = [];
  let counter = 0;

  const pushTextWithInlineImages = (
    type: DocumentBlock['type'],
    rawText: string,
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;

    const extractedTags: string[] = [];
    const cleanedText = trimmed
      .replace(IMG_TAG_REGEX, (_, suffix: string) => {
        extractedTags.push(normalizeImgId(suffix));
        return '';
      })
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (cleanedText) {
      counter++;
      blocks.push({
        id: `ai_blk_${counter}`,
        type,
        text: cleanedText,
        pageNumber: 1,
      });
    }

    for (const imgId of extractedTags) {
      if (allowedImageIds.has(imgId) && imagesById.has(imgId)) {
        counter++;
        blocks.push({
          id: `ai_blk_${counter}`,
          type: 'image',
          text: `[${imgId.toUpperCase()}]`,
          imageId: imgId,
          pageNumber: 1,
        });
      }
    }
  };

  const flushParagraph = () => {
    if (paraBuffer.length === 0) return;
    pushTextWithInlineImages('p', paraBuffer.join(' '));
    paraBuffer = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      flushParagraph();
      continue;
    }

    // Standalone [IMG_XX] or [IMG_GEN_XX] tag line
    const pureImgMatch = line.match(/^\[IMG_((?:GEN_|USER_)?\d+)\]$/i);
    if (pureImgMatch) {
      flushParagraph();
      const imgId = normalizeImgId(pureImgMatch[1]);
      if (allowedImageIds.has(imgId) && imagesById.has(imgId)) {
        counter++;
        blocks.push({
          id: `ai_blk_${counter}`,
          type: 'image',
          text: `[${imgId.toUpperCase()}]`,
          imageId: imgId,
          pageNumber: 1,
        });
      }
      continue;
    }

    // Headings
    if (line.startsWith('# ') && !line.startsWith('## ')) {
      flushParagraph();
      pushTextWithInlineImages('h1', line.slice(2));
      continue;
    }
    if (line.startsWith('## ')) {
      flushParagraph();
      pushTextWithInlineImages('h2', line.slice(3));
      continue;
    }
    if (line.startsWith('### ')) {
      flushParagraph();
      pushTextWithInlineImages('h2', line.slice(4));
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      flushParagraph();
      pushTextWithInlineImages('blockquote', line.slice(2));
      continue;
    }

    // Bullet or numbered list
    if (/^([-*•]|\d+[.)])\s+/.test(line)) {
      flushParagraph();
      pushTextWithInlineImages('list-item', line);
      continue;
    }

    paraBuffer.push(line);
  }

  flushParagraph();
  return blocks;
}

export function countChapterWords(chapters: Chapter[]): number {
  let total = 0;
  for (const ch of chapters) {
    total += ch.title.split(/\s+/).filter(Boolean).length;
    for (const blk of ch.blocks) {
      if (blk.type !== 'image') {
        total += blk.text.split(/\s+/).filter(Boolean).length;
      }
    }
  }
  return total;
}
