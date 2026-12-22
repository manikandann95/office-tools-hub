import JSZip from 'jszip';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { inspectImageFile, InspectedImage } from '../image-converter/imageConverterEngine';

export const ALLOWED_IMAGE_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'webp',
  'avif',
  'bmp',
  'ico',
  'heic',
  'heif',
] as const;

const ALLOWED_EXT_SET = new Set<string>(ALLOWED_IMAGE_EXTENSIONS);

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  heic: 'image/heic',
  heif: 'image/heif',
};

const IGNORED_ARCHIVE_BASENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

export type RotationDegrees = 0 | 90 | 180 | 270;
export type PdfPageSizePreset = 'a4' | 'letter' | 'legal' | 'fit';
export type PdfOrientationMode = 'auto' | 'portrait' | 'landscape';
export type PdfMarginPreset = 'none' | 'narrow' | 'standard' | 'wide';
export type PdfFitMode = 'contain' | 'cover';
export type PdfQualityPreset = 'high' | 'balanced' | 'compact' | 'lossless';

export interface PdfImageItem extends InspectedImage {
  sourceLabel: string;
  rotation: RotationDegrees;
}

export interface ImageToPdfOptions {
  pageSize: PdfPageSizePreset;
  orientation: PdfOrientationMode;
  marginPreset: PdfMarginPreset;
  fitMode: PdfFitMode;
  backgroundColor: string;
  qualityPreset: PdfQualityPreset;
  showPageNumbers: boolean;
  pdfTitle: string;
}

export interface PagePlacementGeometry {
  pageWidthPt: number;
  pageHeightPt: number;
  marginPt: number;
  boxX: number;
  boxY: number;
  boxWidthPt: number;
  boxHeightPt: number;
  drawX: number;
  drawY: number;
  drawWidthPt: number;
  drawHeightPt: number;
  rotatedImageWidth: number;
  rotatedImageHeight: number;
}

export interface LoadImagesBatchResult {
  items: PdfImageItem[];
  errors: string[];
  zipNotes: string[];
}

export interface BuiltPdfResult {
  pdfBytes: Uint8Array;
  pageCount: number;
  fileSize: number;
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

function isIgnoredArchiveJunk(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) {
    return true;
  }
  const base = normalized.split('/').pop()?.toLowerCase() ?? '';
  if (!base || base.startsWith('._')) return true;
  return IGNORED_ARCHIVE_BASENAMES.has(base);
}

function isZipFile(file: File): boolean {
  const ext = getExtension(file.name);
  return (
    ext === 'zip' ||
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed'
  );
}

async function isSupportedImageFile(file: File): Promise<boolean> {
  const ext = getExtension(file.name);
  if (ALLOWED_EXT_SET.has(ext)) return true;
  if (file.type && file.type.startsWith('image/')) {
    const sub = file.type.slice('image/'.length).toLowerCase();
    if (
      ALLOWED_EXT_SET.has(sub) ||
      sub === 'x-icon' ||
      sub === 'vnd.microsoft.icon' ||
      sub === 'x-ms-bmp'
    ) {
      return true;
    }
  }
  try {
    const { isHeic } = await import('heic-to');
    if (await isHeic(file)) return true;
  } catch {
    // ignore magic-byte probe failure
  }
  return false;
}

export async function extractAndLoadImageInputs(
  inputFiles: FileList | File[],
  onProgress?: (msg: string) => void
): Promise<LoadImagesBatchResult> {
  const files = Array.from(inputFiles);
  const items: PdfImageItem[] = [];
  const errors: string[] = [];
  const zipNotes: string[] = [];

  for (const file of files) {
    if (isZipFile(file)) {
      onProgress?.(`Inspecting archive "${file.name}" in browser...`);
      try {
        const archive = await JSZip.loadAsync(file);
        const fileEntries: Array<{ path: string; name: string; entry: JSZip.JSZipObject }> = [];
        const invalidEntries: string[] = [];

        archive.forEach((relativePath, zipEntry) => {
          if (zipEntry.dir || isIgnoredArchiveJunk(relativePath)) {
            return;
          }
          const cleanName = relativePath.split('/').pop() || relativePath;
          const ext = getExtension(cleanName);
          if (!ALLOWED_EXT_SET.has(ext)) {
            invalidEntries.push(relativePath);
          } else {
            fileEntries.push({ path: relativePath, name: cleanName, entry: zipEntry });
          }
        });

        if (invalidEntries.length > 0) {
          const sample = invalidEntries.slice(0, 4).join(', ');
          const extra = invalidEntries.length > 4 ? ` (+${invalidEntries.length - 4} more)` : '';
          errors.push(
            `"${file.name}" rejected: ZIP archive must contain only image files. Found unsupported file(s): ${sample}${extra}.`
          );
          continue;
        }

        if (fileEntries.length === 0) {
          errors.push(`"${file.name}" contains no image files.`);
          continue;
        }

        fileEntries.sort((a, b) =>
          a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' })
        );

        let loadedFromZip = 0;
        for (let i = 0; i < fileEntries.length; i++) {
          const itemEntry = fileEntries[i];
          onProgress?.(
            `Decoding ${itemEntry.name} (${i + 1}/${fileEntries.length}) from "${file.name}"...`
          );
          try {
            const blob = await itemEntry.entry.async('blob');
            const ext = getExtension(itemEntry.name);
            const extractedFile = new File([blob], itemEntry.name, {
              type: EXT_TO_MIME[ext] || 'application/octet-stream',
            });
            const inspected = await inspectImageFile(extractedFile);
            items.push({
              ...inspected,
              sourceLabel: file.name,
              rotation: 0,
            });
            loadedFromZip++;
          } catch (err) {
            errors.push(
              `Could not decode "${itemEntry.path}" inside "${file.name}": ${
                err instanceof Error ? err.message : 'Invalid image'
              }`
            );
          }
        }
        if (loadedFromZip > 0) {
          zipNotes.push(`Extracted ${loadedFromZip} image(s) from "${file.name}".`);
        }
      } catch (err) {
        errors.push(
          `Failed to read ZIP "${file.name}": ${
            err instanceof Error ? err.message : 'Corrupted or encrypted archive'
          }`
        );
      }
      continue;
    }

    const supported = await isSupportedImageFile(file);
    if (!supported) {
      errors.push(
        `"${file.name}" is not a supported format. Accepted: PNG, JPG, JPEG, WebP, AVIF, BMP, ICO, HEIC, HEIF, or a ZIP of images.`
      );
      continue;
    }

    onProgress?.(`Decoding "${file.name}" locally...`);
    try {
      const inspected = await inspectImageFile(file);
      items.push({
        ...inspected,
        sourceLabel: 'Local file',
        rotation: 0,
      });
    } catch (err) {
      errors.push(
        `Could not decode "${file.name}": ${err instanceof Error ? err.message : 'Invalid image'}`
      );
    }
  }

  return { items, errors, zipNotes };
}

export function getMarginPoints(preset: PdfMarginPreset): number {
  const mmToPt = 72 / 25.4;
  switch (preset) {
    case 'none':
      return 0;
    case 'narrow':
      return Math.round(8 * mmToPt * 100) / 100;
    case 'standard':
      return Math.round(15 * mmToPt * 100) / 100;
    case 'wide':
      return Math.round(25 * mmToPt * 100) / 100;
  }
}

export function computePdfPageGeometry(
  rawWidth: number,
  rawHeight: number,
  rotation: RotationDegrees,
  options: Pick<ImageToPdfOptions, 'pageSize' | 'orientation' | 'marginPreset' | 'fitMode'>
): PagePlacementGeometry {
  const swap = rotation === 90 || rotation === 270;
  const rotW = Math.max(1, swap ? rawHeight : rawWidth);
  const rotH = Math.max(1, swap ? rawWidth : rawHeight);

  let pageW: number;
  let pageH: number;

  if (options.pageSize === 'fit') {
    // Convert pixels at 96 DPI into PDF points (72pt/in), clamped to PDF spec limits
    const rawPtW = (rotW * 72) / 96;
    const rawPtH = (rotH * 72) / 96;
    const maxAllowed = 4000;
    const scaleDown = Math.min(1, maxAllowed / Math.max(rawPtW, rawPtH));
    pageW = Math.max(72, rawPtW * scaleDown);
    pageH = Math.max(72, rawPtH * scaleDown);
  } else {
    const baseSizes: Record<'a4' | 'letter' | 'legal', [number, number]> = {
      a4: [595.28, 841.89],
      letter: [612, 792],
      legal: [612, 1008],
    };
    const [shortSide, longSide] = baseSizes[options.pageSize];
    const wantLandscape =
      options.orientation === 'landscape' ||
      (options.orientation === 'auto' && rotW > rotH);
    pageW = wantLandscape ? longSide : shortSide;
    pageH = wantLandscape ? shortSide : longSide;
  }

  const rawMargin = getMarginPoints(options.marginPreset);
  const marginPt = Math.min(rawMargin, Math.min(pageW, pageH) * 0.25);
  const boxWidthPt = Math.max(1, pageW - marginPt * 2);
  const boxHeightPt = Math.max(1, pageH - marginPt * 2);
  const boxX = marginPt;
  const boxY = marginPt;

  if (options.fitMode === 'cover') {
    return {
      pageWidthPt: pageW,
      pageHeightPt: pageH,
      marginPt,
      boxX,
      boxY,
      boxWidthPt,
      boxHeightPt,
      drawX: boxX,
      drawY: boxY,
      drawWidthPt: boxWidthPt,
      drawHeightPt: boxHeightPt,
      rotatedImageWidth: rotW,
      rotatedImageHeight: rotH,
    };
  }

  const scale = Math.min(boxWidthPt / rotW, boxHeightPt / rotH);
  const drawWidthPt = rotW * scale;
  const drawHeightPt = rotH * scale;
  const drawX = boxX + (boxWidthPt - drawWidthPt) / 2;
  const drawY = boxY + (boxHeightPt - drawHeightPt) / 2;

  return {
    pageWidthPt: pageW,
    pageHeightPt: pageH,
    marginPt,
    boxX,
    boxY,
    boxWidthPt,
    boxHeightPt,
    drawX,
    drawY,
    drawWidthPt,
    drawHeightPt,
    rotatedImageWidth: rotW,
    rotatedImageHeight: rotH,
  };
}

function hexToPdfRgb(hex: string): ReturnType<typeof rgb> {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return rgb(Number.isFinite(r) ? r : 1, Number.isFinite(g) ? g : 1, Number.isFinite(b) ? b : 1);
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma < 128;
}

function getTargetMaxDim(preset: PdfQualityPreset): number | null {
  switch (preset) {
    case 'compact':
      return 1800;
    case 'balanced':
      return 2600;
    case 'high':
    case 'lossless':
      return null;
  }
}

function renderRotatedOrCroppedCanvas(
  item: PdfImageItem,
  geometry: PagePlacementGeometry,
  options: ImageToPdfOptions,
  forceOpaqueBackground: boolean
): HTMLCanvasElement {
  const swap = item.rotation === 90 || item.rotation === 270;
  const rotW = swap ? item.height : item.width;
  const rotH = swap ? item.width : item.height;

  // Step 1: Rotate source image cleanly onto intermediate canvas if needed
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rctx = rotCanvas.getContext('2d');
  if (!rctx) throw new Error('Could not initialize 2D canvas for PDF image encoding.');

  rctx.save();
  rctx.translate(rotW / 2, rotH / 2);
  rctx.rotate((item.rotation * Math.PI) / 180);
  rctx.drawImage(item.element, -item.width / 2, -item.height / 2, item.width, item.height);
  rctx.restore();

  // Step 2: Determine crop area (for cover mode) and optional max-dimension cap
  let srcX = 0;
  let srcY = 0;
  let srcW = rotW;
  let srcH = rotH;

  if (options.fitMode === 'cover') {
    const targetAspect = geometry.boxWidthPt / geometry.boxHeightPt;
    const imgAspect = rotW / rotH;
    if (imgAspect > targetAspect) {
      srcW = Math.max(1, Math.round(rotH * targetAspect));
      srcX = Math.round((rotW - srcW) / 2);
    } else if (imgAspect < targetAspect) {
      srcH = Math.max(1, Math.round(rotW / targetAspect));
      srcY = Math.round((rotH - srcH) / 2);
    }
  }

  const maxDim = getTargetMaxDim(options.qualityPreset);
  let outW = srcW;
  let outH = srcH;
  if (maxDim && Math.max(srcW, srcH) > maxDim) {
    const scale = maxDim / Math.max(srcW, srcH);
    outW = Math.max(1, Math.round(srcW * scale));
    outH = Math.max(1, Math.round(srcH * scale));
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) throw new Error('Could not initialize output canvas.');

  if (forceOpaqueBackground) {
    octx.fillStyle = options.backgroundColor;
    octx.fillRect(0, 0, outW, outH);
  }
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(rotCanvas, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

  return outCanvas;
}

async function canvasToUint8Array(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality?: number
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (!b) reject(new Error('Failed to encode canvas image for PDF.'));
        else resolve(b);
      },
      mime,
      quality
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

async function prepareEmbeddedPdfImage(
  pdfDoc: PDFDocument,
  item: PdfImageItem,
  geometry: PagePlacementGeometry,
  options: ImageToPdfOptions
) {
  const canPassThroughOriginal =
    item.rotation === 0 && options.fitMode === 'contain';

  // Fast, zero-recompression pass-through for native JPEG or lossless PNG when eligible
  if (
    canPassThroughOriginal &&
    options.qualityPreset === 'high' &&
    item.originalMime === 'image/jpeg'
  ) {
    const raw = new Uint8Array(await item.file.arrayBuffer());
    return await pdfDoc.embedJpg(raw);
  }

  if (
    canPassThroughOriginal &&
    (options.qualityPreset === 'lossless' ||
      (options.qualityPreset === 'high' && item.hasTransparency)) &&
    item.originalMime === 'image/png'
  ) {
    const raw = new Uint8Array(await item.file.arrayBuffer());
    return await pdfDoc.embedPng(raw);
  }

  const preferPng =
    options.qualityPreset === 'lossless' ||
    (options.qualityPreset === 'high' && item.hasTransparency);

  const canvas = renderRotatedOrCroppedCanvas(item, geometry, options, !preferPng);
  if (preferPng) {
    const pngBytes = await canvasToUint8Array(canvas, 'image/png');
    return await pdfDoc.embedPng(pngBytes);
  }

  const jpegQuality =
    options.qualityPreset === 'high'
      ? 0.92
      : options.qualityPreset === 'balanced'
      ? 0.82
      : 0.68;
  const jpgBytes = await canvasToUint8Array(canvas, 'image/jpeg', jpegQuality);
  return await pdfDoc.embedJpg(jpgBytes);
}

export async function buildPdfFromImages(
  items: PdfImageItem[],
  options: ImageToPdfOptions,
  onProgress?: (current: number, total: number, filename: string) => void
): Promise<BuiltPdfResult> {
  if (items.length === 0) {
    throw new Error('Add at least one image to generate a PDF.');
  }

  const pdfDoc = await PDFDocument.create();
  if (options.pdfTitle.trim()) {
    pdfDoc.setTitle(options.pdfTitle.trim());
  }
  pdfDoc.setCreator('OfficeTools Hub (In-Browser)');
  pdfDoc.setProducer('OfficeTools Hub · pdf-lib');

  const font = options.showPageNumbers
    ? await pdfDoc.embedFont(StandardFonts.Helvetica)
    : null;
  const bgRgb = hexToPdfRgb(options.backgroundColor);
  const darkBg = isDarkHex(options.backgroundColor);
  const footerColor = darkBg ? rgb(0.85, 0.88, 0.92) : rgb(0.32, 0.36, 0.42);

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i + 1, items.length, item.name);

    const geometry = computePdfPageGeometry(
      item.width,
      item.height,
      item.rotation,
      options
    );
    const page = pdfDoc.addPage([geometry.pageWidthPt, geometry.pageHeightPt]);

    page.drawRectangle({
      x: 0,
      y: 0,
      width: geometry.pageWidthPt,
      height: geometry.pageHeightPt,
      color: bgRgb,
    });

    const embedded = await prepareEmbeddedPdfImage(pdfDoc, item, geometry, options);
    page.drawImage(embedded, {
      x: geometry.drawX,
      y: geometry.drawY,
      width: geometry.drawWidthPt,
      height: geometry.drawHeightPt,
    });

    if (font && options.showPageNumbers) {
      const label = `Page ${i + 1} of ${items.length}`;
      const fontSize = 9;
      const textWidth = font.widthOfTextAtSize(label, fontSize);
      const yPos = Math.max(6, Math.min(14, geometry.marginPt * 0.42 || 8));

      if (geometry.marginPt < 12) {
        page.drawRectangle({
          x: (geometry.pageWidthPt - textWidth) / 2 - 6,
          y: yPos - 2.5,
          width: textWidth + 12,
          height: fontSize + 5,
          color: darkBg ? rgb(0.08, 0.1, 0.14) : rgb(1, 1, 1),
          opacity: 0.82,
        });
      }

      page.drawText(label, {
        x: (geometry.pageWidthPt - textWidth) / 2,
        y: yPos,
        size: fontSize,
        font,
        color: footerColor,
      });
    }
  }

  const pdfBytes = await pdfDoc.save();
  return {
    pdfBytes,
    pageCount: items.length,
    fileSize: pdfBytes.byteLength,
  };
}
