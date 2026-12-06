import JSZip from 'jszip';
import type { Chapter, DocumentBlock, ExtractedImage } from '../../types/studio';

export interface ImportedEpub {
  chapters: Chapter[];
  images: ExtractedImage[];
  metadata: { title: string; creator: string; language: string };
  coverBlob?: Blob;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function resolvePath(baseFile: string, href: string): string {
  const parts = baseFile.split('/');
  parts.pop();
  for (const seg of decodeURIComponent(href.split('#')[0]).split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/** Converts inline XHTML back into the editor's light Markdown (**bold**, *italic*). */
function inlineToMarkdown(node: Node): string {
  let out = '';
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      out += child.textContent ?? '';
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const el = child as Element;
    const tag = el.localName.toLowerCase();
    const inner = inlineToMarkdown(el);
    if (tag === 'strong' || tag === 'b') out += inner.trim() ? `**${inner}**` : inner;
    else if (tag === 'em' || tag === 'i') out += inner.trim() ? `*${inner}*` : inner;
    else if (tag === 'code') out += `\`${inner}\``;
    else if (tag === 'br') out += ' ';
    else out += inner;
  });
  return out.replace(/\s+/g, ' ');
}

/**
 * Re-imports an EPUB (as produced by this studio, but tolerant of others)
 * into editable chapters + images.
 */
export async function importEpub(epub: Blob): Promise<ImportedEpub> {
  const zip = await JSZip.loadAsync(epub);
  const parser = new DOMParser();

  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  const opfPath =
    containerXml &&
    parser
      .parseFromString(containerXml, 'application/xml')
      .getElementsByTagName('rootfile')[0]
      ?.getAttribute('full-path');
  if (!opfPath) throw new Error('El EPUB no tiene un content.opf válido.');
  const opfXml = await zip.file(opfPath)?.async('string');
  if (!opfXml) throw new Error('No se pudo leer el content.opf del EPUB.');
  const opf = parser.parseFromString(opfXml, 'application/xml');

  const dc = (name: string) =>
    opf.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', name)[0]?.textContent?.trim() ?? '';

  const manifest = new Map<string, { href: string; type: string; props: string }>();
  for (const item of Array.from(opf.getElementsByTagName('item'))) {
    manifest.set(item.getAttribute('id') ?? '', {
      href: item.getAttribute('href') ?? '',
      type: item.getAttribute('media-type') ?? '',
      props: item.getAttribute('properties') ?? '',
    });
  }

  // Cover image (EPUB 3 property or EPUB 2 <meta name="cover">)
  let coverId = Array.from(manifest.entries()).find(([, m]) => m.props.includes('cover-image'))?.[0];
  if (!coverId) {
    coverId =
      Array.from(opf.getElementsByTagName('meta'))
        .find((m) => m.getAttribute('name') === 'cover')
        ?.getAttribute('content') ?? undefined;
  }
  let coverBlob: Blob | undefined;
  const coverItem = coverId ? manifest.get(coverId) : undefined;
  if (coverItem) {
    const f = zip.file(resolvePath(opfPath, coverItem.href));
    if (f) coverBlob = new Blob([await f.async('arraybuffer')], { type: coverItem.type || 'image/jpeg' });
  }

  const spineIds = Array.from(opf.getElementsByTagName('itemref')).map(
    (r) => r.getAttribute('idref') ?? '',
  );

  const chapters: Chapter[] = [];
  const images: ExtractedImage[] = [];
  const imageByPath = new Map<string, ExtractedImage>();
  let blockCounter = 0;
  let importIdx = 0;

  const loadImage = async (path: string, caption?: string): Promise<ExtractedImage | null> => {
    const existing = imageByPath.get(path);
    if (existing) return existing;
    const f = zip.file(path);
    if (!f) return null;
    const blob = new Blob([await f.async('arraybuffer')], { type: 'image/png' });
    const base = path.split('/').pop()!.replace(/\.[a-z0-9]+$/i, '');
    const id = /^img_[a-z0-9_]+$/i.test(base) ? base : `img_import_${String(++importIdx).padStart(2, '0')}`;
    const tag = `[${id.toUpperCase()}]`;
    const dims = await new Promise<{ w: number; h: number }>((resolve) => {
      const url = URL.createObjectURL(blob);
      const el = new Image();
      el.onload = () => {
        resolve({ w: el.naturalWidth, h: el.naturalHeight });
        URL.revokeObjectURL(url);
      };
      el.onerror = () => {
        resolve({ w: 0, h: 0 });
        URL.revokeObjectURL(url);
      };
      el.src = url;
    });
    const img: ExtractedImage = {
      id,
      tag,
      pageNumber: 1,
      x: 0,
      y: 0,
      yRatio: 0.5,
      width: dims.w,
      height: dims.h,
      blob,
      objectUrl: URL.createObjectURL(blob),
      base64: await blobToBase64(blob),
      mimeType: 'image/png',
      selected: true,
      source: id.startsWith('img_gen_') ? 'ai-chart' : id.startsWith('img_user_') ? 'user' : 'pdf',
      caption: caption || undefined,
      userAdded: id.startsWith('img_user_') || id.startsWith('img_import_') || undefined,
    };
    imageByPath.set(path, img);
    images.push(img);
    return img;
  };

  for (const idref of spineIds) {
    const item = manifest.get(idref);
    if (!item || idref === coverId || item.props.includes('nav') || idref === 'cover') continue;
    if (!/x?html/.test(item.type)) continue;
    const chapterPath = resolvePath(opfPath, item.href);
    const xhtml = await zip.file(chapterPath)?.async('string');
    if (!xhtml) continue;
    const doc = parser.parseFromString(xhtml, 'application/xhtml+xml');
    const body = doc.getElementsByTagName('body')[0];
    if (!body || body.getAttribute('epub:type') === 'cover') continue;

    const blocks: DocumentBlock[] = [];
    let title = '';
    const push = (type: DocumentBlock['type'], text: string, extra?: Partial<DocumentBlock>) => {
      const clean = text.trim();
      if (!clean && type !== 'image') return;
      blocks.push({ id: `imp_${++blockCounter}`, type, text: clean, pageNumber: 1, ...extra });
    };

    const walk = async (el: Element) => {
      for (const child of Array.from(el.children)) {
        const tag = child.localName.toLowerCase();
        if (tag === 'h1') {
          if (!title && blocks.length === 0) title = inlineToMarkdown(child).trim();
          else push('h2', inlineToMarkdown(child));
        } else if (/^h[2-6]$/.test(tag)) {
          push('h2', inlineToMarkdown(child));
        } else if (tag === 'p') {
          const img = child.getElementsByTagName('img')[0];
          if (img && !inlineToMarkdown(child).trim()) await walk(child);
          else push('p', inlineToMarkdown(child));
        } else if (tag === 'ul' || tag === 'ol') {
          let n = 0;
          for (const li of Array.from(child.children)) {
            if (li.localName.toLowerCase() !== 'li') continue;
            n++;
            const prefix = tag === 'ol' ? `${n}. ` : '- ';
            push('list-item', prefix + inlineToMarkdown(li).trim());
          }
        } else if (tag === 'blockquote') {
          push('blockquote', inlineToMarkdown(child));
        } else if (tag === 'figure' || tag === 'img') {
          const imgEl = tag === 'img' ? child : child.getElementsByTagName('img')[0];
          const src = imgEl?.getAttribute('src');
          if (src) {
            const caption =
              child.getElementsByTagName('figcaption')[0]?.textContent?.trim() ||
              imgEl?.getAttribute('alt')?.trim();
            const img = await loadImage(resolvePath(chapterPath, src), caption);
            if (img) push('image', img.tag, { imageId: img.id });
          }
        } else if (['div', 'section', 'article', 'main', 'header', 'footer', 'aside'].includes(tag)) {
          await walk(child);
        } else {
          const text = inlineToMarkdown(child);
          if (text.trim()) push('p', text);
        }
      }
    };
    await walk(body);

    if (!title && blocks.length === 0) continue;
    chapters.push({
      id: `chapter-${chapters.length + 1}`,
      title: title || `Capítulo ${chapters.length + 1}`,
      blocks,
    });
  }

  if (chapters.length === 0) throw new Error('No se encontró contenido editable en el EPUB.');

  return {
    chapters,
    images,
    metadata: { title: dc('title'), creator: dc('creator'), language: dc('language') || 'es' },
    coverBlob,
  };
}
