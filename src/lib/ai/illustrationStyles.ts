/**
 * Visual styles for AI illustrations (inspired by NotebookLM's style presets).
 * `image` guides Gemini's image models; `svg` guides the vector fallback used when the
 * API key has no access to image generation.
 */
export type IllustrationStyleId =
  | 'auto'
  | 'watercolor'
  | 'whiteboard'
  | 'sketch'
  | 'flat'
  | 'retro'
  | 'papercraft'
  | 'anime'
  | 'kawaii'
  | 'engraving';

export interface IllustrationStyle {
  id: IllustrationStyleId;
  label: string;
  /** CSS background used as a small swatch in the picker. */
  swatch: string;
  image: string;
  svg: string;
}

export const ILLUSTRATION_STYLES: IllustrationStyle[] = [
  {
    id: 'auto',
    label: 'Automático',
    swatch: 'linear-gradient(135deg,#e2e8f0,#94a3b8)',
    image:
      'clean, modern editorial illustration for a study book, balanced composition, soft natural colors',
    svg: 'ilustración editorial moderna y limpia, colores suaves y naturales, formas simples con volumen',
  },
  {
    id: 'watercolor',
    label: 'Acuarela',
    swatch: 'radial-gradient(circle at 30% 30%,#93c5fd,#f9a8d4 55%,#fde68a)',
    image:
      'delicate watercolor painting, soft washes and pigment blooms, visible paper texture, gentle pastel palette',
    svg: 'estilo acuarela: manchas translúcidas superpuestas (opacity 0.35–0.6), bordes orgánicos, paleta pastel, sin contornos duros',
  },
  {
    id: 'whiteboard',
    label: 'Pizarra',
    swatch: 'linear-gradient(135deg,#ffffff,#e5e7eb)',
    image:
      'whiteboard marker drawing, hand-drawn black and blue marker lines on a white board, simple doodles and arrows',
    svg: 'dibujo de pizarra blanca: trazos a mano alzada en negro y azul (stroke-linecap round), flechas y garabatos simples, sin rellenos',
  },
  {
    id: 'sketch',
    label: 'Boceto a lápiz',
    swatch: 'repeating-linear-gradient(45deg,#f5f5f4 0 4px,#d6d3d1 4px 5px)',
    image:
      'graphite pencil sketch, fine cross-hatching, sketchbook style, monochrome grey tones on off-white paper',
    svg: 'boceto a lápiz: líneas grises finas, sombreado con tramas de líneas cruzadas, fondo blanco hueso, monocromo',
  },
  {
    id: 'flat',
    label: 'Libro de texto',
    swatch: 'linear-gradient(135deg,#1565b8 0 50%,#0f766e 50%)',
    image:
      'flat vector textbook illustration, clean geometric shapes, limited palette of blues and teals, crisp edges, educational',
    svg: 'ilustración vectorial plana de libro de texto: formas geométricas limpias, paleta acotada de azules y verdes azulados, bordes nítidos',
  },
  {
    id: 'retro',
    label: 'Retro print',
    swatch: 'linear-gradient(135deg,#f97316 0 33%,#facc15 33% 66%,#0e7490 66%)',
    image:
      'retro risograph print, halftone dots, slightly misregistered layers, warm orange, mustard and teal palette, mid-century poster feel',
    svg: 'estilo retro risografía: capas planas en naranja, mostaza y verde azulado levemente desplazadas, patrones de puntos (pattern con circles)',
  },
  {
    id: 'papercraft',
    label: 'Papel recortado',
    swatch: 'linear-gradient(160deg,#fca5a5,#fdba74 45%,#86efac)',
    image:
      'layered paper-cut craft illustration, stacked colored paper with soft drop shadows, depth and texture, handmade feel',
    svg: 'papel recortado en capas: siluetas planas superpuestas con sombras suaves (filter feDropShadow), colores cálidos',
  },
  {
    id: 'anime',
    label: 'Anime',
    swatch: 'linear-gradient(135deg,#60a5fa,#c084fc 60%,#f472b6)',
    image:
      'anime-style illustration, clean cel shading, expressive characters, vibrant colors, detailed background',
    svg: 'estilo anime: contornos limpios, sombreado de dos tonos (cel shading), colores vivos',
  },
  {
    id: 'kawaii',
    label: 'Kawaii',
    swatch: 'radial-gradient(circle,#fbcfe8,#c7d2fe)',
    image:
      'cute kawaii illustration, rounded chubby shapes, pastel colors, friendly faces on objects, playful',
    svg: 'estilo kawaii: formas redondeadas y regordetas, colores pastel, caritas simpáticas en los objetos',
  },
  {
    id: 'engraving',
    label: 'Grabado clásico',
    swatch: 'repeating-linear-gradient(0deg,#fef3c7 0 3px,#78350f 3px 4px)',
    image:
      'classic 19th-century engraving, fine line hatching, sepia ink on aged paper, encyclopedic plate style',
    svg: 'grabado clásico de enciclopedia: tinta sepia, rayado de líneas finas paralelas para el sombreado, fondo color papel antiguo',
  },
];

export const DEFAULT_ILLUSTRATION_STYLE: IllustrationStyleId = 'auto';

export function getIllustrationStyle(id?: string): IllustrationStyle {
  return ILLUSTRATION_STYLES.find((s) => s.id === id) ?? ILLUSTRATION_STYLES[0];
}
