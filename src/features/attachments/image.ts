/**
 * Browser-only image derivative generation.
 *
 * The uploaded original is never modified (archive master, EXIF/GPS intact).
 * We generate two EXIF-stripped WebP (or JPEG fallback) previews locally so we
 * do not need Supabase Image Transformations (Pro-only):
 *   - thumb: max edge 320px  (gallery tiles)
 *   - display: max edge 2048px (lightbox)
 *
 * GIFs are left untouched (re-encoding would lose animation); PDFs have no
 * image derivatives.
 */
import { MAX_DISPLAY_EDGE, MAX_THUMB_EDGE, isGifMime, isImageMime, normalizeMime } from './lib';

export interface ImageDerivatives {
  width: number | null;
  height: number | null;
  thumb: Blob | null;
  display: Blob | null;
}

const EMPTY: ImageDerivatives = { width: null, height: null, thumb: null, display: null };

function scaledSize(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function loadImage(file: File): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, revoke: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image'));
    };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

async function renderDerivative(
  img: HTMLImageElement,
  width: number,
  height: number,
  quality: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(img, 0, 0, width, height);

  let blob = await toBlob(canvas, 'image/webp', quality);
  if (blob && blob.type === 'image/webp') return blob;

  // JPEG fallback for browsers without WebP encoding: flatten transparency to white.
  const fallback = document.createElement('canvas');
  fallback.width = width;
  fallback.height = height;
  const fallbackCtx = fallback.getContext('2d');
  if (!fallbackCtx) throw new Error('Canvas is not available');
  fallbackCtx.fillStyle = '#ffffff';
  fallbackCtx.fillRect(0, 0, width, height);
  fallbackCtx.drawImage(img, 0, 0, width, height);
  blob = await toBlob(fallback, 'image/jpeg', quality);
  if (!blob) throw new Error('Could not encode image preview');
  return blob;
}

/**
 * Generate EXIF-stripped preview derivatives for an image file.
 * Returns nulls for non-images/PDFs. Throws if an image cannot be decoded so
 * callers can decide whether to reject the upload rather than silently store
 * an unusable image.
 */
export async function createImageDerivatives(file: File): Promise<ImageDerivatives> {
  const mime = normalizeMime(file);
  if (!isImageMime(mime)) return EMPTY;

  const { img, revoke } = await loadImage(file);
  try {
    const width = img.naturalWidth || null;
    const height = img.naturalHeight || null;
    if (!width || !height) return EMPTY;
    if (isGifMime(mime)) {
      // Animated GIF: keep only the original (animation preserved).
      return { width, height, thumb: null, display: null };
    }

    const thumbSize = scaledSize(width, height, MAX_THUMB_EDGE);
    const displaySize = scaledSize(width, height, MAX_DISPLAY_EDGE);
    const thumb = await renderDerivative(img, thumbSize.width, thumbSize.height, 0.8);
    const display = await renderDerivative(img, displaySize.width, displaySize.height, 0.82);
    return { width, height, thumb, display };
  } finally {
    revoke();
  }
}
