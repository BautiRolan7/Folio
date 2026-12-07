import type {
  ConversionConfig,
  DocumentBlock,
  ExtractedImage,
  ParsedPdfDocument,
  SummaryProgressState,
  SummaryStyle,
  TextModificationLevel,
} from '../../types/studio';
import { parseMarkdownToBlocks } from '../document/chapterBuilder';
import {
  type ChartSpec,
  extractAndRenderVisualsFromMarkdown,
  renderChartSpecToImage,
  rasterToGeneratedImage,
  renderSvgIllustrationToImage,
} from './visualGenerator';
import { getIllustrationStyle, type IllustrationStyleId } from './illustrationStyles';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

interface PageChunk {
  startPage: number;
  endPage: number;
  blocks: DocumentBlock[];
  images: ExtractedImage[];
}

function splitDocumentIntoChunks(
  doc: ParsedPdfDocument,
  selectedImageIds: Set<string>,
  maxPagesPerChunk = 12,
): PageChunk[] {
  const totalPages = doc.totalPages;
  if (totalPages <= maxPagesPerChunk) {
    const chunkImages = doc.images.filter((img) => selectedImageIds.has(img.id));
    return [
      {
        startPage: 1,
        endPage: totalPages,
        blocks: doc.blocks,
        images: chunkImages,
      },
    ];
  }

  const h1Pages = new Set<number>();
  for (const blk of doc.blocks) {
    if (blk.type === 'h1') {
      h1Pages.add(blk.pageNumber);
    }
  }

  const chunks: PageChunk[] = [];
  let currentStart = 1;

  while (currentStart <= totalPages) {
    const hardEnd = Math.min(totalPages, currentStart + maxPagesPerChunk - 1);
    let chosenEnd = hardEnd;

    if (hardEnd < totalPages) {
      for (let p = hardEnd; p >= currentStart + 6; p--) {
        if (h1Pages.has(p)) {
          chosenEnd = p - 1;
          break;
        }
      }
    }

    const startRange = doc.pageRanges[currentStart - 1];
    const endRange = doc.pageRanges[chosenEnd - 1];
    const startIdx = startRange ? startRange.startIndex : 0;
    const endIdx = endRange ? endRange.endIndex : doc.blocks.length;

    const chunkBlocks = doc.blocks.slice(startIdx, endIdx);
    const chunkImages = doc.images.filter(
      (img) =>
        selectedImageIds.has(img.id) &&
        img.pageNumber >= currentStart &&
        img.pageNumber <= chosenEnd,
    );

    chunks.push({
      startPage: currentStart,
      endPage: chosenEnd,
      blocks: chunkBlocks,
      images: chunkImages,
    });

    currentStart = chosenEnd + 1;
  }

  return chunks;
}

function serializeBlocksForPrompt(
  blocks: DocumentBlock[],
  selectedImageIds: Set<string>,
  includeImages: boolean,
): string {
  const out: string[] = [];
  for (const blk of blocks) {
    if (blk.type === 'image') {
      if (includeImages && blk.imageId && selectedImageIds.has(blk.imageId)) {
        out.push(`\n${blk.text}\n`);
      }
    } else if (blk.type === 'h1') {
      out.push(`\n# ${blk.text}\n`);
    } else if (blk.type === 'h2') {
      out.push(`\n## ${blk.text}\n`);
    } else if (blk.type === 'list-item') {
      out.push(`- ${blk.text.replace(/^[-*•]\s*/, '')}`);
    } else {
      out.push(blk.text);
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function getStyleInstructions(style: SummaryStyle): string {
  switch (style) {
    case 'prose':
      return `ESTILO: Prosa fluida de lectura.
- Redacta párrafos explicativos continuos, bien hilados y claros para estudiar de corrido en un e-reader.
- Usa encabezados # para capítulos principales y ## para subtemas.
- Evita listas excesivas; prioriza explicaciones ricas, coherentes y fluidas.`;
    case 'outline':
      return `ESTILO: Esquema estructurado de estudio.
- Organiza el contenido con subtítulos claros (# para capítulos principales, ## para secciones).
- Resalta los conceptos clave y términos técnicos en **negrita**.
- Usa viñetas concisas (- ...) y sub-jerarquías claras para facilitar el repaso visual.`;
    case 'exam':
      return `ESTILO: Síntesis de examen de alto rendimiento.
- Prioriza definiciones precisas, fórmulas o teoremas exactos, fechas/datos duros y relaciones causa-efecto.
- Usa # para capítulos, ## para bloques temáticos, **negrita** para términos evaluables y viñetas directas cuando enumeren requisitos o pasos.`;
  }
}

function getModificationInstructions(level: TextModificationLevel): string {
  switch (level) {
    case 'none':
      return '';
    case 'low':
      return `NIVEL DE MODIFICACIÓN: POCO (Edición ligera).
- Conserva entre el 80% y 90% de las ideas, definiciones, ejemplos y vocabulario técnico original.
- Solo mejora ligeramente la fluidez, une ideas cortadas y corrige redacción torpe sin resumir en exceso.`;
    case 'medium':
      return `NIVEL DE MODIFICACIÓN: MEDIO (Adaptación didáctica equilibrada).
- Reescribe y condensa de forma equilibrada manteniendo los conceptos principales, explicaciones clave y estructura lógica.
- Elimina repeticiones y paja retórica manteniendo claridad académica.`;
    case 'high':
      return `NIVEL DE MODIFICACIÓN: MUCHO (Transformación y síntesis profunda).
- Reestructura y sintetiza intensamente el contenido para maximizar la densidad de estudio.
- Extrae únicamente tesis centrales, definiciones, reglas, fórmulas y relaciones esenciales.`;
  }
}

const CHART_SCHEMA_DOCS = `Tipos de JSON soportados para "chartSpec":
1. Barras: {"kind":"bar","title":"Título","subtitle":"Subtítulo opcional","unit":"%","items":[{"label":"A","value":45},{"label":"B","value":80,"highlight":true}]}
2. Líneas/Tendencia: {"kind":"line","title":"Título","series":[{"name":"Serie 1","points":[{"x":"2020","y":10},{"x":"2021","y":24}]}]}
3. Torta/Proporción: {"kind":"donut","title":"Título","items":[{"label":"Parte A","value":60},{"label":"Parte B","value":40}]}
4. Línea de tiempo: {"kind":"timeline","title":"Título","events":[{"date":"1950","label":"Hito","detail":"Breve detalle"}]}
5. Diagrama de flujo/proceso: {"kind":"flowchart","title":"Título","nodes":[{"id":"n1","label":"Paso 1","detail":"Descripción breve"},{"id":"n2","label":"Paso 2"}],"edges":[{"from":"n1","to":"n2"}]}
6. Cuadro comparativo: {"kind":"comparison","title":"Título","headers":["Criterio","Opción A","Opción B"],"rows":[["Velocidad","Alta","Media"]]}`;

function getVisualSpecInstructions(includeCharts: boolean, createMissingImages: boolean): string {
  const parts: string[] = [];

  if (includeCharts) {
    parts.push(`CREACIÓN DE GRÁFICOS EXPLICATIVOS (ACTIVO — DEBÉS GENERAR GRÁFICOS):
El usuario activó explícitamente "Agregar gráficos: Sí". Por lo tanto, DEBÉS crear entre 1 y 3 gráficos explicativos por bloque (colocados justo debajo del párrafo que los explica) usando este formato EXACTO:
[CHART_SPEC]
{ ...JSON válido... }
[/CHART_SPEC]

${CHART_SCHEMA_DOCS}

Reglas para [CHART_SPEC]:
- Si el texto tiene cifras, porcentajes o comparaciones numéricas, usá "bar", "line" o "donut".
- Si el texto es teórico, histórico o conceptual (sin cifras), usá "flowchart" (procesos/causa-efecto), "timeline" (fechas/etapas) o "comparison" (cuadro comparativo de conceptos).
- Nunca inventes datos numéricos falsos.`);
  }

  if (createMissingImages) {
    parts.push(`CREACIÓN DE ILUSTRACIONES/ESQUEMAS VECTORIALES (ACTIVO):
El usuario activó la creación de ilustraciones. Si un concepto clave del bloque se entiende mucho mejor con un diagrama o esquema visual (arquitectura, ciclo, anatomía, geometría, mapa conceptual) y no hay ya una figura del PDF en esa sección, incluí 1 bloque SVG limpio y autocontenido (fondo blanco, trazos oscuros, textos cortos en español sin superponerse, viewBox="0 0 1000 600") con este formato EXACTO:
[SVG_ILLUSTRATION caption="Descripción breve de la ilustración"]
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600">...</svg>
[/SVG_ILLUSTRATION]`);
  }

  return parts.join('\n\n');
}

async function callGeminiWithRetryAndFallback(params: {
  apiKey: string;
  preferredModel: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parts: any[];
  chunkIndex: number;
  totalChunks: number;
  onProgress: (state: SummaryProgressState) => void;
  signal?: AbortSignal;
  responseMimeType?: string;
}): Promise<string> {
  const {
    apiKey,
    preferredModel,
    parts,
    chunkIndex,
    totalChunks,
    onProgress,
    signal,
    responseMimeType,
  } = params;

  const activeModel = preferredModel.trim() || DEFAULT_GEMINI_MODEL;
  const candidateModels = Array.from(
    new Set([
      activeModel,
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-2.5-flash-lite',
    ]),
  );

  const sleep = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Proceso cancelado por el usuario.', 'AbortError'));
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Proceso cancelado por el usuario.', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });

  const callGemini = async (targetModel: string) => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      targetModel,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 8192,
          ...(responseMimeType ? { responseMimeType } : {}),
        },
      }),
    });
  };

  let response: Response | null = null;
  let lastErrorMessage = 'No se pudo obtener respuesta de Gemini API.';

  modelLoop: for (const targetModel of candidateModels) {
    const maxAttempts = targetModel === activeModel ? 3 : 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) {
        throw new DOMException('Proceso cancelado por el usuario.', 'AbortError');
      }

      const res = await callGemini(targetModel);
      if (res.ok) {
        response = res;
        break modelLoop;
      }

      let errMsg = `Error HTTP ${res.status} al consultar Gemini API.`;
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) {
          errMsg = errJson.error.message;
        }
      } catch {
        // ignore JSON parse failure
      }
      lastErrorMessage = errMsg;

      const isDeprecatedOrMissing =
        res.status === 404 ||
        /no longer available|not found|not supported/i.test(errMsg);
      if (isDeprecatedOrMissing) {
        break;
      }

      const isTransientOverload =
        res.status === 429 ||
        res.status === 500 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504 ||
        /high demand|overloaded|try again later|rate limit/i.test(errMsg);

      if (!isTransientOverload) {
        throw new Error(errMsg);
      }

      if (attempt < maxAttempts) {
        const waitSec = attempt * 2;
        onProgress({
          status: 'running',
          currentChunk: chunkIndex + 1,
          totalChunks,
          message: `Modelo ${targetModel} saturado (${res.status}). Reintentando en ${waitSec}s (intento ${attempt + 1}/${maxAttempts})...`,
        });
        await sleep(waitSec * 1000);
      } else {
        onProgress({
          status: 'running',
          currentChunk: chunkIndex + 1,
          totalChunks,
          message: `${targetModel} con alta demanda. Probando modelo alternativo...`,
        });
      }
    }
  }

  if (!response) {
    throw new Error(lastErrorMessage);
  }

  const data = await response.json();
  const text: string =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? '')
      .join('\n') ?? '';

  if (!text.trim()) {
    throw new Error(`Gemini devolvió una respuesta vacía en el bloque ${chunkIndex + 1}.`);
  }

  return text;
}

interface VisualInsertionItem {
  afterBlockId: string;
  visualType: 'chart' | 'image';
  caption?: string;
  chartSpec?: ChartSpec;
  svg?: string;
}

/**
 * Keeps 100% literal original text untouched, and optionally uses Gemini
 * ONLY to generate & insert charts/illustrations after specific paragraphs.
 */
async function processLiteralWithOptionalVisuals(params: {
  apiKey: string;
  model: string;
  doc: ParsedPdfDocument;
  selectedImageIds: Set<string>;
  config: ConversionConfig;
  onProgress: (state: SummaryProgressState) => void;
  signal?: AbortSignal;
}): Promise<{ blocks: DocumentBlock[]; generatedImages: ExtractedImage[] }> {
  const { apiKey, model, doc, selectedImageIds, config, onProgress, signal } = params;

  const needsAiVisuals =
    config.includeCharts || (config.includeImages && config.createMissingImages);

  const baseBlocks = config.includeImages
    ? doc.blocks
    : doc.blocks.filter((b) => b.type !== 'image');

  if (!needsAiVisuals) {
    return { blocks: baseBlocks, generatedImages: [] };
  }

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error(
      'Configurá tu API Key de Gemini para que la IA cree gráficos o ilustraciones nuevas (o desactivá la creación de gráficos/ilustraciones para usar solo el modo instantáneo sin API).',
    );
  }

  const chunks = splitDocumentIntoChunks(doc, selectedImageIds, 12);
  const insertionsAfterBlock = new Map<string, DocumentBlock[]>();
  const generatedImages: ExtractedImage[] = [];
  let genIndex = 1;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    onProgress({
      status: 'running',
      currentChunk: i + 1,
      totalChunks: chunks.length,
      message: `Analizando bloque ${i + 1}/${chunks.length} para crear gráficos/ilustraciones sin modificar el texto...`,
    });

    const numberedLines: string[] = [];
    for (const blk of chunk.blocks) {
      if (blk.type === 'image') {
        if (config.includeImages && blk.imageId && selectedImageIds.has(blk.imageId)) {
          numberedLines.push(`[IMAGEN_PDF_EXISTENTE ${blk.text}]`);
        }
      } else {
        numberedLines.push(`[${blk.id}] (${blk.type}) ${blk.text}`);
      }
    }

    if (numberedLines.length === 0) continue;

    const textBlocksInChunk = chunk.blocks.filter((b) => b.type !== 'image');
    const validBlockIds = new Set(textBlocksInChunk.map((b) => b.id));
    const fallbackAnchorId =
      textBlocksInChunk[textBlocksInChunk.length - 1]?.id ?? '';

    const prompt = `Eres un editor visual académico. El usuario eligió conservar el TEXTO LITERAL 100% INTACTO, y pidió explícitamente enriquecer el documento creando gráficos e ilustraciones de estudio.

NO reescribas el texto. Devuelve ÚNICAMENTE un JSON array válido con las inserciones visuales para este bloque (creá al menos 1 o 2 elementos visuales útiles cuando el bloque tenga contenido sustantivo, máximo 3 por bloque):

[
  {
    "afterBlockId": "blk_12",
    "visualType": "${config.includeCharts ? 'chart' : 'image'}",
    "caption": "Título descriptivo corto",
    "chartSpec": { "kind": "flowchart", "title": "...", "nodes": [{"id":"n1","label":"..."}], "edges": [{"from":"n1","to":"n2"}] }
  }
]

${config.includeCharts ? CHART_SCHEMA_DOCS : ''}

REGLAS ESTRICTAS:
- ${config.includeCharts ? 'El usuario activó "Agregar gráficos: Sí": DEBÉS generar 1 o 2 objetos con "visualType": "chart" y "chartSpec" completo (usando "bar"/"line"/"donut" si hay números, o "flowchart"/"timeline"/"comparison" si es conceptual/descriptivo).' : 'NO generes objetos con visualType "chart".'}
- ${config.includeImages && config.createMissingImages ? 'El usuario activó "Agregar imágenes: Sí": podés generar 1 objeto con "visualType": "image" y campo "svg" usando comillas simples dentro del SVG (ej: <svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 1000 600\'>...</svg>) para esquemas conceptuales.' : 'NO generes objetos con visualType "image".'}
- "afterBlockId" debe ser exactamente uno de los IDs [blk_...] del texto fuente (ej: "${textBlocksInChunk[0]?.id ?? 'blk_1'}").

BLOQUE NUMERADO (págs. ${chunk.startPage}–${chunk.endPage}):
---
${numberedLines.join('\n')}
---`;

    const rawText = await callGeminiWithRetryAndFallback({
      apiKey: trimmedKey,
      preferredModel: model,
      parts: [{ text: prompt }],
      chunkIndex: i,
      totalChunks: chunks.length,
      onProgress,
      signal,
      responseMimeType: 'application/json',
    });

    const jsonText = rawText
      .replace(/^```(?:json)?\s*\n?/i, '')
      .replace(/\n?```\s*$/i, '')
      .replace(/,\s*([}\]])/g, '$1')
      .trim();

    let items: VisualInsertionItem[] = [];
    const extractArray = (parsed: unknown): VisualInsertionItem[] => {
      if (Array.isArray(parsed)) return parsed as VisualInsertionItem[];
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        for (const key of ['insertions', 'visuals', 'charts', 'items']) {
          if (Array.isArray(obj[key])) return obj[key] as VisualInsertionItem[];
        }
      }
      return [];
    };

    try {
      items = extractArray(JSON.parse(jsonText));
    } catch {
      const arrMatch = jsonText.match(/\[[\s\S]*\]/);
      if (arrMatch) {
        try {
          items = extractArray(
            JSON.parse(arrMatch[0].replace(/,\s*([}\]])/g, '$1')),
          );
        } catch {
          items = [];
        }
      }
    }

    const resolveTargetBlockId = (rawId: string | undefined): string => {
      if (!rawId) return fallbackAnchorId;
      const cleaned = String(rawId).replace(/[\[\]()]/g, '').trim();
      if (validBlockIds.has(cleaned)) return cleaned;
      if (/^\d+$/.test(cleaned) && validBlockIds.has(`blk_${cleaned}`)) {
        return `blk_${cleaned}`;
      }
      const lower = cleaned.toLowerCase();
      for (const vid of validBlockIds) {
        if (vid.toLowerCase() === lower) return vid;
      }
      return fallbackAnchorId;
    };

    for (const item of items) {
      if (!item) continue;
      let rendered: ExtractedImage | null = null;
      if (item.visualType === 'chart' && config.includeCharts && item.chartSpec) {
        rendered = await renderChartSpecToImage(
          item.chartSpec,
          genIndex,
          item.caption || item.chartSpec.title,
        );
      } else if (
        item.visualType === 'image' &&
        config.includeImages &&
        config.createMissingImages &&
        item.svg
      ) {
        rendered = await renderSvgIllustrationToImage(
          item.svg,
          genIndex,
          item.caption,
        );
      }

      if (rendered) {
        const targetId = resolveTargetBlockId(item.afterBlockId);
        if (!targetId) continue;
        genIndex++;
        generatedImages.push(rendered);
        const list = insertionsAfterBlock.get(targetId) ?? [];
        list.push({
          id: `gen_blk_${rendered.id}`,
          type: 'image',
          text: rendered.tag,
          imageId: rendered.id,
          pageNumber: chunk.startPage,
        });
        insertionsAfterBlock.set(targetId, list);
      }
    }
  }

  // Splice generated visuals into untouched original blocks
  const finalBlocks: DocumentBlock[] = [];
  for (const blk of baseBlocks) {
    finalBlocks.push(blk);
    const extra = insertionsAfterBlock.get(blk.id);
    if (extra) {
      finalBlocks.push(...extra);
    }
  }

  onProgress({
    status: 'done',
    currentChunk: chunks.length,
    totalChunks: chunks.length,
    message: `Texto literal preservado con ${generatedImages.length} visual(es) creado(s).`,
  });

  return { blocks: finalBlocks, generatedImages };
}

export async function processDocumentWithConfig(params: {
  apiKey: string;
  model?: string;
  doc: ParsedPdfDocument;
  selectedImageIds: Set<string>;
  config: ConversionConfig;
  onProgress: (state: SummaryProgressState) => void;
  signal?: AbortSignal;
}): Promise<{ blocks: DocumentBlock[]; generatedImages: ExtractedImage[] }> {
  const {
    apiKey,
    model = DEFAULT_GEMINI_MODEL,
    doc,
    selectedImageIds,
    config,
    onProgress,
    signal,
  } = params;

  if (config.textModification === 'none') {
    return processLiteralWithOptionalVisuals({
      apiKey,
      model,
      doc,
      selectedImageIds,
      config,
      onProgress,
      signal,
    });
  }

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Falta configurar la API Key de Google Gemini para modificar/resumir el texto.');
  }

  const totalTargetWords = Math.max(200, config.targetPages * 280);
  const chunks = splitDocumentIntoChunks(doc, selectedImageIds, 12);
  const imagesById = new Map<string, ExtractedImage>(
    doc.images.map((img) => [img.id, img]),
  );

  const allSummarizedBlocks: DocumentBlock[] = [];
  const allGeneratedImages: ExtractedImage[] = [];
  let nextGenIdx = 1;

  for (let i = 0; i < chunks.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Proceso cancelado por el usuario.', 'AbortError');
    }

    const chunk = chunks[i];
    const chunkPages = chunk.endPage - chunk.startPage + 1;
    const chunkWordBudget = Math.max(
      140,
      Math.round(totalTargetWords * (chunkPages / doc.totalPages)),
    );

    onProgress({
      status: 'running',
      currentChunk: i + 1,
      totalChunks: chunks.length,
      message: `Procesando bloque ${i + 1}/${chunks.length} (págs. ${chunk.startPage}–${chunk.endPage}, ~${chunkWordBudget.toLocaleString('es-AR')} palabras)...`,
    });

    const chunkText = serializeBlocksForPrompt(
      chunk.blocks,
      selectedImageIds,
      config.includeImages,
    );
    if (!chunkText && chunk.images.length === 0) continue;

    let imagePolicy = '';
    if (!config.includeImages) {
      imagePolicy = `IMÁGENES: DESACTIVADAS.
- NO incluyas ninguna etiqueta [IMG_XX] ni generes ilustraciones [SVG_ILLUSTRATION].`;
    } else if (config.imageStrategy === 'keep-all') {
      imagePolicy = `IMÁGENES DEL PDF (CONSERVAR TODAS):
- En el texto fuente aparecen etiquetas como [IMG_01], [IMG_02], etc.
- DEBES conservar TODAS las etiquetas [IMG_XX] presentes en este bloque, en su propia línea vacía justo debajo del párrafo que explica esa figura.`;
    } else {
      imagePolicy = `IMÁGENES DEL PDF (FILTRO INTELIGENTE):
- Te adjunto las imágenes del PDF de este bloque junto con sus etiquetas [IMG_XX].
- Analiza visualmente cada imagen y conserva [IMG_XX] ÚNICAMENTE para gráficos, diagramas, mapas conceptuales, fórmulas o esquemas útiles para estudiar; omite logos o adornos.`;
    }

    const visualCreationRules = getVisualSpecInstructions(
      config.includeCharts,
      config.includeImages && config.createMissingImages,
    );

    const promptText = `Eres un editor académico experto creando apuntes de estudio optimizados para e-reader (EPUB).
Responde exclusivamente en español (o en el idioma principal del documento si no es español) y devuelve ÚNICAMENTE Markdown limpio, sin comentarios introductorios ni bloques \`\`\`markdown externos.

${getModificationInstructions(config.textModification)}

PRESUPUESTO DE EXTENSIÓN:
- Este bloque corresponde a las páginas ${chunk.startPage} a ${chunk.endPage} de ${doc.totalPages}.
- Extensión objetivo aproximada para este bloque: ~${chunkWordBudget} palabras (sin contar bloques de gráficos/SVG).

${getStyleInstructions(config.style)}

${imagePolicy}

${visualCreationRules}

REGLAS DE FORMATO:
- Usa "# Título" solo para capítulos principales y "## Subtítulo" para subtítulos.
- Usa "**texto**" para negrita y "- ítem" para viñetas.
- Mantén exactas las etiquetas [IMG_XX] que conserves.

TEXTO FUENTE DEL BLOQUE:
---
${chunkText}
---`;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parts: any[] = [{ text: promptText }];
    if (config.includeImages) {
      for (const img of chunk.images.slice(0, 16)) {
        parts.push({
          text: `Referencia visual para ${img.tag} (página ${img.pageNumber}):`,
        });
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64,
          },
        });
      }
    }

    const candidateText = await callGeminiWithRetryAndFallback({
      apiKey: trimmedKey,
      preferredModel: model,
      parts,
      chunkIndex: i,
      totalChunks: chunks.length,
      onProgress,
      signal,
    });

    let cleanedMd = candidateText
      .replace(/^```(?:markdown|md)?\s*\n?/i, '')
      .replace(/\n?```\s*$/i, '')
      .trim();

    // Render any [CHART_SPEC] or [SVG_ILLUSTRATION] emitted by Gemini into real PNG images
    if (config.includeCharts || (config.includeImages && config.createMissingImages)) {
      const visualResult = await extractAndRenderVisualsFromMarkdown(
        cleanedMd,
        nextGenIdx,
      );
      cleanedMd = visualResult.markdown;
      nextGenIdx = visualResult.nextGenIndex;
      for (const genImg of visualResult.generatedImages) {
        imagesById.set(genImg.id, genImg);
        allGeneratedImages.push(genImg);
      }
    }

    const allowedWithGenerated = new Set<string>(
      config.includeImages ? selectedImageIds : [],
    );
    for (const g of allGeneratedImages) {
      allowedWithGenerated.add(g.id);
    }

    const parsedChunkBlocks = parseMarkdownToBlocks(
      cleanedMd,
      imagesById,
      allowedWithGenerated,
    );

    if (config.includeImages && config.imageStrategy === 'keep-all') {
      const emittedIds = new Set(
        parsedChunkBlocks
          .filter((b) => b.type === 'image' && b.imageId)
          .map((b) => b.imageId!),
      );
      for (const img of chunk.images) {
        if (!emittedIds.has(img.id)) {
          parsedChunkBlocks.push({
            id: `ai_fallback_${img.id}`,
            type: 'image',
            text: img.tag,
            imageId: img.id,
            pageNumber: img.pageNumber,
          });
        }
      }
    }

    allSummarizedBlocks.push(...parsedChunkBlocks);
  }

  onProgress({
    status: 'done',
    currentChunk: chunks.length,
    totalChunks: chunks.length,
    message: `Documento generado con éxito (${allGeneratedImages.length} gráfico(s)/imagen(es) creado(s)).`,
  });

  return {
    blocks: allSummarizedBlocks,
    generatedImages: allGeneratedImages,
  };
}

/** Gemini image models, tried in order. Free-tier keys usually have 0 quota for all of them. */
const IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-2.5-flash-image'];

/**
 * Asks Gemini's image models for a raster illustration.
 * Returns null (with the reason) when the key has no access, so callers can fall back.
 */
async function generateRasterIllustration(params: {
  apiKey: string;
  prompt: string;
  signal?: AbortSignal;
}): Promise<{ data: string; mimeType: string } | { error: string }> {
  const { apiKey, prompt, signal } = params;
  let lastError = 'Tu API Key no tiene acceso a los modelos de imagen de Gemini.';

  for (const model of IMAGE_MODELS) {
    if (signal?.aborted) throw new DOMException('Proceso cancelado por el usuario.', 'AbortError');
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model,
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          }),
        },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      lastError = 'No se pudo conectar con Gemini.';
      continue;
    }

    if (!res.ok) {
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) lastError = String(errJson.error.message);
      } catch {
        // ignore
      }
      continue; // 404 (model missing), 429 (quota 0 on free tier), 403, 400…: try the next model
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json: any = await res.json().catch(() => null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
    const imgPart = parts.find((p) => p?.inlineData?.data || p?.inline_data?.data);
    const inline = imgPart?.inlineData ?? imgPart?.inline_data;
    if (inline?.data) {
      return { data: String(inline.data), mimeType: String(inline.mimeType ?? inline.mime_type ?? 'image/png') };
    }
    lastError = 'El modelo de imagen no devolvió ninguna imagen.';
  }
  return { error: lastError };
}

export interface GeneratedVisual {
  image: ExtractedImage;
  /** Shown to the user when something worth knowing happened (e.g. vector fallback). */
  notice?: string;
}

/**
 * Generates a single chart or illustration for a passage the user selected
 * in the EPUB preview editor. Illustrations use Gemini's image models when the key
 * allows it and otherwise fall back to a styled SVG illustration.
 */
export async function generateVisualForSelection(params: {
  apiKey: string;
  model?: string;
  kind: 'chart' | 'image';
  selectedText: string;
  contextText?: string;
  indexNumber: number;
  style?: IllustrationStyleId;
  signal?: AbortSignal;
}): Promise<GeneratedVisual> {
  const {
    apiKey,
    model = DEFAULT_GEMINI_MODEL,
    kind,
    selectedText,
    contextText,
    indexNumber,
    style,
    signal,
  } = params;

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Configurá tu API Key de Gemini para generar gráficos o ilustraciones con IA.');
  }

  const styleDef = getIllustrationStyle(style);
  const fragment = selectedText.trim();
  const context = contextText?.trim();

  // 1. Real illustration with an image model
  let fallbackReason = '';
  if (kind === 'image') {
    const imagePrompt = `Create an illustration for a study book (EPUB) that visually represents the following passage. The passage is in Spanish; understand it and depict its key idea with concrete scenes, objects or metaphors — this must be an ILLUSTRATION, not a chart, graph, table or diagram of boxes.

Style: ${styleDef.image}.
Format: landscape 3:2, single coherent image, no borders or frames.
Text: avoid text inside the image; if a label is truly essential, at most 1–3 short words in Spanish, spelled correctly.

PASSAGE:
"""${fragment}"""
${context ? `\nCONTEXT (full paragraph):\n"""${context}"""` : ''}`;

    const raster = await generateRasterIllustration({ apiKey: trimmedKey, prompt: imagePrompt, signal });
    if ('data' in raster) {
      const caption = fragment.length > 90 ? `${fragment.slice(0, 87).trim()}…` : fragment;
      const rendered = await rasterToGeneratedImage(raster.data, raster.mimeType, indexNumber, caption);
      if (rendered) return { image: { ...rendered, userAdded: true } };
      fallbackReason = 'No se pudo leer la imagen generada.';
    } else {
      fallbackReason = raster.error;
    }
  }

  // 2. Chart spec, or vector (SVG) illustration fallback via the text model
  const instructions =
    kind === 'chart'
      ? `Devolvé ÚNICAMENTE un objeto JSON válido (sin texto extra) con la especificación de UN gráfico explicativo para el fragmento seleccionado.

${CHART_SCHEMA_DOCS}

Reglas:
- Si el fragmento tiene cifras, porcentajes o comparaciones numéricas, usá "bar", "line" o "donut".
- Si es conceptual, usá "flowchart" (procesos/causa-efecto), "timeline" (fechas/etapas) o "comparison" (cuadro comparativo).
- Nunca inventes datos numéricos falsos.`
      : `Devolvé ÚNICAMENTE un objeto JSON válido (sin texto extra) con esta forma:
{ "caption": "Descripción breve", "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1000 600'>...</svg>" }

Reglas para el SVG — tiene que ser una ILUSTRACIÓN, no un gráfico:
- Dibujá una escena o metáfora visual concreta (personas, objetos, lugares, naturaleza, herramientas) que represente la idea central del fragmento.
- PROHIBIDO: gráficos de barras/torta/líneas, tablas, diagramas de cajas y flechas, mapas conceptuales.
- Estilo visual: ${styleDef.svg}.
- Usá varias formas (path, circle, ellipse, rect redondeados), degradados (linearGradient/radialGradient) y capas para dar profundidad; que se vea rico y terminado, ocupando todo el lienzo con un fondo acorde al estilo.
- Sin texto dentro del dibujo, salvo como máximo 1–3 palabras en español si son imprescindibles.
- Usá comillas simples dentro del SVG para que el JSON sea válido.`;

  const prompt = `Eres ${kind === 'chart' ? 'un editor visual académico' : 'un ilustrador editorial'}. El usuario seleccionó un fragmento de su apunte de estudio y pidió ${
    kind === 'chart' ? 'un gráfico explicativo' : 'una ilustración'
  } que lo represente.

${instructions}

FRAGMENTO SELECCIONADO:
---
${fragment}
---
${context ? `\nCONTEXTO (párrafo completo):\n---\n${context}\n---\n` : ''}`;

  const rawText = await callGeminiWithRetryAndFallback({
    apiKey: trimmedKey,
    preferredModel: model,
    parts: [{ text: prompt }],
    chunkIndex: 0,
    totalChunks: 1,
    onProgress: () => {},
    signal,
    responseMimeType: 'application/json',
  });

  const jsonText = rawText
    .replace(/^```(?:json)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .replace(/,\s*([}\]])/g, '$1')
    .trim();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let parsed: any = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    const objMatch = jsonText.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        parsed = JSON.parse(objMatch[0]);
      } catch {
        parsed = null;
      }
    }
  }
  if (Array.isArray(parsed)) parsed = parsed[0];
  if (parsed && typeof parsed === 'object' && parsed.chartSpec) parsed = { ...parsed, ...parsed.chartSpec };

  let rendered: ExtractedImage | null = null;
  if (kind === 'chart' && parsed && typeof parsed === 'object' && parsed.kind) {
    rendered = await renderChartSpecToImage(
      parsed as ChartSpec,
      indexNumber,
      typeof parsed.title === 'string' ? parsed.title : undefined,
    );
  } else if (kind === 'image') {
    const svg: string | undefined =
      parsed && typeof parsed.svg === 'string'
        ? parsed.svg
        : rawText.match(/<svg[\s\S]*?<\/svg>/i)?.[0];
    if (svg) {
      rendered = await renderSvgIllustrationToImage(
        svg,
        indexNumber,
        parsed && typeof parsed.caption === 'string' ? parsed.caption : undefined,
      );
    }
  }

  if (!rendered) {
    throw new Error('La IA no devolvió un visual válido para el fragmento seleccionado. Probá de nuevo o con otra selección.');
  }
  return {
    image: { ...rendered, userAdded: true },
    notice:
      kind === 'image'
        ? `Se creó una ilustración vectorial: tu API Key no tiene acceso a los modelos de imagen de Gemini (requieren facturación activa en Google AI Studio).${
            fallbackReason ? ` Detalle: ${fallbackReason}` : ''
          }`
        : undefined,
  };
}

/**
 * Rewrites a Markdown fragment following a free-form user instruction
 * (used by the preview's AI assistant panel).
 */
export async function rewriteMarkdownWithInstruction(params: {
  apiKey: string;
  model?: string;
  markdown: string;
  instruction: string;
  /** Exact text the user marked; when set, only that part should change. */
  selectedFragment?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { apiKey, model = DEFAULT_GEMINI_MODEL, markdown, instruction, selectedFragment, signal } =
    params;

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Configurá tu API Key de Gemini para usar el asistente de edición.');
  }

  const scopeRule = selectedFragment?.trim()
    ? `ALCANCE: el usuario MARCÓ este fragmento específico:
«${selectedFragment.trim()}»
Aplicá la instrucción SOLO a ese fragmento (podés ajustar mínimamente lo que lo rodea para que la redacción quede fluida). El resto del texto debe quedar IDÉNTICO.`
    : 'ALCANCE: aplicá la instrucción a todo el texto recibido.';

  const prompt = `Eres un editor académico que asiste al usuario a modificar su apunte de estudio (EPUB).

INSTRUCCIÓN DEL USUARIO:
${instruction.trim()}

${scopeRule}

REGLAS DE FORMATO (obligatorias):
- Devolvé ÚNICAMENTE el texto resultante en Markdown, sin comentarios, explicaciones ni bloques \`\`\`.
- Mantené el mismo idioma del texto.
- "# Título" solo si el texto recibido empieza con un título de capítulo "# ..."; "## Subtítulo" para subtítulos.
- "**texto**" negrita, "*texto*" cursiva, "- ítem" viñetas, "> cita" citas. Separá párrafos con una línea en blanco.
- Conservá EXACTAMENTE cada etiqueta de figura como [IMG_03], [IMG_GEN_01] o [IMG_USER_01] en su propia línea, salvo que la instrucción pida quitar figuras.

TEXTO A MODIFICAR:
---
${markdown}
---`;

  const raw = await callGeminiWithRetryAndFallback({
    apiKey: trimmedKey,
    preferredModel: model,
    parts: [{ text: prompt }],
    chunkIndex: 0,
    totalChunks: 1,
    onProgress: () => {},
    signal,
  });

  const cleaned = raw
    .replace(/^```(?:markdown|md)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .replace(/^\s*---\s*\n/, '')
    .replace(/\n\s*---\s*$/, '')
    .trim();
  if (!cleaned) throw new Error('La IA devolvió una respuesta vacía.');
  return cleaned;
}

/**
 * OCR for scanned PDF pages with Gemini (vision works with free-tier keys).
 * Handles two-page spreads and multi-column layouts by transcribing in reading order.
 * Returns null when the page has no readable text (it's a picture).
 */
export async function transcribeScannedPage(params: {
  apiKey: string;
  model?: string;
  jpegBase64: string;
  signal?: AbortSignal;
}): Promise<string | null> {
  const { apiKey, model = DEFAULT_GEMINI_MODEL, jpegBase64, signal } = params;
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) return null;

  const prompt = `Transcribí el texto de esta imagen escaneada de un libro o apunte, EXACTAMENTE como está escrito (no resumas, no corrijas, no traduzcas).

Reglas:
- Si la imagen muestra DOS páginas una al lado de la otra (libro abierto), transcribí PRIMERO la página izquierda completa y DESPUÉS la página derecha completa. Si una página tiene columnas, leé cada columna de arriba abajo, de izquierda a derecha.
- Omití números de página, encabezados y pies de página repetidos.
- Uní las palabras cortadas con guion al final de línea (p. ej. "llama-" + "do" → "llamado") y uní las líneas de un mismo párrafo en una sola.
- Separá los párrafos con una línea en blanco. Si una oración sigue de la página izquierda a la derecha, mantenela en el mismo párrafo.
- Títulos: "# Título" (principal) o "## Subtítulo".
- Conservá citas, comillas, guiones de diálogo y referencias tal cual.
- Si la imagen no contiene texto legible (es solo una foto o ilustración), respondé exactamente: SIN_TEXTO
- Respondé solo con la transcripción, sin comentarios.`;

  const text = await callGeminiWithRetryAndFallback({
    apiKey: trimmedKey,
    preferredModel: model,
    parts: [{ inlineData: { mimeType: 'image/jpeg', data: jpegBase64 } }, { text: prompt }],
    chunkIndex: 0,
    totalChunks: 1,
    onProgress: () => {},
    signal,
  });

  const cleaned = text
    .replace(/^```(?:markdown|md|text)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
  if (!cleaned || /^SIN_TEXTO\.?$/i.test(cleaned)) return null;
  return cleaned;
}
