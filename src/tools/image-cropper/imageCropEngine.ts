import { inspectImageFile, type InspectedImage } from '../image-converter/imageConverterEngine';

export type CropOutputFormat = 'png' | 'jpeg' | 'webp';

export interface CropRectPx {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropTransform {
  rotate90: number; // 0 | 90 | 180 | 270
  straightenDeg: number; // -45 .. 45
  flipH: boolean;
  flipV: boolean;
}

export interface CropExportOptions {
  format: CropOutputFormat;
  quality: number; // 0.1 .. 1.0 (for jpeg/webp)
  circleMask: boolean;
  borderRadiusPct: number; // 0 .. 50
  outputScale: number; // 0.25 .. 1.0
  backgroundColor: string;
}

export async function loadImageForCropper(file: File): Promise<InspectedImage> {
  return await inspectImageFile(file);
}

/**
 * Renders the source image with current rotation/flip onto an intermediate canvas
 * so crop coordinates map 1:1 to what the user sees on screen.
 */
export function renderTransformedSourceCanvas(
  img: HTMLImageElement,
  transform: CropTransform
): HTMLCanvasElement {
  const totalDeg = ((transform.rotate90 + transform.straightenDeg) % 360 + 360) % 360;
  const rad = (totalDeg * Math.PI) / 180;
  const isRightAngleSwap = transform.rotate90 % 180 !== 0;

  const baseW = isRightAngleSwap ? img.naturalHeight : img.naturalWidth;
  const baseH = isRightAngleSwap ? img.naturalWidth : img.naturalHeight;

  // Keep canvas dimensions equal to right-angle rotated bounding box; straighten zooms subtly to avoid corners if desired,
  // or draws centered cleanly on the canvas.
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, baseW);
  canvas.height = Math.max(1, baseH);

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create canvas context.');

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.scale(transform.flipH ? -1 : 1, transform.flipV ? -1 : 1);

  // Subtle auto-zoom when straightening so angled edges don't leave empty wedges
  if (transform.straightenDeg !== 0) {
    const absRad = Math.abs((transform.straightenDeg * Math.PI) / 180);
    const zoom = Math.cos(absRad) + Math.sin(absRad) * Math.max(baseW / baseH, baseH / baseW);
    ctx.scale(zoom, zoom);
  }

  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.restore();

  return canvas;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.quadraticCurveTo(w, 0, w, r);
  ctx.lineTo(w, h - r);
  ctx.quadraticCurveTo(w, h, w - r, h);
  ctx.lineTo(r, h);
  ctx.quadraticCurveTo(0, h, 0, h - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
}

export async function exportCroppedImage(
  transformedCanvas: HTMLCanvasElement,
  crop: CropRectPx,
  options: CropExportOptions
): Promise<{ blob: Blob; url: string; width: number; height: number }> {
  const scale = Math.min(1, Math.max(0.1, options.outputScale));
  const sx = Math.max(0, Math.min(transformedCanvas.width - 1, Math.round(crop.x)));
  const sy = Math.max(0, Math.min(transformedCanvas.height - 1, Math.round(crop.y)));
  const sw = Math.max(1, Math.min(transformedCanvas.width - sx, Math.round(crop.width)));
  const sh = Math.max(1, Math.min(transformedCanvas.height - sy, Math.round(crop.height)));

  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not create output canvas.');

  const supportsAlpha = options.format !== 'jpeg';
  if (!supportsAlpha) {
    ctx.fillStyle = options.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
  }

  if (options.circleMask) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(outW / 2, outH / 2, outW / 2, outH / 2, 0, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(transformedCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
    ctx.restore();
  } else if (options.borderRadiusPct > 0) {
    const radius = (Math.min(outW, outH) * options.borderRadiusPct) / 100;
    ctx.save();
    traceRoundedRect(ctx, outW, outH, radius);
    ctx.clip();
    ctx.drawImage(transformedCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
    ctx.restore();
  } else {
    ctx.drawImage(transformedCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
  }

  const mime =
    options.format === 'png'
      ? 'image/png'
      : options.format === 'jpeg'
        ? 'image/jpeg'
        : 'image/webp';

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode cropped image.'))),
      mime,
      options.format === 'png' ? undefined : options.quality
    );
  });

  return {
    blob,
    url: URL.createObjectURL(blob),
    width: outW,
    height: outH,
  };
}
