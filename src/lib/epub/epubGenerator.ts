import JSZip from 'jszip';
import type { Chapter, DocumentBlock, EpubMetadata, ExtractedImage } from '../../types/studio';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Converts basic inline Markdown (**bold**, *italic*, `code`) into safe, valid XHTML.
 */
function formatInlineXhtml(text: string): string {
  // First escape all XML special chars, then restore safe inline tags
  let safe = escapeXml(text);
  safe = safe.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  safe = safe.replace(/(^|[^*])\*([^*\n]+?)\*([^*]|$)/g, '$1<em>$2</em>$3');
  safe = safe.replace(/`([^`\n]+?)`/g, '<code>$1</code>');
  return safe;
}

function stripBulletPrefix(text: string): string {
  return text.replace(/^([•●▪◦▸‣\-*]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/, '');
}

const EPUB_CSS = `/* FOLIO // EPUB Studio — Reflowable EPUB 3 Stylesheet */
html {
  font-size: 100%;
}

body {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 1em;
  line-height: 1.5;
  margin: 0 5%;
  padding: 0;
  text-align: left;
  word-wrap: break-word;
}

h1 {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 1.65em;
  line-height: 1.2;
  font-weight: 700;
  margin: 1.2em 0 0.7em 0;
  page-break-after: avoid;
  break-after: avoid;
}

h2 {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 1.25em;
  line-height: 1.3;
  font-weight: 600;
  margin: 1.3em 0 0.5em 0;
  page-break-after: avoid;
  break-after: avoid;
}

p {
  font-size: 1em;
  margin: 0 0 0.85em 0;
  orphans: 2;
  widows: 2;
}

ul, ol {
  margin: 0.5em 0 1em 1.4em;
  padding: 0;
}

li {
  font-size: 1em;
  margin-bottom: 0.4em;
}

blockquote {
  margin: 1em 0 1em 1em;
  padding-left: 0.9em;
  border-left: 0.2em solid currentColor;
  font-style: italic;
  opacity: 0.9;
}

code {
  font-family: "Courier New", Courier, monospace;
  font-size: 0.9em;
}

figure {
  margin: 1.2em 0;
  padding: 0;
  text-align: center;
  page-break-inside: avoid;
  break-inside: avoid;
}

img {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 1.2em auto;
}

figcaption {
  font-size: 0.85em;
  margin-top: 0.4em;
  opacity: 0.75;
}

nav#toc ol {
  list-style-type: none;
  margin-left: 0;
}

nav#toc ol ol {
  margin-left: 1.2em;
  margin-top: 0.25em;
}

nav#toc li {
  margin-bottom: 0.45em;
}

nav#toc a {
  text-decoration: none;
  color: inherit;
}
`;

interface TocSection {
  id: string;
  title: string;
}

interface ChapterRenderResult {
  fileName: string;
  xhtml: string;
  sections: TocSection[];
  referencedImageIds: Set<string>;
}

function renderChapterXhtml(
  chapter: Chapter,
  chapterIndex: number,
  language: string,
  imagesById: Map<string, ExtractedImage>,
): ChapterRenderResult {
  const fileName = `chapter-${chapterIndex + 1}.xhtml`;
  const sections: TocSection[] = [];
  const referencedImageIds = new Set<string>();
  const bodyLines: string[] = [];

  bodyLines.push(`    <h1>${formatInlineXhtml(chapter.title)}</h1>`);

  let listOpen = false;
  let secCounter = 0;

  const closeList = () => {
    if (listOpen) {
      bodyLines.push('    </ul>');
      listOpen = false;
    }
  };

  for (const blk of chapter.blocks) {
    if (blk.type !== 'image' && !blk.text.trim()) continue;
    if (blk.type === 'list-item') {
      if (!listOpen) {
        bodyLines.push('    <ul>');
        listOpen = true;
      }
      bodyLines.push(`      <li>${formatInlineXhtml(stripBulletPrefix(blk.text))}</li>`);
      continue;
    }

    closeList();

    if (blk.type === 'h2') {
      secCounter++;
      const secId = `sec-${chapterIndex + 1}-${secCounter}`;
      sections.push({ id: secId, title: blk.text });
      bodyLines.push(`    <h2 id="${secId}">${formatInlineXhtml(blk.text)}</h2>`);
    } else if (blk.type === 'blockquote') {
      bodyLines.push(`    <blockquote><p>${formatInlineXhtml(blk.text)}</p></blockquote>`);
    } else if (blk.type === 'image' && blk.imageId) {
      const img = imagesById.get(blk.imageId);
      if (img) {
        referencedImageIds.add(img.id);
        const figNum = img.id.replace(/^img_(?:gen_|user_)?/, '');
        const altText = img.caption?.trim() || `Figura ${figNum}`;
        if (img.caption?.trim()) {
          bodyLines.push(
            `    <figure><img src="images/${escapeXml(img.id)}.png" alt="${escapeXml(altText)}"/><figcaption>${escapeXml(img.caption.trim())}</figcaption></figure>`,
          );
        } else {
          bodyLines.push(
            `    <figure><img src="images/${escapeXml(img.id)}.png" alt="${escapeXml(altText)}"/></figure>`,
          );
        }
      }
    } else if (blk.type === 'p') {
      bodyLines.push(`    <p>${formatInlineXhtml(blk.text)}</p>`);
    }
  }

  closeList();

  const xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(language)}" lang="${escapeXml(language)}">
  <head>
    <meta charset="UTF-8"/>
    <title>${escapeXml(chapter.title)}</title>
    <link rel="stylesheet" type="text/css" href="styles.css"/>
  </head>
  <body>
${bodyLines.join('\n')}
  </body>
</html>
`;

  return { fileName, xhtml, sections, referencedImageIds };
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function generateEpub3Blob(params: {
  chapters: Chapter[];
  images: ExtractedImage[];
  metadata: EpubMetadata;
  /** JPEG cover image (shown as the book cover on Kindle and other readers). */
  coverJpeg?: Blob | null;
}): Promise<Blob> {
  const { chapters, images, metadata, coverJpeg } = params;
  const language = metadata.language.trim() || 'es';
  const title = metadata.title.trim() || 'Apunte de Estudio';
  const creator = metadata.creator.trim() || 'FOLIO // EPUB Studio';
  const bookUuid = `urn:uuid:${generateUuidV4()}`;
  const modifiedIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const imagesById = new Map<string, ExtractedImage>(
    images.map((img) => [img.id, img]),
  );

  const zip = new JSZip();

  // 1. mimetype MUST be the very first file and MUST be uncompressed (STORE)
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  // 2. META-INF/container.xml
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;
  zip.file('META-INF/container.xml', containerXml);

  // 3. OEBPS/styles.css
  const oebps = zip.folder('OEBPS')!;
  oebps.file('styles.css', EPUB_CSS);

  // 4. Render chapters & collect referenced images
  const renderedChapters = chapters.map((ch, idx) =>
    renderChapterXhtml(ch, idx, language, imagesById),
  );

  const allReferencedImageIds = new Set<string>();
  for (const rc of renderedChapters) {
    oebps.file(rc.fileName, rc.xhtml);
    for (const id of rc.referencedImageIds) {
      allReferencedImageIds.add(id);
    }
  }

  // 5. Add referenced images to OEBPS/images/
  const imagesFolder = oebps.folder('images')!;
  const manifestImageItems: string[] = [];
  for (const imgId of allReferencedImageIds) {
    const img = imagesById.get(imgId);
    if (!img) continue;
    imagesFolder.file(`${img.id}.png`, img.blob);
    manifestImageItems.push(
      `    <item id="${escapeXml(img.id)}" href="images/${escapeXml(img.id)}.png" media-type="image/png"/>`,
    );
  }

  // 5b. Cover (EPUB 3 cover-image + EPUB 2 <meta name="cover"> for Kindle)
  let coverMeta = '';
  let coverManifest = '';
  let coverSpine = '';
  let coverGuide = '';
  if (coverJpeg) {
    imagesFolder.file('cover.jpg', coverJpeg);
    oebps.file(
      'cover.xhtml',
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(language)}" lang="${escapeXml(language)}">
  <head>
    <meta charset="UTF-8"/>
    <title>${escapeXml(title)}</title>
    <style type="text/css">
      html, body { margin: 0; padding: 0; height: 100%; text-align: center; }
      img { height: 100%; max-width: 100%; margin: 0 auto; display: block; }
    </style>
  </head>
  <body epub:type="cover">
    <img src="images/cover.jpg" alt="${escapeXml(title)}"/>
  </body>
</html>
`,
    );
    coverMeta = `
    <meta name="cover" content="cover-image"/>`;
    coverManifest = `
    <item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>
    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>`;
    coverSpine = `    <itemref idref="cover" linear="yes"/>
`;
    coverGuide = `
  <guide>
    <reference type="cover" title="Portada" href="cover.xhtml"/>
  </guide>`;
  }

  // 6. OEBPS/nav.xhtml (EPUB 3 Navigation Document)
  const navItemsXml = renderedChapters
    .map((rc, idx) => {
      const chTitle = escapeXml(chapters[idx].title);
      if (rc.sections.length === 0) {
        return `        <li><a href="${rc.fileName}">${chTitle}</a></li>`;
      }
      const subItems = rc.sections
        .map(
          (sec) =>
            `            <li><a href="${rc.fileName}#${sec.id}">${escapeXml(sec.title)}</a></li>`,
        )
        .join('\n');
      return `        <li>
          <a href="${rc.fileName}">${chTitle}</a>
          <ol>
${subItems}
          </ol>
        </li>`;
    })
    .join('\n');

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(language)}" lang="${escapeXml(language)}">
  <head>
    <meta charset="UTF-8"/>
    <title>Índice — ${escapeXml(title)}</title>
    <link rel="stylesheet" type="text/css" href="styles.css"/>
  </head>
  <body>
    <nav epub:type="toc" id="toc" role="doc-toc">
      <h1>Tabla de Contenidos</h1>
      <ol>
${navItemsXml}
      </ol>
    </nav>
  </body>
</html>
`;
  oebps.file('nav.xhtml', navXhtml);

  // 7. OEBPS/content.opf
  const manifestChapterItems = renderedChapters
    .map(
      (rc, idx) =>
        `    <item id="ch${idx + 1}" href="${rc.fileName}" media-type="application/xhtml+xml"/>`,
    )
    .join('\n');

  const spineItems = renderedChapters
    .map((_, idx) => `    <itemref idref="ch${idx + 1}"/>`)
    .join('\n');

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${escapeXml(language)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(bookUuid)}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:creator>${escapeXml(creator)}</dc:creator>
    <dc:language>${escapeXml(language)}</dc:language>
    <meta property="dcterms:modified">${modifiedIso}</meta>${coverMeta}
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="styles.css" media-type="text/css"/>${coverManifest}
${manifestChapterItems}
${manifestImageItems.join('\n')}
  </manifest>
  <spine>
${coverSpine}${spineItems}
  </spine>${coverGuide}
</package>
`;
  oebps.file('content.opf', contentOpf);

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

// Re-export helper for unused type check
export type { DocumentBlock };
