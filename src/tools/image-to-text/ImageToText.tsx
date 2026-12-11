import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Image as ImageIcon,
  Plus,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createOcrSession,
  OCR_LANGUAGES,
  preprocessCanvasForOcr,
  recognizeImageWithWorker,
} from '../../lib/ocrEngine';
import { autocorrectOcrText, type OcrCorrection } from '../../lib/ocrSpellCorrector';
import { triggerBlobDownload } from '../../lib/pdfWorker';
import { inspectImageFile, type InspectedImage } from '../image-converter/imageConverterEngine';

interface OcrImageItem {
  id: string;
  image: InspectedImage;
  extractedText: string | null;
  confidence: number | null;
  corrections: OcrCorrection[];
}

function renderImageToOcrCanvas(
  img: HTMLImageElement,
  enhanceContrast: boolean
): HTMLCanvasElement {
  // Upscale small screenshots (<1400px wide) up to 2x so Tesseract reads small UI fonts accurately
  const minTargetWidth = 1400;
  const scale =
    img.naturalWidth < minTargetWidth
      ? Math.min(2.2, minTargetWidth / Math.max(1, img.naturalWidth))
      : 1;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create canvas context for OCR.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  if (enhanceContrast) {
    preprocessCanvasForOcr(canvas);
  }
  return canvas;
}

export const ImageToText: React.FC = () => {
  const [items, setItems] = useState<OcrImageItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const [lang, setLang] = useState('eng');
  const [enhanceContrast, setEnhanceContrast] = useState(true);
  const [autoCorrect, setAutoCorrect] = useState(true);
  const [keepWordsInput, setKeepWordsInput] = useState('');

  const [isDragging, setIsDragging] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{
    current: number;
    total: number;
    status: string;
    progress: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeItem = useMemo(
    () => items.find((it) => it.id === activeId) ?? items[0] ?? null,
    [activeId, items]
  );

  const handleFiles = useCallback(async (files: FileList | File[]) => {
    const valid = Array.from(files).filter(
      (f) =>
        f.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|avif|bmp|gif|svg|heic|heif)$/i.test(f.name) ||
        f.type === ''
    );
    if (valid.length === 0) {
      setErrorMsg('Please drop or paste valid image files (PNG, JPG, WebP, HEIC, BMP, GIF).');
      return;
    }

    setErrorMsg(null);
    setLoadingMsg(`Loading ${valid.length} image(s)...`);
    try {
      const inspectedList = await Promise.all(valid.map((f) => inspectImageFile(f)));
      const newItems: OcrImageItem[] = inspectedList.map((img) => ({
        id: img.id,
        image: img,
        extractedText: null,
        confidence: null,
        corrections: [],
      }));
      setItems((prev) => [...prev, ...newItems]);
      setActiveId((prev) => prev ?? newItems[0]?.id ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load image.');
    } finally {
      setLoadingMsg(null);
    }
  }, []);

  // Support Ctrl+V pasting screenshots directly into the page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      const pastedImages: File[] = [];
      for (const item of Array.from(clipItems)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = item.type.split('/')[1] || 'png';
            pastedImages.push(
              new File([blob], `clipboard-${Date.now()}.${ext}`, { type: item.type })
            );
          }
        }
      }
      if (pastedImages.length > 0) {
        e.preventDefault();
        void handleFiles(pastedImages);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFiles]);

  const runOcrForItems = async (targetItems: OcrImageItem[]) => {
    if (targetItems.length === 0) return;
    setErrorMsg(null);
    let currentIdx = 0;

    setOcrProgress({
      current: 1,
      total: targetItems.length,
      status: 'Initializing OCR engine...',
      progress: 0,
    });

    const shouldCorrect = autoCorrect && lang.split('+').includes('eng');
    const ignoreList = keepWordsInput
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);

    const worker = await createOcrSession(lang, (status, progress) => {
      setOcrProgress({
        current: Math.max(1, currentIdx),
        total: targetItems.length,
        status,
        progress,
      });
    });

    try {
      const updates = new Map<
        string,
        { text: string; confidence: number; corrections: OcrCorrection[] }
      >();

      for (let i = 0; i < targetItems.length; i++) {
        currentIdx = i + 1;
        const item = targetItems[i];
        setOcrProgress({
          current: currentIdx,
          total: targetItems.length,
          status: `Scanning ${item.image.name}...`,
          progress: 0,
        });

        const canvas = renderImageToOcrCanvas(item.image.element, enhanceContrast);
        const result = await recognizeImageWithWorker(worker, canvas);

        let finalText =
          result.paragraphs.length > 0
            ? result.paragraphs.map((p) => p.text).join('\n\n')
            : result.text;
        let corrections: OcrCorrection[] = [];

        if (shouldCorrect && finalText.trim()) {
          const fixed = await autocorrectOcrText(finalText, i + 1, ignoreList);
          finalText = fixed.text;
          corrections = fixed.corrections;
        }

        updates.set(item.id, {
          text: finalText,
          confidence: result.confidence,
          corrections,
        });
      }

      setItems((prev) =>
        prev.map((it) => {
          const upd = updates.get(it.id);
          return upd
            ? {
                ...it,
                extractedText: upd.text,
                confidence: upd.confidence,
                corrections: upd.corrections,
              }
            : it;
        })
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OCR extraction failed.');
    } finally {
      await worker.terminate();
      setOcrProgress(null);
    }
  };

  const handleEditText = (id: string, val: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, extractedText: val } : it))
    );
  };

  const handleRevertCorrection = (item: OcrImageItem, corr: OcrCorrection) => {
    if (item.extractedText === null) return;
    const escaped = corr.corrected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const reverted = item.extractedText.replace(
      new RegExp(`\\b${escaped}\\b`, 'g'),
      corr.original
    );
    handleEditText(item.id, reverted);
  };

  const handleCopy = async () => {
    if (!activeItem?.extractedText) return;
    await navigator.clipboard.writeText(activeItem.extractedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadAllTxt = () => {
    const blocks = items
      .filter((it) => it.extractedText && it.extractedText.trim())
      .map((it) =>
        items.length > 1 ? `=== ${it.image.name} ===\n${it.extractedText}` : it.extractedText!
      );
    if (blocks.length === 0) return;
    const blob = new Blob([blocks.join('\n\n')], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(
      blob,
      items.length === 1 && activeItem
        ? `${activeItem.image.baseName}-ocr.txt`
        : 'ocr-extracted-text.txt'
    );
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      if (activeId === id) setActiveId(next[0]?.id ?? null);
      return next;
    });
  };

  const isBusy = Boolean(loadingMsg || ocrProgress);
  const completedCount = items.filter((it) => it.extractedText !== null).length;

  return (
    <div
      className="space-y-5"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setIsDragging(false);
          void handleFiles(e.dataTransfer.files);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.heic,.heif,.png,.jpg,.jpeg,.webp,.avif,.bmp,.gif,.svg"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleFiles(e.target.files);
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="rounded p-1">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition ${
            isDragging
              ? 'border-indigo-400 bg-indigo-500/10'
              : 'border-slate-700 bg-slate-900/50 hover:border-indigo-500/60 hover:bg-slate-900/80'
          }`}
        >
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
            <Upload className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold text-slate-100">
            Drop images, pick files, or press Ctrl+V to paste a screenshot
          </h2>
          <p className="mt-1.5 max-w-lg text-sm text-slate-400">
            Extracts selectable text offline via Tesseract WASM across English, Tamil, Kannada,
            Hindi, Telugu &amp; more. Supports PNG, JPG, WebP, and HEIC/HEIF.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
            >
              <ImageIcon className="h-4 w-4" />
              Choose Images
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-slate-300">
              <ClipboardPaste className="h-4 w-4 text-indigo-400" />
              Or press Ctrl+V anywhere
            </span>
          </div>
          {loadingMsg && <p className="mt-4 text-sm text-indigo-300">{loadingMsg}</p>}
        </div>
      ) : (
        <>
          {/* OCR Settings & Queue Bar */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                {items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setActiveId(it.id)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1 text-xs transition ${
                      activeItem?.id === it.id
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
                        : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="max-w-[150px] truncate">{it.image.name}</span>
                    {it.extractedText !== null && (
                      <span className="text-[10px] text-emerald-300">✓</span>
                    )}
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeItem(it.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                          removeItem(it.id);
                        }
                      }}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                    >
                      <X className="h-3 w-3" />
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Images
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setItems([]);
                    setActiveId(null);
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:text-rose-300"
                  title="Clear all"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-12 md:items-center">
              <div className="md:col-span-3">
                <select
                  value={lang}
                  disabled={isBusy}
                  onChange={(e) => setLang(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {OCR_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-4 md:col-span-5">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={enhanceContrast}
                    disabled={isBusy}
                    onChange={(e) => setEnhanceContrast(e.target.checked)}
                    className="h-4 w-4 accent-indigo-500"
                  />
                  <span>Enhance Contrast</span>
                </label>

                {lang.split('+').includes('eng') && (
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={autoCorrect}
                      disabled={isBusy}
                      onChange={(e) => setAutoCorrect(e.target.checked)}
                      className="h-4 w-4 accent-amber-400"
                    />
                    <span>Smart Autocorrect (EN)</span>
                  </label>
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-2 md:col-span-4">
                {activeItem && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void runOcrForItems([activeItem])}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40"
                  >
                    <ScanText className="h-3.5 w-3.5" />
                    Extract Current
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runOcrForItems(items)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-40"
                >
                  <ScanText className="h-3.5 w-3.5" />
                  {items.length > 1 ? `Extract All (${items.length})` : 'Extract Text'}
                </button>
              </div>
            </div>

            {autoCorrect && lang.split('+').includes('eng') && (
              <input
                type="text"
                value={keepWordsInput}
                disabled={isBusy}
                onChange={(e) => setKeepWordsInput(e.target.value)}
                placeholder="Protected words (never autocorrect, e.g. Fortinet, Manik, Acme)"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            )}
          </div>

          {ocrProgress && (
            <div className="space-y-1.5 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-indigo-200">
                <span>
                  Image {ocrProgress.current}/{ocrProgress.total} — {ocrProgress.status}
                </span>
                <span>{Math.round(ocrProgress.progress * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900">
                <div
                  className="h-full bg-indigo-500 transition-all duration-150"
                  style={{ width: `${Math.max(5, Math.round(ocrProgress.progress * 100))}%` }}
                />
              </div>
            </div>
          )}

          {/* Dual Pane: Image Preview + Extracted Text */}
          {activeItem && (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-5">
                <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                  <span className="font-semibold text-slate-300">{activeItem.image.name}</span>
                  <span>
                    {activeItem.image.width} × {activeItem.image.height} px
                  </span>
                </div>
                <div className="flex flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-2">
                  <img
                    src={activeItem.image.previewUrl}
                    alt={activeItem.image.name}
                    className="max-h-[460px] w-auto max-w-full rounded object-contain"
                  />
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  Tip: Press <strong>Ctrl+V</strong> anytime to paste another screenshot directly.
                </p>
              </div>

              <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-7">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Extracted Text
                    {activeItem.confidence !== null
                      ? ` · ${activeItem.confidence}% confidence`
                      : ''}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {completedCount > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadAllTxt}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
                      >
                        <Download className="h-3 w-3" />
                        {items.length > 1 ? 'Export All .txt' : '.txt'}
                      </button>
                    )}
                    {activeItem.extractedText && (
                      <button
                        type="button"
                        onClick={() => void handleCopy()}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25"
                      >
                        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  value={activeItem.extractedText ?? ''}
                  onChange={(e) => handleEditText(activeItem.id, e.target.value)}
                  rows={15}
                  placeholder='Click "Extract Text" above to scan text from this image...'
                  className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />

                {activeItem.corrections.length > 0 && (
                  <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3">
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        Smart Autocorrect fixed {activeItem.corrections.length} word(s) (click to
                        revert):
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeItem.corrections.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleRevertCorrection(activeItem, c)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-slate-900/80 px-2 py-0.5 text-[11px] text-slate-200 hover:border-amber-400/50"
                        >
                          <span className="text-rose-300 line-through">{c.original}</span>
                          <span className="text-slate-500">→</span>
                          <span className="font-medium text-emerald-300">{c.corrected}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
