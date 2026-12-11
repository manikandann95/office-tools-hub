import JSZip from 'jszip';
import { triggerBlobDownload } from '../../lib/pdfWorker';

export type TargetImageFormat =
  | 'png'
  | 'jpg'
  | 'jpeg'
  | 'webp'
  | 'avif'
  | 'bmp'
  | 'ico';

export interface FormatSpec {
  id: TargetImageFormat;
  label: string;
  extension: string;
  mime: string;
  supportsTransparency: boolean;
  isLossy: boolean;
  description: string;
  bestFor: string;
}

export const IMAGE_FORMATS: FormatSpec[] = [
  {
    id: 'png',
    label: 'PNG',
    extension: 'png',
    mime: 'image/png',
    supportsTransparency: true,
    isLossy: false,
    description: 'Lossless compression with full alpha transparency.',
    bestFor: 'Logos, UI screenshots, text & graphics',
  },
  {
    id: 'jpg',
    label: 'JPG',
    extension: 'jpg',
    mime: 'image/jpeg',
    supportsTransparency: false,
    isLossy: true,
    description: 'Compact lossy compression; transparent areas become solid.',
    bestFor: 'Photos & email attachments',
  },
  {
    id: 'jpeg',
    label: 'JPEG',
    extension: 'jpeg',
    mime: 'image/jpeg',
    supportsTransparency: false,
    isLossy: true,
    description: 'Identical to JPG encoding, exported with .jpeg extension.',
    bestFor: 'Portals requiring .jpeg extension',
  },
  {
    id: 'webp',
    label: 'WebP',
    extension: 'webp',
    mime: 'image/webp',
    supportsTransparency: true,
    isLossy: true,
    description: 'Modern web format supporting both transparency and high compression.',
    bestFor: 'Websites & fast-loading pages',
  },
  {
    id: 'avif',
    label: 'AVIF',
    extension: 'avif',
    mime: 'image/avif',
    supportsTransparency: true,
    isLossy: true,
    description: 'Next-gen ultra-small format with alpha transparency.',
    bestFor: 'Smallest possible web images',
  },
  {
    id: 'bmp',
    label: 'BMP',
    extension: 'bmp',
    mime: 'image/bmp',
    supportsTransparency: false,
    isLossy: false,
    description: 'Uncompressed raw bitmap (large file size, no transparency).',
    bestFor: 'Legacy Windows / hardware tools',
  },
  {
    id: 'ico',
    label: 'ICO',
    extension: 'ico',
    mime: 'image/x-icon',
    supportsTransparency: true,
    isLossy: false,
    description: 'Windows icon container (auto-fitted up to 256×256 PNG-ICO).',
    bestFor: 'Website favicons & app icons',
  },
];

export interface InspectedImage {
  id: string;
  file: File;
  name: string;
  baseName: string;
  originalSize: number;
  originalMime: string;
  width: number;
  height: number;
  hasTransparency: boolean;
  previewUrl: string;
  element: HTMLImageElement;
}

export interface ConvertImageOptions {
  format: TargetImageFormat;
  quality: number; // 0.1 .. 1.0
  scalePercent: number; // 10 .. 100
  icoSize: number; // 32 | 64 | 128 | 256
  flattenTransparency: boolean;
  backgroundColor: string;
}

export interface ConvertedPreviewResult {
  blob: Blob;
  url: string;
  outputSize: number;
  outputWidth: number;
  outputHeight: number;
}

let cachedAvifSupport: boolean | null = null;

export async function checkAvifEncodeSupport(): Promise<boolean> {
  if (cachedAvifSupport !== null) return cachedAvifSupport;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const blob = await new Promise<Blob | null>((resolve) =>
    c.toBlob((b) => resolve(b), 'image/avif', 0.8)
  );
  cachedAvifSupport = Boolean(blob && blob.type === 'image/avif');
  return cachedAvifSupport;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFormatSpec(id: TargetImageFormat): FormatSpec {
  return IMAGE_FORMATS.find((f) => f.id === id) ?? IMAGE_FORMATS[0];
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

export async function inspectImageFile(file: File): Promise<InspectedImage> {
  const lowerName = file.name.toLowerCase();
  const hasHeicExt = /\.(heic|heif)$/i.test(lowerName) || /image\/hei[cf]/i.test(file.type);

  let sourceBlob: Blob = file;
  let detectedMime = file.type || 'image/unknown';

  // Detect HEIC/HEIF either by extension/MIME or magic bytes, and decode to lossless PNG via lazy-loaded heic-to
  const { isHeic, heicTo } = await import('heic-to');
  const magicIsHeic = hasHeicExt || (await isHeic(file).catch(() => false));
  if (magicIsHeic) {
    detectedMime = 'image/heic';
    sourceBlob = await heicTo({
      blob: file,
      type: 'image/png',
    });
  }

  const dataUrl = await blobToDataUrl(sourceBlob);

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Unsupported or corrupted image: ${file.name}`));
    el.src = dataUrl;
  });

  // Scan alpha channel on a small sample canvas (fast even for 4K/8K photos)
  const sampleMax = 400;
  const ratio = Math.min(1, sampleMax / Math.max(1, img.naturalWidth, img.naturalHeight));
  const sw = Math.max(1, Math.round(img.naturalWidth * ratio));
  const sh = Math.max(1, Math.round(img.naturalHeight * ratio));

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sw;
  sampleCanvas.height = sh;
  const sctx = sampleCanvas.getContext('2d');
  let hasTransparency = false;

  if (sctx) {
    sctx.drawImage(img, 0, 0, sw, sh);
    const data = sctx.getImageData(0, 0, sw, sh).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) {
        hasTransparency = true;
        break;
      }
    }
  }

  return {
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    name: file.name,
    baseName: file.name.replace(/\.[^.]+$/, '') || 'image',
    originalSize: file.size,
    originalMime: detectedMime,
    width: img.naturalWidth,
    height: img.naturalHeight,
    hasTransparency,
    previewUrl: dataUrl,
    element: img,
  };
}

/**
 * Pure-JS 24-bit uncompressed BMP encoder from canvas ImageData.
 */
function encodeCanvasToBmpBlob(canvas: HTMLCanvasElement): Blob {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D context for BMP encoding.');
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const rowStride = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowStride * height;
  const fileSize = 54 + pixelArraySize;
  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);

  // BITMAPFILEHEADER (14 bytes)
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive height = bottom-up rows
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  const bytes = new Uint8Array(buffer);
  for (let y = 0; y < height; y++) {
    const srcRow = height - 1 - y;
    const rowOffset = 54 + y * rowStride;
    for (let x = 0; x < width; x++) {
      const sIdx = (srcRow * width + x) * 4;
      const dIdx = rowOffset + x * 3;
      bytes[dIdx] = imgData[sIdx + 2]; // B
      bytes[dIdx + 1] = imgData[sIdx + 1]; // G
      bytes[dIdx + 2] = imgData[sIdx]; // R
    }
  }

  return new Blob([buffer], { type: 'image/bmp' });
}

/**
 * Pure-JS PNG-payload Windows .ICO encoder.
 */
async function encodeCanvasToIcoBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode ICO inner PNG.'))),
      'image/png'
    );
  });
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
  const w = canvas.width >= 256 ? 0 : canvas.width;
  const h = canvas.height >= 256 ? 0 : canvas.height;

  const headerSize = 6 + 16;
  const out = new Uint8Array(headerSize + pngBytes.length);
  const view = new DataView(out.buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, 1, true); // count = 1 image

  // ICONDIRENTRY (16 bytes)
  view.setUint8(6, w);
  view.setUint8(7, h);
  view.setUint8(8, 0); // palette colors
  view.setUint8(9, 0); // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, pngBytes.length, true); // image data size
  view.setUint32(18, headerSize, true); // offset

  out.set(pngBytes, headerSize);
  return new Blob([out.buffer], { type: 'image/x-icon' });
}

export async function convertSingleImage(
  image: InspectedImage,
  options: ConvertImageOptions
): Promise<ConvertedPreviewResult> {
  const spec = getFormatSpec(options.format);
  let targetWidth: number;
  let targetHeight: number;

  if (options.format === 'ico') {
    const size = Math.min(256, Math.max(16, options.icoSize));
    targetWidth = size;
    targetHeight = size;
  } else {
    const scale = Math.min(1, Math.max(0.1, options.scalePercent / 100));
    targetWidth = Math.max(1, Math.round(image.width * scale));
    targetHeight = Math.max(1, Math.round(image.height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create 2D canvas context.');

  const mustFlatten = !spec.supportsTransparency || options.flattenTransparency;
  if (mustFlatten) {
    ctx.fillStyle = options.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }

  if (options.format === 'ico') {
    // Letterbox / center-fit square ICO cleanly while preserving aspect ratio
    const fitScale = Math.min(targetWidth / image.width, targetHeight / image.height);
    const dw = Math.round(image.width * fitScale);
    const dh = Math.round(image.height * fitScale);
    const dx = Math.round((targetWidth - dw) / 2);
    const dy = Math.round((targetHeight - dh) / 2);
    ctx.drawImage(image.element, dx, dy, dw, dh);
  } else {
    ctx.drawImage(image.element, 0, 0, targetWidth, targetHeight);
  }

  let blob: Blob;
  if (options.format === 'bmp') {
    blob = encodeCanvasToBmpBlob(canvas);
  } else if (options.format === 'ico') {
    blob = await encodeCanvasToIcoBlob(canvas);
  } else {
    blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (!b) {
            reject(new Error(`${spec.label} encoding is not supported in this browser.`));
            return;
          }
          resolve(b);
        },
        spec.mime,
        spec.isLossy ? options.quality : undefined
      );
    });
  }

  const url = URL.createObjectURL(blob);
  return {
    blob,
    url,
    outputSize: blob.size,
    outputWidth: targetWidth,
    outputHeight: targetHeight,
  };
}

export async function exportBatchImagesAsZip(
  images: InspectedImage[],
  options: ConvertImageOptions,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const spec = getFormatSpec(options.format);
  if (images.length === 1) {
    onProgress?.(1, 1);
    const res = await convertSingleImage(images[0], options);
    URL.revokeObjectURL(res.url);
    triggerBlobDownload(res.blob, `${images[0].baseName}.${spec.extension}`);
    return;
  }

  const zip = new JSZip();
  for (let i = 0; i < images.length; i++) {
    onProgress?.(i + 1, images.length);
    const res = await convertSingleImage(images[i], options);
    URL.revokeObjectURL(res.url);
    zip.file(`${images[i].baseName}.${spec.extension}`, res.blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `converted-images-${spec.extension}.zip`);
}
