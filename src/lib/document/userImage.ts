import type { ExtractedImage } from '../../types/studio';

const MAX_SIDE = 1600;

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

/**
 * Converts a user-uploaded image file (any browser-decodable format) to a PNG
 * ExtractedImage, so the EPUB generator can package it like any other figure.
 */
export async function createUserImageFromFile(
  file: File,
  indexNumber: number,
  caption?: string,
): Promise<ExtractedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('El archivo seleccionado no es una imagen.');
  }

  const srcUrl = URL.createObjectURL(file);
  let el: HTMLImageElement;
  try {
    el = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      img.src = srcUrl;
    });
  } finally {
    URL.revokeObjectURL(srcUrl);
  }

  const natW = el.naturalWidth || 800;
  const natH = el.naturalHeight || 600;
  const scale = Math.min(1, MAX_SIDE / Math.max(natW, natH));
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar la imagen.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(el, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) throw new Error('No se pudo convertir la imagen a PNG.');

  const numStr = String(indexNumber).padStart(2, '0');
  return {
    id: `img_user_${numStr}`,
    tag: `[IMG_USER_${numStr}]`,
    pageNumber: 1,
    x: 0,
    y: 0,
    yRatio: 0.5,
    width,
    height,
    blob,
    objectUrl: URL.createObjectURL(blob),
    base64: await blobToBase64(blob),
    mimeType: 'image/png',
    selected: true,
    source: 'user',
    caption: caption?.trim() || undefined,
    userAdded: true,
  };
}

/** Next free numeric suffix for ids like `img_gen_07` / `img_user_03`. */
export function nextImageIndex(images: ExtractedImage[], prefix: string): number {
  let max = 0;
  for (const img of images) {
    if (img.id.startsWith(prefix)) {
      const n = parseInt(img.id.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max + 1;
}
