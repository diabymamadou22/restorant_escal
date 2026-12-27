export const DISH_IMAGE_SCHEME = 'dish-img://';
export const MAX_IMAGE_DATA_URL_LENGTH = 160000;

export function isDishImageRef(src?: string): boolean {
  return Boolean(src && src.startsWith(DISH_IMAGE_SCHEME));
}

export function extractDishImageId(src: string): string {
  return src.slice(DISH_IMAGE_SCHEME.length).replace(/[^a-zA-Z0-9_-]/g, '');
}

export function makeDishImageRef(imageId: string): string {
  return `${DISH_IMAGE_SCHEME}${imageId}`;
}

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/src/assets/')) return true;
  if (trimmed.startsWith('/')) return true;
  if (trimmed.startsWith(DISH_IMAGE_SCHEME)) return true;
  if (trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function compressDishImageFile(file: File): Promise<{
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/webp';
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner un fichier image.');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Impossible de lire cette image."));
      el.src = bitmapUrl;
    });

    const targetSteps = [
      { maxW: 520, maxH: 390, quality: 0.72 },
      { maxW: 440, maxH: 330, quality: 0.64 },
      { maxW: 360, maxH: 270, quality: 0.56 },
      { maxW: 280, maxH: 210, quality: 0.5 },
    ];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error("Votre navigateur ne permet pas de compresser l'image.");
    }

    // Use image/jpeg for universal Safari/iOS/Android/Chrome compatibility
    const mimeType: 'image/jpeg' = 'image/jpeg';

    for (const step of targetSteps) {
      // Crop cleanly to 4:3 centered so dish cards look crisp everywhere
      const targetRatio = 4 / 3;
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      const srcRatio = srcW / srcH;

      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;
      if (srcRatio > targetRatio) {
        sw = srcH * targetRatio;
        sx = (srcW - sw) / 2;
      } else {
        sh = srcW / targetRatio;
        sy = (srcH - sh) / 2;
      }

      const outW = Math.min(step.maxW, Math.max(120, Math.round(sw)));
      const outH = Math.round((outW * 3) / 4);
      canvas.width = outW;
      canvas.height = outH;

      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

      const dataUrl = canvas.toDataURL(mimeType, step.quality);
      if (dataUrl.length <= MAX_IMAGE_DATA_URL_LENGTH) {
        return { dataUrl, mimeType };
      }
    }

    throw new Error("Image trop volumineuse après compression. Essayez une autre photo.");
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

// Simple session + localStorage cache for Firestore-backed dish images
const memoryImageCache = new Map<string, string>();
const STORAGE_PREFIX = 'tf_dish_img_';

function makeImageCacheKey(imageId: string, tenantId?: string | null): string {
  return tenantId ? `${tenantId}:${imageId}` : imageId;
}

export function getCachedDishImage(imageId: string, tenantId?: string | null): string | undefined {
  const key = makeImageCacheKey(imageId, tenantId);
  const inMem = memoryImageCache.get(key);
  if (inMem) return inMem;
  try {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem(`${STORAGE_PREFIX}${key}`) : null;
    if (stored) {
      memoryImageCache.set(key, stored);
      return stored;
    }
  } catch {
    // ignore storage access errors
  }
  return undefined;
}

export function setCachedDishImage(imageId: string, dataUrl: string, tenantId?: string | null): void {
  const key = makeImageCacheKey(imageId, tenantId);
  memoryImageCache.set(key, dataUrl);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, dataUrl);
    }
  } catch {
    // ignore quota errors
  }
}
