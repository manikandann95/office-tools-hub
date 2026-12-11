import JSZip from 'jszip';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  openPdfDocument,
  renderPdfPageSafe,
  triggerBlobDownload,
} from '../../lib/pdfWorker';

export type OutputImageFormat = 'png' | 'jpeg' | 'webp';

export interface PdfImagePageThumb {
  pageNumber: number; // 1-based
  thumbnailUrl: string;
  widthPt: number;
  heightPt: number;
}

export interface LoadedPdfForImages {
  fileName: string;
  baseName: string;
  pageCount: number;
  bytes: Uint8Array;
  pages: PdfImagePageThumb[];
}

export interface RenderImageOptions {
  format: OutputImageFormat;
  scale: number; // 1.0, 1.5, 2.0, 3.0
  quality: number; // 0.6 - 1.0 (for jpeg/webp)
  transparentBg: boolean; // only applicable for png/webp
}

const MIME_MAP: Record<OutputImageFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

const EXT_MAP: Record<OutputImageFormat, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

export async function loadPdfForImages(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<LoadedPdfForImages> {
  const buffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);
  const keptBytes = rawBytes.slice();

  const pdfDoc = await openPdfDocument(rawBytes);
  const pageCount = pdfDoc.numPages;
  const pages: PdfImagePageThumb[] = [];

  try {
    for (let i = 1; i <= pageCount; i++) {
      onProgress?.(i, pageCount);
      const page = await pdfDoc.getPage(i);
      const baseViewport = page.getViewport({ scale: 1 });
      page.cleanup();

      const scale = 240 / Math.max(1, baseViewport.width);
      const { canvas } = await renderPdfPageSafe(pdfDoc, i, {
        scale,
        maxDimension: 1200,
      });

      pages.push({
        pageNumber: i,
        thumbnailUrl: canvas.toDataURL('image/jpeg', 0.85),
        widthPt: Math.round(baseViewport.width),
        heightPt: Math.round(baseViewport.height),
      });
    }
  } finally {
    await pdfDoc.destroy();
  }

  return {
    fileName: file.name,
    baseName: file.name.replace(/\.pdf$/i, '') || 'page',
    pageCount,
    bytes: keptBytes,
    pages,
  };
}

async function renderPageToBlob(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  options: RenderImageOptions
): Promise<Blob> {
  const allowTransparent = options.transparentBg && options.format !== 'jpeg';
  const { canvas } = await renderPdfPageSafe(pdfDoc, pageNumber, {
    scale: options.scale,
    maxDimension: 4000,
    transparentBg: allowTransparent,
  });

  const mime = MIME_MAP[options.format];
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(`Failed to encode ${options.format}`))),
      mime,
      options.format === 'png' ? undefined : options.quality
    );
  });
}

function formatPageSuffix(pageNumber: number, totalPages: number): string {
  const digits = Math.max(2, String(totalPages).length);
  return String(pageNumber).padStart(digits, '0');
}

export async function downloadSinglePdfPageAsImage(
  loaded: LoadedPdfForImages,
  pageNumber: number,
  options: RenderImageOptions
): Promise<void> {
  const pdfDoc = await openPdfDocument(loaded.bytes.slice());
  try {
    const blob = await renderPageToBlob(pdfDoc, pageNumber, options);
    const ext = EXT_MAP[options.format];
    const suffix = formatPageSuffix(pageNumber, loaded.pageCount);
    triggerBlobDownload(blob, `${loaded.baseName}-page-${suffix}.${ext}`);
  } finally {
    await pdfDoc.destroy();
  }
}

export async function downloadSelectedPdfPagesAsZip(
  loaded: LoadedPdfForImages,
  pageNumbers: number[],
  options: RenderImageOptions,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const sortedPages = [...pageNumbers].sort((a, b) => a - b);
  if (sortedPages.length === 1) {
    onProgress?.(1, 1);
    await downloadSinglePdfPageAsImage(loaded, sortedPages[0], options);
    return;
  }

  const pdfDoc = await openPdfDocument(loaded.bytes.slice());
  const zip = new JSZip();
  const ext = EXT_MAP[options.format];

  try {
    for (let i = 0; i < sortedPages.length; i++) {
      const pageNum = sortedPages[i];
      onProgress?.(i + 1, sortedPages.length);
      const blob = await renderPageToBlob(pdfDoc, pageNum, options);
      const suffix = formatPageSuffix(pageNum, loaded.pageCount);
      zip.file(`${loaded.baseName}-page-${suffix}.${ext}`, blob);
    }
  } finally {
    await pdfDoc.destroy();
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `${loaded.baseName}-images-${ext}.zip`);
}
