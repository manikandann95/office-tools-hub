import {
  BlendMode,
  degrees,
  LineCapStyle,
  PDFDocument,
  PDFFont,
  PDFImage,
  rgb,
  StandardFonts,
} from 'pdf-lib';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { openPdfDocument, renderPdfPageSafe } from '../../lib/pdfWorker';
import {
  FontFamilyOption,
  LoadedEditorDocument,
  PdfAnnotation,
  RenderedEditorPage,
  TextAnnotation,
} from './pdfEditorTypes';

function isTextItem(item: unknown): item is TextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    'transform' in item
  );
}

export async function loadPdfBytesForEditor(
  rawBytes: Uint8Array,
  fileName: string,
  projectId: string,
  onProgress?: (current: number, total: number) => void
): Promise<LoadedEditorDocument> {
  const kept = rawBytes.slice();
  const pdfDoc = await openPdfDocument(rawBytes.slice());
  const pages: RenderedEditorPage[] = [];

  try {
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      onProgress?.(p, pdfDoc.numPages);
      const { canvas } = await renderPdfPageSafe(pdfDoc, p, {
        scale: 1.8,
        maxDimension: 2600,
      });

      const page = await pdfDoc.getPage(p);
      const baseViewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const textChars = textContent.items
        .filter(isTextItem)
        .reduce((acc, it) => acc + it.str.trim().length, 0);
      page.cleanup();

      pages.push({
        pageNumber: p,
        previewUrl: canvas.toDataURL('image/png'),
        widthPx: canvas.width,
        heightPx: canvas.height,
        visualWidthPt: Math.max(1, baseViewport.width),
        visualHeightPt: Math.max(1, baseViewport.height),
        hasSelectableText: textChars > 15,
      });
    }
  } finally {
    await pdfDoc.destroy();
  }

  return {
    projectId,
    fileName,
    baseName: fileName.replace(/\.pdf$/i, '') || 'document',
    pageCount: pages.length,
    pdfBytes: kept,
    pages,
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
  return rgb(
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0
  );
}

interface BoxDims {
  x: number;
  y: number;
  width: number;
  height: number;
}

function mapVisualPointToRawPdf(
  u: number,
  v: number,
  box: BoxDims,
  rotAngle: number
): { x: number; y: number } {
  const rot = ((rotAngle % 360) + 360) % 360;
  if (rot === 90) {
    return {
      x: box.x + v * box.width,
      y: box.y + u * box.height,
    };
  }
  if (rot === 180) {
    return {
      x: box.x + (1 - u) * box.width,
      y: box.y + v * box.height,
    };
  }
  if (rot === 270) {
    return {
      x: box.x + (1 - v) * box.width,
      y: box.y + (1 - u) * box.height,
    };
  }
  return {
    x: box.x + u * box.width,
    y: box.y + (1 - v) * box.height,
  };
}

function getFontKey(
  family: FontFamilyOption,
  bold: boolean,
  italic: boolean
): StandardFonts {
  if (family === 'serif') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (family === 'mono') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

async function dataUrlToPngOrJpgBytes(
  dataUrl: string
): Promise<{ kind: 'png' | 'jpg'; bytes: Uint8Array }> {
  const isJpg = /^data:image\/jpe?g/i.test(dataUrl);
  const isPng = /^data:image\/png/i.test(dataUrl);

  if (isJpg || isPng) {
    const res = await fetch(dataUrl);
    const buf = await res.arrayBuffer();
    return { kind: isJpg ? 'jpg' : 'png', bytes: new Uint8Array(buf) };
  }

  // Convert SVG / WebP / other image data URLs to crisp PNG via offscreen canvas
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode inserted image.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, img.naturalWidth || 400);
  canvas.height = Math.max(1, img.naturalHeight || 200);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode image as PNG.'))),
      'image/png'
    );
  });
  return { kind: 'png', bytes: new Uint8Array(await blob.arrayBuffer()) };
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidthPt: number
): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidthPt || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function exportEditedPdf(
  pdfBytes: Uint8Array,
  annotations: PdfAnnotation[]
): Promise<{ pdfBytes: Uint8Array; fileSize: number }> {
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  pdfDoc.setProducer('OfficeTools Hub · PDF Editor (Browser-Only)');

  const pages = pdfDoc.getPages();
  const fontCache = new Map<StandardFonts, PDFFont>();
  const imageCache = new Map<string, PDFImage>();

  const getOrEmbedFont = async (ann: TextAnnotation): Promise<PDFFont> => {
    const key = getFontKey(ann.fontFamily, ann.bold, ann.italic);
    const cached = fontCache.get(key);
    if (cached) return cached;
    const embedded = await pdfDoc.embedFont(key);
    fontCache.set(key, embedded);
    return embedded;
  };

  const getOrEmbedImage = async (dataUrl: string): Promise<PDFImage> => {
    const cached = imageCache.get(dataUrl);
    if (cached) return cached;
    const decoded = await dataUrlToPngOrJpgBytes(dataUrl);
    const embedded =
      decoded.kind === 'jpg'
        ? await pdfDoc.embedJpg(decoded.bytes)
        : await pdfDoc.embedPng(decoded.bytes);
    imageCache.set(dataUrl, embedded);
    return embedded;
  };

  for (const ann of annotations) {
    const page = pages[ann.pageNumber - 1];
    if (!page) continue;

    const crop = page.getCropBox();
    const rotAngle = ((page.getRotation().angle % 360) + 360) % 360;
    const swapped = rotAngle === 90 || rotAngle === 270;
    const visW = swapped ? crop.height : crop.width;
    const visH = swapped ? crop.width : crop.height;

    if (ann.kind === 'highlight') {
      const origin = mapVisualPointToRawPdf(
        ann.x,
        ann.y + ann.height,
        crop,
        rotAngle
      );
      page.drawRectangle({
        x: origin.x,
        y: origin.y,
        width: ann.width * visW,
        height: ann.height * visH,
        color: hexToPdfRgb(ann.color),
        opacity: ann.opacity,
        blendMode: BlendMode.Multiply,
        rotate: degrees(rotAngle),
      });
      continue;
    }

    if (ann.kind === 'rect' || ann.kind === 'whiteout') {
      const origin = mapVisualPointToRawPdf(
        ann.x,
        ann.y + ann.height,
        crop,
        rotAngle
      );
      page.drawRectangle({
        x: origin.x,
        y: origin.y,
        width: ann.width * visW,
        height: ann.height * visH,
        color: ann.fillColor ? hexToPdfRgb(ann.fillColor) : undefined,
        borderColor:
          ann.strokeWidth > 0 ? hexToPdfRgb(ann.strokeColor) : undefined,
        borderWidth: ann.strokeWidth > 0 ? ann.strokeWidth : undefined,
        rotate: degrees(rotAngle),
      });
      continue;
    }

    if (ann.kind === 'ink') {
      if (ann.points.length < 2) continue;
      const strokeColor = hexToPdfRgb(ann.color);
      for (let i = 1; i < ann.points.length; i++) {
        const p1 = mapVisualPointToRawPdf(
          ann.points[i - 1].x,
          ann.points[i - 1].y,
          crop,
          rotAngle
        );
        const p2 = mapVisualPointToRawPdf(
          ann.points[i].x,
          ann.points[i].y,
          crop,
          rotAngle
        );
        page.drawLine({
          start: p1,
          end: p2,
          thickness: ann.strokeWidth,
          color: strokeColor,
          lineCap: LineCapStyle.Round,
        });
      }
      continue;
    }

    if (ann.kind === 'image') {
      const embedded = await getOrEmbedImage(ann.dataUrl);
      const origin = mapVisualPointToRawPdf(
        ann.x,
        ann.y + ann.height,
        crop,
        rotAngle
      );
      page.drawImage(embedded, {
        x: origin.x,
        y: origin.y,
        width: ann.width * visW,
        height: ann.height * visH,
        rotate: degrees(rotAngle),
      });
      continue;
    }

    if (ann.kind === 'text') {
      const trimmed = ann.text;
      if (!trimmed.trim()) continue;
      const font = await getOrEmbedFont(ann);
      const boxW = Math.max(24, ann.width * visW);
      const lineHeight = ann.fontSizePt * 1.25;
      const lines = wrapTextLines(trimmed, font, ann.fontSizePt, Math.max(12, boxW - 6));
      const computedHeightPt = Math.max(
        ann.height * visH,
        lines.length * lineHeight + 6
      );

      if (ann.fillBackground) {
        const bgOrigin = mapVisualPointToRawPdf(
          ann.x,
          ann.y + computedHeightPt / visH,
          crop,
          rotAngle
        );
        page.drawRectangle({
          x: bgOrigin.x,
          y: bgOrigin.y,
          width: boxW,
          height: computedHeightPt,
          color: rgb(1, 1, 1),
          rotate: degrees(rotAngle),
        });
      }

      const textColor = hexToPdfRgb(ann.color);
      lines.forEach((line, idx) => {
        if (!line) return;
        const baselineVisY =
          ann.y + (3 + ann.fontSizePt * 0.9 + idx * lineHeight) / visH;
        const origin = mapVisualPointToRawPdf(
          ann.x + 3 / visW,
          baselineVisY,
          crop,
          rotAngle
        );
        page.drawText(line, {
          x: origin.x,
          y: origin.y,
          size: ann.fontSizePt,
          font,
          color: textColor,
          rotate: degrees(rotAngle),
        });
      });
    }
  }

  const outBytes = await pdfDoc.save();
  return {
    pdfBytes: outBytes,
    fileSize: outBytes.byteLength,
  };
}
