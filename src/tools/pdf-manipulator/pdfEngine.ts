import { PDFDocument, degrees } from 'pdf-lib';
import {
  openPdfDocument,
  parsePageRangeInput,
  renderPdfPageSafe,
  triggerBlobDownload,
} from '../../lib/pdfWorker';

export { parsePageRangeInput };

export interface SourcePdfFile {
  id: string;
  name: string;
  bytes: Uint8Array;
  pageCount: number;
  color: string;
}

export interface PdfPageItem {
  uid: string;
  sourceFileId: string;
  sourceFileName: string;
  sourceColor: string;
  sourcePageIndex: number; // 0-based index inside sourceFile
  rotation: number; // 0, 90, 180, 270 added by user
  thumbnailUrl: string;
  width: number;
  height: number;
}

const FILE_COLORS = [
  'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
  'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  'bg-amber-500/20 text-amber-300 border-amber-500/40',
  'bg-rose-500/20 text-rose-300 border-rose-500/40',
  'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
  'bg-violet-500/20 text-violet-300 border-violet-500/40',
];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Loads a PDF File, renders page thumbnails via pdfjs-dist, and returns
 * both the source file record and its individual page items.
 */
export async function loadPdfFile(
  file: File,
  colorIndex: number,
  onProgress?: (current: number, total: number) => void
): Promise<{ source: SourcePdfFile; pages: PdfPageItem[] }> {
  const buffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);
  // Keep an untouched copy for pdf-lib because pdfjs transfers/detaches its own buffer.
  const pdfLibBytes = rawBytes.slice();
  const pdfJsBytes = rawBytes.slice();

  const pdfDoc = await openPdfDocument(pdfJsBytes);
  const pageCount = pdfDoc.numPages;

  const sourceId = makeId('src');
  const color = FILE_COLORS[colorIndex % FILE_COLORS.length];
  const pages: PdfPageItem[] = [];

  for (let i = 1; i <= pageCount; i++) {
    onProgress?.(i, pageCount);
    const page = await pdfDoc.getPage(i);
    const baseViewport = page.getViewport({ scale: 1 });
    page.cleanup();

    const targetWidth = 260;
    const scale = targetWidth / Math.max(1, baseViewport.width);
    const { canvas } = await renderPdfPageSafe(pdfDoc, i, {
      scale,
      maxDimension: 1200,
    });

    const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.85);

    pages.push({
      uid: makeId('page'),
      sourceFileId: sourceId,
      sourceFileName: file.name,
      sourceColor: color,
      sourcePageIndex: i - 1,
      rotation: 0,
      thumbnailUrl,
      width: Math.round(baseViewport.width),
      height: Math.round(baseViewport.height),
    });
  }

  await pdfDoc.destroy();

  return {
    source: {
      id: sourceId,
      name: file.name,
      bytes: pdfLibBytes,
      pageCount,
      color,
    },
    pages,
  };
}

/**
 * Renders a single page at high resolution for the preview modal.
 */
export async function renderHighResPage(
  sourceBytes: Uint8Array,
  pageIndex: number,
  extraRotation: number
): Promise<string> {
  const pdfDoc = await openPdfDocument(sourceBytes.slice());
  const page = await pdfDoc.getPage(pageIndex + 1);
  const naturalRotate = page.rotate || 0;
  page.cleanup();

  const { canvas } = await renderPdfPageSafe(pdfDoc, pageIndex + 1, {
    scale: 1.8,
    maxDimension: 2600,
    rotation: (naturalRotate + extraRotation) % 360,
  });

  const dataUrl = canvas.toDataURL('image/png');
  await pdfDoc.destroy();
  return dataUrl;
}

/**
 * Builds a single merged/edited PDF from the provided ordered page list.
 */
export async function buildPdfFromPages(
  pages: PdfPageItem[],
  sources: Map<string, SourcePdfFile>
): Promise<Uint8Array> {
  const outputDoc = await PDFDocument.create();
  const loadedDocs = new Map<string, PDFDocument>();

  for (const item of pages) {
    let srcDoc = loadedDocs.get(item.sourceFileId);
    if (!srcDoc) {
      const source = sources.get(item.sourceFileId);
      if (!source) {
        throw new Error(`Missing source PDF for page ${item.sourcePageIndex + 1}`);
      }
      srcDoc = await PDFDocument.load(source.bytes);
      loadedDocs.set(item.sourceFileId, srcDoc);
    }

    const [copiedPage] = await outputDoc.copyPages(srcDoc, [item.sourcePageIndex]);
    if (item.rotation !== 0) {
      const currentAngle = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((currentAngle + item.rotation) % 360));
    }
    outputDoc.addPage(copiedPage);
  }

  return await outputDoc.save();
}

export function triggerPdfDownload(bytes: Uint8Array, filename: string): void {
  const normalized = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  triggerBlobDownload(blob, normalized);
}
