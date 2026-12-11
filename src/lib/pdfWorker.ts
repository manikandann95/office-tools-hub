import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';

let workerConfigured = false;

export function ensurePdfJsWorker(): typeof pdfjsLib {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
    workerConfigured = true;
  }
  return pdfjsLib;
}

function resolvePublicDirUrl(relativeSubpath: string): string {
  const baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
  const normalized = relativeSubpath.endsWith('/') ? relativeSubpath : `${relativeSubpath}/`;
  return new URL(normalized, baseHref).href;
}

/**
 * Opens a PDF document with local JBIG2/OpenJPEG/QCMS WASM decoders, CMaps,
 * ICC profiles, and standard fonts so scanned and legacy PDFs never render blank.
 */
export async function openPdfDocument(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const lib = ensurePdfJsWorker();
  const loadingTask = lib.getDocument({
    data: bytes,
    wasmUrl: resolvePublicDirUrl('./pdfjs/wasm/'),
    cMapUrl: resolvePublicDirUrl('./pdfjs/cmaps/'),
    cMapPacked: true,
    iccUrl: resolvePublicDirUrl('./pdfjs/iccs/'),
    standardFontDataUrl: resolvePublicDirUrl('./pdfjs/standard_fonts/'),
    useWorkerFetch: true,
    useSystemFonts: true,
  });
  return await loadingTask.promise;
}

/**
 * Safely computes a viewport scale so scanned PDFs with huge MediaBoxes
 * never exceed browser canvas memory limits (which causes blank white canvases).
 */
export function computeSafeScale(
  baseWidth: number,
  baseHeight: number,
  desiredScale: number,
  maxDimension = 3200
): number {
  const maxBaseSide = Math.max(1, baseWidth, baseHeight);
  if (maxBaseSide * desiredScale > maxDimension) {
    return maxDimension / maxBaseSide;
  }
  return desiredScale;
}

export interface SafeRenderOptions {
  scale: number;
  maxDimension?: number;
  rotation?: number;
  transparentBg?: boolean;
}

/**
 * Renders a PDF page cleanly onto an HTMLCanvasElement using pdfjs-dist v5's native canvas pipeline.
 */
export async function renderPdfPageSafe(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  options: SafeRenderOptions
): Promise<{ canvas: HTMLCanvasElement; baseWidth: number; baseHeight: number }> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({
    scale: 1,
    rotation: options.rotation,
  });
  const safeScale = computeSafeScale(
    baseViewport.width,
    baseViewport.height,
    options.scale,
    options.maxDimension ?? 3200
  );
  const viewport = page.getViewport({
    scale: safeScale,
    rotation: options.rotation,
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  await page.render({
    canvas,
    viewport,
    background: options.transparentBg ? 'rgba(0,0,0,0)' : '#ffffff',
  }).promise;

  page.cleanup();
  return {
    canvas,
    baseWidth: baseViewport.width,
    baseHeight: baseViewport.height,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Parses a human-friendly range string like "1-3, 5, 7-9" into 0-based page indices.
 */
export function parsePageRangeInput(input: string, maxPages: number): number[] {
  const indices = new Set<number>();
  const parts = input
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-').map((s) => s.trim());
      const start = Number.parseInt(startStr, 10);
      const end = Number.parseInt(endStr, 10);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const lo = Math.max(1, Math.min(start, end));
        const hi = Math.min(maxPages, Math.max(start, end));
        for (let p = lo; p <= hi; p++) {
          indices.add(p - 1);
        }
      }
    } else {
      const single = Number.parseInt(part, 10);
      if (Number.isFinite(single) && single >= 1 && single <= maxPages) {
        indices.add(single - 1);
      }
    }
  }

  return Array.from(indices).sort((a, b) => a - b);
}
