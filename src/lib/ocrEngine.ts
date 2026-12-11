import { createWorker, OEM, type Worker } from 'tesseract.js';

export interface OcrLanguageOption {
  code: string;
  label: string;
}

export const OCR_LANGUAGES: OcrLanguageOption[] = [
  { code: 'eng', label: 'English (eng)' },
  { code: 'tam', label: 'Tamil (tam)' },
  { code: 'kan', label: 'Kannada (kan)' },
  { code: 'hin', label: 'Hindi (hin)' },
  { code: 'tel', label: 'Telugu (tel)' },
  { code: 'eng+tam', label: 'English + Tamil (eng+tam)' },
  { code: 'eng+kan', label: 'English + Kannada (eng+kan)' },
  { code: 'eng+hin', label: 'English + Hindi (eng+hin)' },
  { code: 'eng+tel', label: 'English + Telugu (eng+tel)' },
  { code: 'spa', label: 'Spanish (spa)' },
  { code: 'fra', label: 'French (fra)' },
  { code: 'deu', label: 'German (deu)' },
  { code: 'por', label: 'Portuguese (por)' },
  { code: 'ita', label: 'Italian (ita)' },
  { code: 'ara', label: 'Arabic (ara)' },
  { code: 'chi_sim', label: 'Chinese Simplified (chi_sim)' },
  { code: 'jpn', label: 'Japanese (jpn)' },
  { code: 'kor', label: 'Korean (kor)' },
  { code: 'rus', label: 'Russian (rus)' },
];

export interface OcrParagraphResult {
  text: string;
  avgLineHeight: number;
}

export interface OcrPageResult {
  text: string;
  confidence: number;
  paragraphs: OcrParagraphResult[];
}

export interface OcrWordBox {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export type OcrProgressHandler = (status: string, progress: number) => void;

export async function createOcrSession(
  lang: string,
  onProgress?: OcrProgressHandler
): Promise<Worker> {
  const worker = await createWorker(lang, OEM.LSTM_ONLY, {
    logger: (msg) => {
      if (onProgress && typeof msg.progress === 'number') {
        onProgress(msg.status || 'Processing OCR', msg.progress);
      }
    },
  });
  await worker.setParameters({
    user_defined_dpi: '300',
    preserve_interword_spaces: '1',
  });
  return worker;
}

/**
 * Enhances a canvas in-place with grayscale luminance + mild contrast stretching
 * so faint scans and thin serif glyphs ('r' vs 'v', 'd' vs 'a') stay crisp for OCR.
 */
export function preprocessCanvasForOcr(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  // Mild contrast stretch around mid-tone (keeps anti-aliased edges smooth for LSTM)
  const contrast = 1.25;
  const intercept = 128 * (1 - contrast);

  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let adjusted = lum * contrast + intercept;
    if (adjusted > 235) adjusted = 255;
    else if (adjusted < 20) adjusted = 0;
    else if (adjusted < 0) adjusted = 0;
    else if (adjusted > 255) adjusted = 255;

    data[i] = adjusted;
    data[i + 1] = adjusted;
    data[i + 2] = adjusted;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

export async function recognizeImageWithWorker(
  worker: Worker,
  image: HTMLCanvasElement | Blob | File | string
): Promise<OcrPageResult> {
  const result = await worker.recognize(image, {}, { text: true, blocks: true });
  const data = result.data;
  const paragraphs: OcrParagraphResult[] = [];

  if (data.blocks && data.blocks.length > 0) {
    for (const block of data.blocks) {
      for (const para of block.paragraphs) {
        const cleanText = para.text.replace(/\s+\n/g, '\n').trim();
        if (!cleanText) continue;

        const heights = para.lines
          .map((l) => l.bbox.y1 - l.bbox.y0)
          .filter((h) => h > 0);
        const avgLineHeight =
          heights.length > 0
            ? heights.reduce((sum, h) => sum + h, 0) / heights.length
            : 16;

        paragraphs.push({
          text: cleanText.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim(),
          avgLineHeight,
        });
      }
    }
  }

  // Fallback if blocks weren't populated
  if (paragraphs.length === 0 && data.text.trim()) {
    for (const chunk of data.text.split(/\n{2,}/)) {
      const cleaned = chunk.replace(/\n+/g, ' ').trim();
      if (cleaned) {
        paragraphs.push({ text: cleaned, avgLineHeight: 16 });
      }
    }
  }

  return {
    text: data.text.trim(),
    confidence: Math.round(data.confidence || 0),
    paragraphs,
  };
}

export async function recognizeWordsWithBBoxes(
  worker: Worker,
  image: HTMLCanvasElement | Blob | File | string
): Promise<{ text: string; words: OcrWordBox[] }> {
  const result = await worker.recognize(image, {}, { text: true, blocks: true });
  const words: OcrWordBox[] = [];

  if (result.data.blocks) {
    for (const block of result.data.blocks) {
      for (const para of block.paragraphs) {
        for (const line of para.lines) {
          for (const w of line.words) {
            const clean = w.text.trim();
            if (!clean) continue;
            words.push({
              text: clean,
              confidence: w.confidence,
              bbox: w.bbox,
            });
          }
        }
      }
    }
  }

  return {
    text: result.data.text.trim(),
    words,
  };
}
