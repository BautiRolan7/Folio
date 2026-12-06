import type { DocumentBlock, ExtractedImage } from '../../types/studio';
import { parseMarkdownToBlocks } from './chapterBuilder';

const BULLET_RE = /^([•●▪◦▸‣\-*]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/;

/** Serializes preview blocks to Markdown (optionally preceded by a chapter title). */
export function serializeBlocksToMarkdown(
  blocks: DocumentBlock[],
  imagesById: Map<string, ExtractedImage>,
  chapterTitle?: string,
): string {
  const out: string[] = [];
  if (chapterTitle) out.push(`# ${chapterTitle}`);
  for (const blk of blocks) {
    const text = blk.text.trim();
    switch (blk.type) {
      case 'image': {
        const img = blk.imageId ? imagesById.get(blk.imageId) : undefined;
        if (img) out.push(img.tag);
        break;
      }
      case 'h1':
      case 'h2':
        if (text) out.push(`## ${text}`);
        break;
      case 'blockquote':
        if (text) out.push(`> ${text}`);
        break;
      case 'list-item':
        if (text) out.push(BULLET_RE.test(text) ? text : `- ${text}`);
        break;
      default:
        if (text) out.push(text);
    }
  }
  return out.join('\n\n');
}

/**
 * Parses the assistant's Markdown back into blocks with fresh unique ids.
 * Images present in the original range that the AI dropped are appended
 * at the end unless `allowImageRemoval` is set.
 */
export function markdownToReplacementBlocks(params: {
  markdown: string;
  originalBlocks: DocumentBlock[];
  imagesById: Map<string, ExtractedImage>;
  allowImageRemoval: boolean;
}): { title?: string; blocks: DocumentBlock[] } {
  const { markdown, originalBlocks, imagesById, allowImageRemoval } = params;

  const originalImageIds = new Set(
    originalBlocks.filter((b) => b.type === 'image' && b.imageId).map((b) => b.imageId!),
  );

  const parsed = parseMarkdownToBlocks(markdown, imagesById, originalImageIds);
  const stamp = Date.now().toString(36);
  const pageNumber = originalBlocks[0]?.pageNumber ?? 1;

  let title: string | undefined;
  const blocks: DocumentBlock[] = [];
  const seenImages = new Set<string>();

  parsed.forEach((blk, i) => {
    if (blk.type === 'h1') {
      if (title === undefined && blocks.length === 0) {
        title = blk.text;
        return;
      }
      blk = { ...blk, type: 'h2' };
    }
    if (blk.type === 'image') {
      if (!blk.imageId || seenImages.has(blk.imageId)) return;
      seenImages.add(blk.imageId);
    }
    blocks.push({ ...blk, id: `agent_${stamp}_${i}`, pageNumber });
  });

  if (!allowImageRemoval) {
    for (const orig of originalBlocks) {
      if (orig.type === 'image' && orig.imageId && !seenImages.has(orig.imageId)) {
        blocks.push(orig);
      }
    }
  }

  return { title, blocks };
}
