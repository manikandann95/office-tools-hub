import { PDFDocument } from 'pdf-lib';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import {
  createOcrSession,
  preprocessCanvasForOcr,
  recognizeWordsWithBBoxes,
} from '../../lib/ocrEngine';
import {
  openPdfDocument,
  renderPdfPageSafe,
  triggerBlobDownload,
} from '../../lib/pdfWorker';
import { detectPiiMatches, type PiiCategory } from './piiDetector';

export type RedactionFillStyle = 'black' | 'slate' | 'pixelate';

export interface RedactionBox {
  id: string;
  pageNumber: number; // 1-based (1 for images)
  // Normalized 0..1 coordinates relative to page/image width & height
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  category: PiiCategory | 'manual';
  source: 'auto-pdf' | 'auto-ocr' | 'manual';
  enabled: boolean;
}

export interface RenderedVisualPage {
  pageNumber: number;
  previewUrl: string;
  widthPx: number;
  heightPx: number;
  hasSelectableText: boolean;
}

export interface LoadedVisualDocument {
  kind: 'pdf' | 'image';
  fileName: string;
  baseName: string;
  pageCount: number;
  pdfBytes?: Uint8Array;
  imageElement?: HTMLImageElement;
  pages: RenderedVisualPage[];
}

function makeBoxId(): string {
  return `box-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isTextItem(item: unknown): item is TextItem {
  return typeof item === 'object' && item !== null && 'str' in item && 'transform' in item;
}

export async function loadPdfForRedaction(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<LoadedVisualDocument> {
  const raw = new Uint8Array(await file.arrayBuffer());
  const kept = raw.slice();

  const pdfDoc = await openPdfDocument(raw);
  const pages: RenderedVisualPage[] = [];

  try {
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      onProgress?.(p, pdfDoc.numPages);
      const { canvas } = await renderPdfPageSafe(pdfDoc, p, {
        scale: 1.8,
        maxDimension: 2600,
      });

      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      const textCharCount = textContent.items
        .filter(isTextItem)
        .reduce((acc, it) => acc + it.str.trim().length, 0);
      page.cleanup();

      pages.push({
        pageNumber: p,
        previewUrl: canvas.toDataURL('image/png'),
        widthPx: canvas.width,
        heightPx: canvas.height,
        hasSelectableText: textCharCount > 15,
      });
    }
  } finally {
    await pdfDoc.destroy();
  }

  return {
    kind: 'pdf',
    fileName: file.name,
    baseName: file.name.replace(/\.pdf$/i, '') || 'document',
    pageCount: pages.length,
    pdfBytes: kept,
    pages,
  };
}

export async function loadImageForRedaction(file: File): Promise<LoadedVisualDocument> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  return {
    kind: 'image',
    fileName: file.name,
    baseName: file.name.replace(/\.[^.]+$/, '') || 'image',
    pageCount: 1,
    imageElement: img,
    pages: [
      {
        pageNumber: 1,
        previewUrl: dataUrl,
        widthPx: img.naturalWidth,
        heightPx: img.naturalHeight,
        hasSelectableText: false,
      },
    ],
  };
}

/**
 * Finds PII bounding boxes in a digital PDF page using pdfjs-dist text coordinates.
 */
export async function detectPiiInDigitalPdfPage(
  pdfBytes: Uint8Array,
  pageNumber: number,
  enabledCategories: Set<PiiCategory>,
  customTerms: string[]
): Promise<RedactionBox[]> {
  const pdfDoc = await openPdfDocument(pdfBytes.slice());
  const boxes: RedactionBox[] = [];

  try {
    const page = await pdfDoc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const pageWidth = viewport.width;
    const pageHeight = viewport.height;
    const textContent = await page.getTextContent();

    interface SpanToken {
      str: string;
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      centerY: number;
      height: number;
    }

    const tokens: SpanToken[] = [];
    for (const item of textContent.items) {
      if (!isTextItem(item) || !item.str.trim()) continue;
      const [vx, vy] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      const h = Math.max(8, Math.hypot(item.transform[0], item.transform[1]) || item.height || 11);
      const w = Math.max(4, item.width);
      // Viewport Y has top at 0, baseline at vy
      const topY = vy - h * 0.88;
      tokens.push({
        str: item.str,
        x0: vx,
        y0: topY,
        x1: vx + w,
        y1: vy + h * 0.22,
        centerY: topY + h * 0.5,
        height: h,
      });
    }

    // Group tokens into visual lines
    const lines: SpanToken[][] = [];
    const sorted = [...tokens].sort((a, b) => a.centerY - b.centerY || a.x0 - b.x0);
    for (const tok of sorted) {
      const line = lines.find(
        (l) => Math.abs(l[0].centerY - tok.centerY) <= Math.max(4, tok.height * 0.5)
      );
      if (line) line.push(tok);
      else lines.push([tok]);
    }

    for (const line of lines) {
      line.sort((a, b) => a.x0 - b.x0);
      let lineStr = '';
      const charOwners: SpanToken[] = [];

      for (const tok of line) {
        if (lineStr.length > 0 && !lineStr.endsWith(' ') && !tok.str.startsWith(' ')) {
          lineStr += ' ';
          charOwners.push(tok);
        }
        for (let c = 0; c < tok.str.length; c++) {
          lineStr += tok.str[c];
          charOwners.push(tok);
        }
      }

      const matches = detectPiiMatches(lineStr, enabledCategories, customTerms);
      for (const m of matches) {
        const involved = new Set<SpanToken>();
        for (let idx = m.start; idx < m.end; idx++) {
          if (charOwners[idx]) involved.add(charOwners[idx]);
        }
        if (involved.size === 0) continue;

        // If the match sits inside a single wider token, interpolate horizontal sub-bounds
        const list = Array.from(involved);
        let minX = Math.min(...list.map((t) => t.x0));
        let maxX = Math.max(...list.map((t) => t.x1));
        const minY = Math.min(...list.map((t) => t.y0));
        const maxY = Math.max(...list.map((t) => t.y1));

        if (list.length === 1) {
          const single = list[0];
          const tokenStartInLine = charOwners.indexOf(single);
          const tokenLen = Math.max(1, single.str.length);
          const relStart = Math.max(0, (m.start - tokenStartInLine) / tokenLen);
          const relEnd = Math.min(1, (m.end - tokenStartInLine) / tokenLen);
          const spanW = single.x1 - single.x0;
          minX = single.x0 + spanW * relStart;
          maxX = single.x0 + spanW * relEnd;
        }

        const padX = 2;
        const padY = 1.5;
        boxes.push({
          id: makeBoxId(),
          pageNumber,
          x: Math.max(0, (minX - padX) / pageWidth),
          y: Math.max(0, (minY - padY) / pageHeight),
          width: Math.min(1, (maxX - minX + padX * 2) / pageWidth),
          height: Math.min(1, (maxY - minY + padY * 2) / pageHeight),
          label: `${m.label}: ${m.value}`,
          category: m.category,
          source: 'auto-pdf',
          enabled: true,
        });
      }
    }

    page.cleanup();
  } finally {
    await pdfDoc.destroy();
  }

  return boxes;
}

/**
 * Runs Tesseract OCR on a scanned PDF page or image and returns bounding boxes for detected PII.
 */
export async function detectPiiWithOcrOnPage(
  doc: LoadedVisualDocument,
  pageNumber: number,
  enabledCategories: Set<PiiCategory>,
  customTerms: string[],
  lang = 'eng',
  onProgress?: (status: string, progress: number) => void
): Promise<RedactionBox[]> {
  let canvas: HTMLCanvasElement;

  if (doc.kind === 'pdf' && doc.pdfBytes) {
    const pdfDoc = await openPdfDocument(doc.pdfBytes.slice());
    try {
      const rendered = await renderPdfPageSafe(pdfDoc, pageNumber, {
        scale: 2.4,
        maxDimension: 3200,
      });
      canvas = rendered.canvas;
    } finally {
      await pdfDoc.destroy();
    }
  } else if (doc.kind === 'image' && doc.imageElement) {
    canvas = document.createElement('canvas');
    canvas.width = doc.imageElement.naturalWidth;
    canvas.height = doc.imageElement.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create OCR canvas.');
    ctx.drawImage(doc.imageElement, 0, 0);
  } else {
    return [];
  }

  preprocessCanvasForOcr(canvas);

  const worker = await createOcrSession(lang, onProgress);
  try {
    const { words } = await recognizeWordsWithBBoxes(worker, canvas);
    if (words.length === 0) return [];

    // Reconstruct joined text with per-character word mapping to catch multi-word PII (phones, cards)
    let fullText = '';
    const charWordMap: Array<(typeof words)[number]> = [];
    for (const w of words) {
      if (fullText.length > 0) {
        fullText += ' ';
        charWordMap.push(w);
      }
      for (let i = 0; i < w.text.length; i++) {
        fullText += w.text[i];
        charWordMap.push(w);
      }
    }

    const matches = detectPiiMatches(fullText, enabledCategories, customTerms);
    const boxes: RedactionBox[] = [];

    for (const m of matches) {
      const involved = new Set<(typeof words)[number]>();
      for (let i = m.start; i < m.end; i++) {
        if (charWordMap[i]) involved.add(charWordMap[i]);
      }
      if (involved.size === 0) continue;

      const list = Array.from(involved);
      const x0 = Math.min(...list.map((w) => w.bbox.x0));
      const y0 = Math.min(...list.map((w) => w.bbox.y0));
      const x1 = Math.max(...list.map((w) => w.bbox.x1));
      const y1 = Math.max(...list.map((w) => w.bbox.y1));

      const pad = 4;
      boxes.push({
        id: makeBoxId(),
        pageNumber,
        x: Math.max(0, (x0 - pad) / canvas.width),
        y: Math.max(0, (y0 - pad) / canvas.height),
        width: Math.min(1, (x1 - x0 + pad * 2) / canvas.width),
        height: Math.min(1, (y1 - y0 + pad * 2) / canvas.height),
        label: `${m.label}: ${m.value}`,
        category: m.category,
        source: 'auto-ocr',
        enabled: true,
      });
    }

    return boxes;
  } finally {
    await worker.terminate();
  }
}

/**
 * Permanently paints redaction boxes onto a 2D canvas context.
 */
function paintRedactionsOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  boxes: RedactionBox[],
  style: RedactionFillStyle
): void {
  for (const box of boxes) {
    if (!box.enabled) continue;
    const rx = Math.max(0, Math.floor(box.x * canvasWidth));
    const ry = Math.max(0, Math.floor(box.y * canvasHeight));
    const rw = Math.max(2, Math.ceil(box.width * canvasWidth));
    const rh = Math.max(2, Math.ceil(box.height * canvasHeight));

    if (style === 'pixelate') {
      const blockSize = Math.max(6, Math.round(Math.min(rw, rh) / 3));
      const imgData = ctx.getImageData(rx, ry, rw, rh);
      const d = imgData.data;

      for (let by = 0; by < rh; by += blockSize) {
        for (let bx = 0; bx < rw; bx += blockSize) {
          const sampleX = Math.min(rw - 1, bx + Math.floor(blockSize / 2));
          const sampleY = Math.min(rh - 1, by + Math.floor(blockSize / 2));
          const sIdx = (sampleY * rw + sampleX) * 4;
          const r = d[sIdx];
          const g = d[sIdx + 1];
          const b = d[sIdx + 2];

          for (let y = by; y < Math.min(rh, by + blockSize); y++) {
            for (let x = bx; x < Math.min(rw, bx + blockSize); x++) {
              const idx = (y * rw + x) * 4;
              d[idx] = r;
              d[idx + 1] = g;
              d[idx + 2] = b;
              d[idx + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(imgData, rx, ry);
    } else {
      ctx.fillStyle = style === 'black' ? '#000000' : '#0f172a';
      ctx.fillRect(rx, ry, rw, rh);
    }
  }
}

/**
 * Generates a redacted preview data URL for a specific page so the user can visually confirm before export.
 */
export async function renderRedactedPreviewDataUrl(
  page: RenderedVisualPage,
  boxes: RedactionBox[],
  style: RedactionFillStyle
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load preview image.'));
    el.src = page.previewUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create preview canvas.');

  ctx.drawImage(img, 0, 0);
  paintRedactionsOnCanvas(ctx, canvas.width, canvas.height, boxes, style);
  return canvas.toDataURL('image/png');
}

/**
 * Permanently exports a redacted Image (.png) or flattened secure PDF (.pdf).
 * PDFs are rasterized at 2.0x and flattened so zero underlying text remains recoverable.
 */
export async function exportRedactedDocument(
  doc: LoadedVisualDocument,
  allBoxes: RedactionBox[],
  style: RedactionFillStyle,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  if (doc.kind === 'image' && doc.imageElement) {
    onProgress?.(1, 1);
    const canvas = document.createElement('canvas');
    canvas.width = doc.imageElement.naturalWidth;
    canvas.height = doc.imageElement.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create export canvas.');

    ctx.drawImage(doc.imageElement, 0, 0);
    paintRedactionsOnCanvas(
      ctx,
      canvas.width,
      canvas.height,
      allBoxes.filter((b) => b.pageNumber === 1),
      style
    );

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PNG export failed.'))),
        'image/png'
      );
    });
    triggerBlobDownload(blob, `${doc.baseName}-redacted.png`);
    return;
  }

  if (doc.kind === 'pdf' && doc.pdfBytes) {
    const srcPdf = await openPdfDocument(doc.pdfBytes.slice());
    const outPdf = await PDFDocument.create();

    try {
      for (let p = 1; p <= srcPdf.numPages; p++) {
        onProgress?.(p, srcPdf.numPages);
        const { canvas, baseWidth, baseHeight } = await renderPdfPageSafe(srcPdf, p, {
          scale: 2.0,
          maxDimension: 3400,
        });
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Could not create PDF export canvas.');

        const pageBoxes = allBoxes.filter((b) => b.pageNumber === p);
        paintRedactionsOnCanvas(ctx, canvas.width, canvas.height, pageBoxes, style);

        const pngBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to encode redacted PDF page.'))),
            'image/png'
          );
        });
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const embedded = await outPdf.embedPng(pngBytes);

        const outPage = outPdf.addPage([baseWidth, baseHeight]);
        outPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: baseWidth,
          height: baseHeight,
        });
      }
    } finally {
      await srcPdf.destroy();
    }

    const finalBytes = await outPdf.save();
    const copy = new Uint8Array(finalBytes.byteLength);
    copy.set(finalBytes);
    triggerBlobDownload(
      new Blob([copy.buffer], { type: 'application/pdf' }),
      `${doc.baseName}-redacted.pdf`
    );
  }
}
