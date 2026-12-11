import {
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  TextRun,
} from 'docx';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { openPdfDocument, renderPdfPageSafe } from '../../lib/pdfWorker';
import {
  createOcrSession,
  preprocessCanvasForOcr,
  recognizeImageWithWorker,
} from '../../lib/ocrEngine';
import { autocorrectOcrText, type OcrCorrection } from '../../lib/ocrSpellCorrector';

export type DocxConversionMode = 'editable-text' | 'ocr-text' | 'visual-pages';

export interface ExtractedSpan {
  text: string;
  bold: boolean;
  italic: boolean;
}

export interface ExtractedBlock {
  id: string;
  kind: 'heading1' | 'heading2' | 'heading3' | 'bullet' | 'paragraph';
  spans: ExtractedSpan[];
}

export interface ExtractedPdfPage {
  pageNumber: number; // 1-based
  blocks: ExtractedBlock[];
  plainText: string;
  wordCount: number;
  ocrBlocks?: ExtractedBlock[];
  ocrPlainText?: string;
  ocrWordCount?: number;
  ocrConfidence?: number;
  ocrCorrections?: OcrCorrection[];
}

export interface PdfInspectionResult {
  fileName: string;
  pageCount: number;
  bytes: Uint8Array;
  pages: ExtractedPdfPage[];
  totalWords: number;
  isLikelyScanned: boolean;
}

interface RawToken {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  bold: boolean;
  italic: boolean;
}

interface LineGroup {
  y: number;
  height: number;
  tokens: RawToken[];
}

function isTextItem(item: unknown): item is TextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    'transform' in item
  );
}

function detectFontStyle(
  fontName: string,
  fontFamily?: string
): { bold: boolean; italic: boolean } {
  const combined = `${fontName} ${fontFamily ?? ''}`.toLowerCase();
  const bold =
    combined.includes('bold') ||
    combined.includes('black') ||
    combined.includes('heavy') ||
    combined.includes('semibold') ||
    combined.includes('demi');
  const italic =
    combined.includes('italic') ||
    combined.includes('oblique') ||
    combined.includes('slant');
  return { bold, italic };
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 11;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function groupTokensIntoLines(tokens: RawToken[]): LineGroup[] {
  if (tokens.length === 0) return [];
  // PDF Y coordinates run bottom-up, so descending Y means top-to-bottom.
  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: LineGroup[] = [];

  for (const token of sorted) {
    const tol = Math.max(3, token.height * 0.45);
    const existing = lines.find((line) => Math.abs(line.y - token.y) <= tol);
    if (existing) {
      existing.tokens.push(token);
      existing.height = Math.max(existing.height, token.height);
    } else {
      lines.push({ y: token.y, height: token.height, tokens: [token] });
    }
  }

  for (const line of lines) {
    line.tokens.sort((a, b) => a.x - b.x);
  }
  lines.sort((a, b) => b.y - a.y);
  return lines;
}

function buildLineSpans(tokens: RawToken[]): ExtractedSpan[] {
  const spans: ExtractedSpan[] = [];
  let prevRight: number | null = null;

  for (const token of tokens) {
    const clean = token.str;
    if (!clean) continue;

    // Insert space if there's a horizontal gap between consecutive PDF text tokens
    let prefix = '';
    if (prevRight !== null) {
      const gap = token.x - prevRight;
      const spaceThreshold = Math.max(1.5, token.height * 0.18);
      if (gap > spaceThreshold && !clean.startsWith(' ')) {
        prefix = gap > token.height * 1.4 ? '  ' : ' ';
      }
    }

    const text = prefix + clean;
    const lastSpan = spans[spans.length - 1];
    if (
      lastSpan &&
      lastSpan.bold === token.bold &&
      lastSpan.italic === token.italic
    ) {
      lastSpan.text += text;
    } else {
      spans.push({ text, bold: token.bold, italic: token.italic });
    }

    prevRight = token.x + token.width;
  }

  return spans;
}

function stripLeadingBullet(spans: ExtractedSpan[]): {
  isBullet: boolean;
  spans: ExtractedSpan[];
} {
  if (spans.length === 0) return { isBullet: false, spans };
  const firstText = spans[0].text.trimStart();
  const bulletMatch = firstText.match(/^(?:[•●▪◦‣\-*]|\d{1,2}[.)])\s+(.*)$/);
  if (!bulletMatch) return { isBullet: false, spans };

  const updated = spans.map((s, idx) =>
    idx === 0 ? { ...s, text: bulletMatch[1] } : { ...s }
  );
  return { isBullet: true, spans: updated.filter((s) => s.text.length > 0) };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Inspects a PDF file and extracts structured text blocks (headings, bullets, paragraphs) per page.
 */
export async function inspectPdfForDocx(
  file: File,
  onProgress?: (page: number, total: number) => void
): Promise<PdfInspectionResult> {
  const buffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);
  const keptBytes = rawBytes.slice();

  const pdfDoc = await openPdfDocument(rawBytes);
  const pageCount = pdfDoc.numPages;

  const rawPageLines: Array<{ pageNumber: number; lines: LineGroup[] }> = [];
  const allFontHeights: number[] = [];

  for (let p = 1; p <= pageCount; p++) {
    onProgress?.(p, pageCount);
    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();
    const styles = textContent.styles ?? {};

    const tokens: RawToken[] = [];
    for (const item of textContent.items) {
      if (!isTextItem(item)) continue;
      if (!item.str || item.str.trim().length === 0) continue;

      const fontSize = Math.max(
        6,
        Math.hypot(item.transform[0], item.transform[1]) || item.height || 11
      );
      const styleInfo = styles[item.fontName];
      const { bold, italic } = detectFontStyle(item.fontName, styleInfo?.fontFamily);

      tokens.push({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width,
        height: fontSize,
        bold,
        italic,
      });
      allFontHeights.push(fontSize);
    }

    rawPageLines.push({
      pageNumber: p,
      lines: groupTokensIntoLines(tokens),
    });

    page.cleanup();
  }

  await pdfDoc.destroy();

  const medianBodySize = computeMedian(allFontHeights);
  const pages: ExtractedPdfPage[] = [];
  let totalWords = 0;

  for (const pageEntry of rawPageLines) {
    const blocks: ExtractedBlock[] = [];
    let currentParagraphSpans: ExtractedSpan[] | null = null;
    let prevLineY: number | null = null;
    let prevLineHeight = medianBodySize;

    const flushParagraph = () => {
      if (currentParagraphSpans && currentParagraphSpans.length > 0) {
        blocks.push({
          id: `p-${pageEntry.pageNumber}-${blocks.length}`,
          kind: 'paragraph',
          spans: currentParagraphSpans,
        });
      }
      currentParagraphSpans = null;
    };

    for (const line of pageEntry.lines) {
      const lineSpans = buildLineSpans(line.tokens);
      const lineText = lineSpans.map((s) => s.text).join('').trim();
      if (!lineText) continue;

      const ratio = line.height / medianBodySize;
      const isHeading1 = ratio >= 1.5 && lineText.length <= 120;
      const isHeading2 = !isHeading1 && ratio >= 1.25 && lineText.length <= 140;
      const isHeading3 = !isHeading1 && !isHeading2 && ratio >= 1.12 && lineText.length <= 100;

      if (isHeading1 || isHeading2 || isHeading3) {
        flushParagraph();
        blocks.push({
          id: `h-${pageEntry.pageNumber}-${blocks.length}`,
          kind: isHeading1 ? 'heading1' : isHeading2 ? 'heading2' : 'heading3',
          spans: lineSpans,
        });
        prevLineY = line.y;
        prevLineHeight = line.height;
        continue;
      }

      const bulletCheck = stripLeadingBullet(lineSpans);
      if (bulletCheck.isBullet) {
        flushParagraph();
        blocks.push({
          id: `b-${pageEntry.pageNumber}-${blocks.length}`,
          kind: 'bullet',
          spans: bulletCheck.spans,
        });
        prevLineY = line.y;
        prevLineHeight = line.height;
        continue;
      }

      const verticalGap = prevLineY !== null ? prevLineY - line.y : 0;
      const isParagraphBreak =
        prevLineY !== null && verticalGap > Math.max(prevLineHeight, line.height) * 1.48;

      if (isParagraphBreak) {
        flushParagraph();
      }

      if (!currentParagraphSpans) {
        currentParagraphSpans = [...lineSpans];
      } else {
        // Join wrapped line onto current paragraph with a space
        const last = currentParagraphSpans[currentParagraphSpans.length - 1];
        if (last && !last.text.endsWith(' ') && !last.text.endsWith('-')) {
          last.text += ' ';
        } else if (last && last.text.endsWith('-')) {
          last.text = last.text.slice(0, -1);
        }
        currentParagraphSpans.push(...lineSpans);
      }

      prevLineY = line.y;
      prevLineHeight = line.height;
    }

    flushParagraph();

    const plainText = blocks
      .map((b) => {
        const text = b.spans.map((s) => s.text).join('').trim();
        return b.kind === 'bullet' ? `• ${text}` : text;
      })
      .join('\n\n');

    const wordCount = countWords(plainText);
    totalWords += wordCount;

    pages.push({
      pageNumber: pageEntry.pageNumber,
      blocks,
      plainText,
      wordCount,
    });
  }

  return {
    fileName: file.name,
    pageCount,
    bytes: keptBytes,
    pages,
    totalWords,
    isLikelyScanned: pageCount > 0 && totalWords < pageCount * 8,
  };
}

export interface DocxBuildOptions {
  mode: DocxConversionMode;
  selectedPageNumbers: number[]; // 1-based page numbers
  preserveStyling: boolean;
  includePageBreaks: boolean;
  visualDpiScale: number; // e.g., 1.5 or 2.0
  editedTextsByPage?: Map<number, string>;
  onProgress?: (current: number, total: number) => void;
}

function buildTextRuns(spans: ExtractedSpan[], preserveStyling: boolean): TextRun[] {
  return spans.map(
    (s) =>
      new TextRun({
        text: s.text,
        bold: preserveStyling ? s.bold : false,
        italics: preserveStyling ? s.italic : false,
      })
  );
}

/**
 * Renders a single PDF page to an offscreen canvas with white background for OCR or PNG export.
 */
async function renderPdfPageToCanvas(
  pdfDoc: Awaited<ReturnType<typeof openPdfDocument>>,
  pageNum: number,
  scale: number
): Promise<HTMLCanvasElement> {
  const { canvas } = await renderPdfPageSafe(pdfDoc, pageNum, {
    scale,
    maxDimension: 3200,
  });
  return canvas;
}

/**
 * Runs client-side Tesseract OCR on selected PDF pages, applies image pre-processing
 * and optional English OCR autocorrect, and returns updated page objects.
 */
export async function runOcrOnPdfPages(
  inspection: PdfInspectionResult,
  pageNumbers: number[],
  lang: string,
  autoCorrect = true,
  customIgnoreWords: string[] = [],
  onProgress?: (info: { pageIndex: number; totalPages: number; status: string; progress: number }) => void
): Promise<ExtractedPdfPage[]> {
  const pdfDoc = await openPdfDocument(inspection.bytes.slice());
  let currentIdx = 0;

  const worker = await createOcrSession(lang, (status, progress) => {
    onProgress?.({
      pageIndex: currentIdx,
      totalPages: pageNumbers.length,
      status,
      progress,
    });
  });

  const ocrUpdates = new Map<
    number,
    {
      ocrBlocks: ExtractedBlock[];
      ocrPlainText: string;
      ocrWordCount: number;
      ocrConfidence: number;
      ocrCorrections: OcrCorrection[];
    }
  >();

  const shouldAutoCorrect = autoCorrect && lang.split('+').includes('eng');

  try {
    for (let i = 0; i < pageNumbers.length; i++) {
      currentIdx = i + 1;
      const pageNum = pageNumbers[i];
      onProgress?.({
        pageIndex: currentIdx,
        totalPages: pageNumbers.length,
        status: `Rendering & enhancing page ${pageNum}...`,
        progress: 0,
      });

      // 2.5x scale + contrast preprocessing for sharper small-font OCR accuracy
      const canvas = await renderPdfPageToCanvas(pdfDoc, pageNum, 2.5);
      preprocessCanvasForOcr(canvas);
      const ocr = await recognizeImageWithWorker(worker, canvas);

      if (shouldAutoCorrect) {
        onProgress?.({
          pageIndex: currentIdx,
          totalPages: pageNumbers.length,
          status: `Running smart OCR spell-correction on page ${pageNum}...`,
          progress: 0.96,
        });
      }

      const heights = ocr.paragraphs.map((p) => p.avgLineHeight);
      const medianHeight = computeMedian(heights);
      const blocks: ExtractedBlock[] = [];
      const pageCorrections: OcrCorrection[] = [];

      for (const para of ocr.paragraphs) {
        const rawTrimmed = para.text.trim();
        if (!rawTrimmed) continue;

        const bulletMatch = rawTrimmed.match(/^(?:[•●▪◦‣\-*]|\d{1,2}[.)])\s+(.*)$/);
        const contentText = bulletMatch ? bulletMatch[1] : rawTrimmed;
        let finalContent = contentText;

        if (shouldAutoCorrect) {
          const corrected = await autocorrectOcrText(contentText, pageNum, customIgnoreWords);
          finalContent = corrected.text;
          pageCorrections.push(...corrected.corrections);
        }

        if (bulletMatch) {
          blocks.push({
            id: `ocr-b-${pageNum}-${blocks.length}`,
            kind: 'bullet',
            spans: [{ text: finalContent, bold: false, italic: false }],
          });
          continue;
        }

        const ratio = para.avgLineHeight / medianHeight;
        let kind: ExtractedBlock['kind'] = 'paragraph';
        if (ratio >= 1.45 && finalContent.length <= 120) {
          kind = 'heading1';
        } else if (ratio >= 1.22 && finalContent.length <= 140) {
          kind = 'heading2';
        }

        blocks.push({
          id: `ocr-p-${pageNum}-${blocks.length}`,
          kind,
          spans: [{ text: finalContent, bold: false, italic: false }],
        });
      }

      let fallbackText = ocr.text;
      if (blocks.length === 0 && fallbackText && shouldAutoCorrect) {
        const corrected = await autocorrectOcrText(fallbackText, pageNum, customIgnoreWords);
        fallbackText = corrected.text;
        pageCorrections.push(...corrected.corrections);
      }

      const ocrPlainText =
        blocks.length > 0
          ? blocks
              .map((b) => {
                const text = b.spans.map((s) => s.text).join('').trim();
                return b.kind === 'bullet' ? `• ${text}` : text;
              })
              .join('\n\n')
          : fallbackText;

      ocrUpdates.set(pageNum, {
        ocrBlocks: blocks,
        ocrPlainText,
        ocrWordCount: countWords(ocrPlainText),
        ocrConfidence: ocr.confidence,
        ocrCorrections: pageCorrections,
      });
    }
  } finally {
    await worker.terminate();
    await pdfDoc.destroy();
  }

  return inspection.pages.map((p) => {
    const upd = ocrUpdates.get(p.pageNumber);
    return upd ? { ...p, ...upd } : p;
  });
}

/**
 * Builds the final .docx Blob either from structured/OCR/edited text or high-res rendered page images.
 */
export async function generateDocxFromPdf(
  inspection: PdfInspectionResult,
  options: DocxBuildOptions
): Promise<Blob> {
  const targetPages = options.selectedPageNumbers.filter(
    (n) => n >= 1 && n <= inspection.pageCount
  );

  if (options.mode === 'editable-text' || options.mode === 'ocr-text') {
    const children: Paragraph[] = [];
    const isOcr = options.mode === 'ocr-text';

    targetPages.forEach((pageNum, idx) => {
      options.onProgress?.(idx + 1, targetPages.length);
      const pageData = inspection.pages.find((p) => p.pageNumber === pageNum);
      if (!pageData) return;

      const sourceBlocks = isOcr ? (pageData.ocrBlocks ?? []) : pageData.blocks;
      const sourcePlainText = isOcr ? (pageData.ocrPlainText ?? '') : pageData.plainText;
      const editedText = options.editedTextsByPage?.get(pageNum);

      // If user edited the preview text manually for this page, build clean paragraphs from their edits
      if (editedText !== undefined && editedText !== sourcePlainText) {
        const rawParas = editedText.split(/\n{2,}/);
        for (const raw of rawParas) {
          const trimmed = raw.trim();
          if (!trimmed) continue;
          if (trimmed.startsWith('• ')) {
            children.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 100 },
                children: [new TextRun({ text: trimmed.slice(2) })],
              })
            );
          } else {
            children.push(
              new Paragraph({
                spacing: { after: 140 },
                children: [new TextRun({ text: trimmed.replace(/\n/g, ' ') })],
              })
            );
          }
        }
      } else {
        for (const block of sourceBlocks) {
          if (block.kind === 'heading1' && options.preserveStyling) {
            children.push(
              new Paragraph({
                heading: HeadingLevel.HEADING_1,
                spacing: { before: 200, after: 120 },
                children: buildTextRuns(block.spans, false),
              })
            );
          } else if (block.kind === 'heading2' && options.preserveStyling) {
            children.push(
              new Paragraph({
                heading: HeadingLevel.HEADING_2,
                spacing: { before: 160, after: 100 },
                children: buildTextRuns(block.spans, false),
              })
            );
          } else if (block.kind === 'heading3' && options.preserveStyling) {
            children.push(
              new Paragraph({
                heading: HeadingLevel.HEADING_3,
                spacing: { before: 120, after: 80 },
                children: buildTextRuns(block.spans, false),
              })
            );
          } else if (block.kind === 'bullet') {
            children.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 90 },
                children: buildTextRuns(block.spans, options.preserveStyling),
              })
            );
          } else {
            children.push(
              new Paragraph({
                spacing: { after: 140 },
                children: buildTextRuns(block.spans, options.preserveStyling),
              })
            );
          }
        }
      }

      if (options.includePageBreaks && idx < targetPages.length - 1) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
    });

    if (children.length === 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: '(No selectable text found on the selected pages.)' })],
        })
      );
    }

    const doc = new Document({
      sections: [
        {
          properties: {},
          children,
        },
      ],
    });

    return await Packer.toBlob(doc);
  }

  // Mode 2: Exact Visual Pages (render each PDF page as crisp PNG inside DOCX)
  const pdfDoc = await openPdfDocument(inspection.bytes.slice());
  const children: Paragraph[] = [];

  try {
    for (let idx = 0; idx < targetPages.length; idx++) {
      const pageNum = targetPages[idx];
      options.onProgress?.(idx + 1, targetPages.length);

      const canvas = await renderPdfPageToCanvas(pdfDoc, pageNum, options.visualDpiScale);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error('Canvas export failed'))),
          'image/png'
        );
      });
      const pngBytes = new Uint8Array(await blob.arrayBuffer());

      // Fit cleanly within Word page width (~6.5 inches = 624px at 96dpi)
      const maxDocxWidthPx = 620;
      const aspect = canvas.height / canvas.width;
      const targetWidth = Math.min(maxDocxWidthPx, Math.round(canvas.width));
      const targetHeight = Math.round(targetWidth * aspect);

      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              type: 'png',
              data: pngBytes,
              transformation: {
                width: targetWidth,
                height: targetHeight,
              },
            }),
          ],
        })
      );

      if (idx < targetPages.length - 1) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
    }
  } finally {
    await pdfDoc.destroy();
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720,
              right: 720,
              bottom: 720,
              left: 720,
            },
          },
        },
        children,
      },
    ],
  });

  return await Packer.toBlob(doc);
}
