import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowDownAZ,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileArchive,
  FileCheck2,
  FilePlus2,
  GripVertical,
  Grid2x2,
  Image as ImageIcon,
  Loader2,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  openPdfDocument,
  renderPdfPageSafe,
  triggerBlobDownload,
} from '../../lib/pdfWorker';
import { formatBytes } from '../image-converter/imageConverterEngine';
import {
  buildPdfFromImages,
  BuiltPdfResult,
  computePdfPageGeometry,
  extractAndLoadImageInputs,
  ImageToPdfOptions,
  PdfFitMode,
  PdfImageItem,
  PdfMarginPreset,
  PdfOrientationMode,
  PdfPageSizePreset,
  PdfQualityPreset,
  RotationDegrees,
} from './imageToPdfEngine';

const ACCEPTED_INPUT =
  '.png,.jpg,.jpeg,.webp,.avif,.bmp,.ico,.heic,.heif,.zip,image/png,image/jpeg,image/webp,image/avif,image/bmp,image/x-icon,image/heic,image/heif,application/zip';

const BG_PRESETS = [
  { label: 'Pure White', color: '#ffffff' },
  { label: 'Soft Cream', color: '#fefce8' },
  { label: 'Light Slate', color: '#f1f5f9' },
  { label: 'Pitch Black', color: '#0f172a' },
];

export function ImageToPdf() {
  const [items, setItems] = useState<PdfImageItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [dragOverZone, setDragOverZone] = useState(false);
  const [dragItemIndex, setDragItemIndex] = useState<number | null>(null);

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [zipNotes, setZipNotes] = useState<string[]>([]);

  const [options, setOptions] = useState<ImageToPdfOptions>({
    pageSize: 'a4',
    orientation: 'auto',
    marginPreset: 'standard',
    fitMode: 'contain',
    backgroundColor: '#ffffff',
    qualityPreset: 'high',
    showPageNumbers: false,
    pdfTitle: '',
  });

  const [previewTab, setPreviewTab] = useState<'sheet' | 'pdf'>('sheet');
  const [sheetLayout, setSheetLayout] = useState<'single' | 'grid'>('single');

  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [buildProgress, setBuildProgress] = useState<string | null>(null);
  const [builtPdf, setBuiltPdf] = useState<BuiltPdfResult | null>(null);
  const [isPdfStale, setIsPdfStale] = useState(false);
  const [renderedPdfThumbUrls, setRenderedPdfThumbUrls] = useState<string[]>([]);
  const [isRenderingPdfPreview, setIsRenderingPdfPreview] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const clampedIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));
  const activeItem = items[clampedIndex] ?? null;

  const totalInputBytes = useMemo(
    () => items.reduce((sum, item) => sum + item.originalSize, 0),
    [items]
  );

  // Mark compiled PDF stale whenever items or options change
  useEffect(() => {
    if (builtPdf) {
      setIsPdfStale(true);
    }
  }, [items, options]);

  const markStale = () => {
    if (builtPdf) setIsPdfStale(true);
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    if (!fileList || fileList.length === 0) return;
    setIsLoadingFiles(true);
    setLoadingMessage('Reading files locally in your browser...');
    setErrors([]);

    try {
      const result = await extractAndLoadImageInputs(fileList, (msg) =>
        setLoadingMessage(msg)
      );
      if (result.items.length > 0) {
        setItems((prev) => {
          const next = [...prev, ...result.items];
          if (prev.length === 0) setSelectedIndex(0);
          return next;
        });
        markStale();
      }
      if (result.errors.length > 0) {
        setErrors(result.errors);
      }
      if (result.zipNotes.length > 0) {
        setZipNotes(result.zipNotes);
      }
    } finally {
      setIsLoadingFiles(false);
      setLoadingMessage(null);
    }
  };

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return copy;
    });
    setSelectedIndex(to);
  };

  const rotateItem = (index: number) => {
    setItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? { ...item, rotation: ((item.rotation + 90) % 360) as RotationDegrees }
          : item
      )
    );
  };

  const removeItem = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
    if (clampedIndex >= index && clampedIndex > 0) {
      setSelectedIndex(clampedIndex - 1);
    }
  };

  const sortAlphabetically = () => {
    setItems((prev) =>
      [...prev].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      )
    );
    setSelectedIndex(0);
  };

  const reverseOrder = () => {
    setItems((prev) => [...prev].reverse());
    setSelectedIndex(0);
  };

  const clearAll = () => {
    setItems([]);
    setSelectedIndex(0);
    setErrors([]);
    setZipNotes([]);
    setBuiltPdf(null);
    setIsPdfStale(false);
    setRenderedPdfThumbUrls([]);
    setPreviewTab('sheet');
  };

  const compilePdf = async (): Promise<BuiltPdfResult | null> => {
    if (items.length === 0) return null;
    setIsBuildingPdf(true);
    setBuildProgress('Preparing pages...');
    setErrors([]);
    try {
      const result = await buildPdfFromImages(items, options, (cur, total, name) => {
        setBuildProgress(`Embedding page ${cur} of ${total} (${name})...`);
      });
      setBuiltPdf(result);
      setIsPdfStale(false);
      return result;
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'PDF generation failed.']);
      return null;
    } finally {
      setIsBuildingPdf(false);
      setBuildProgress(null);
    }
  };

  // Render real PDF output pages via pdfjs-dist when switching to "Verified PDF Output" preview
  const renderCompiledPdfPages = async (pdfResult: BuiltPdfResult) => {
    setIsRenderingPdfPreview(true);
    try {
      const pdfDoc = await openPdfDocument(pdfResult.pdfBytes.slice());
      const urls: string[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        const { canvas } = await renderPdfPageSafe(pdfDoc, p, {
          scale: 1.5,
          maxDimension: 1600,
        });
        urls.push(canvas.toDataURL('image/png'));
      }
      await pdfDoc.destroy();
      setRenderedPdfThumbUrls(urls);
    } catch (err) {
      setErrors([
        `PDF compiled (${formatBytes(pdfResult.fileSize)}), but preview renderer hit an error: ${
          err instanceof Error ? err.message : 'Unknown error'
        }`,
      ]);
    } finally {
      setIsRenderingPdfPreview(false);
    }
  };

  const handleGenerateAndPreviewPdf = async () => {
    const result = await compilePdf();
    if (!result) return;
    setPreviewTab('pdf');
    await renderCompiledPdfPages(result);
  };

  const handleDownloadPdf = async () => {
    const result = !builtPdf || isPdfStale ? await compilePdf() : builtPdf;
    if (!result) return;

    const cleanTitle = options.pdfTitle
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const defaultBase =
      items.length === 1 ? items[0].baseName : 'images-bundle';
    const filename = `${cleanTitle || defaultBase}.pdf`;

    const blob = new Blob([result.pdfBytes.buffer as ArrayBuffer], {
      type: 'application/pdf',
    });
    triggerBlobDownload(blob, filename);
  };

  const renderSheetPagePreview = (
    item: PdfImageItem,
    pageIndex: number,
    totalCount: number,
    maxBoxPx: number
  ) => {
    const geom = computePdfPageGeometry(
      item.width,
      item.height,
      item.rotation,
      options
    );
    const scale = maxBoxPx / Math.max(geom.pageWidthPt, geom.pageHeightPt);
    const sheetW = geom.pageWidthPt * scale;
    const sheetH = geom.pageHeightPt * scale;

    // PDF y=0 is bottom; CSS top=0 is top
    const drawLeft = geom.drawX * scale;
    const drawTop =
      (geom.pageHeightPt - geom.drawY - geom.drawHeightPt) * scale;
    const drawW = geom.drawWidthPt * scale;
    const drawH = geom.drawHeightPt * scale;

    const swap = item.rotation === 90 || item.rotation === 270;
    const unrotW = swap ? drawH : drawW;
    const unrotH = swap ? drawW : drawH;

    const isDarkBg = (() => {
      const clean = options.backgroundColor.replace('#', '').padEnd(6, '0');
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
    })();

    return (
      <div
        className="relative overflow-hidden shadow-2xl ring-1 ring-slate-700/80"
        style={{
          width: `${sheetW}px`,
          height: `${sheetH}px`,
          backgroundColor: options.backgroundColor,
        }}
      >
        {/* Subtle printable margin guide */}
        {geom.marginPt > 0 && (
          <div
            className="pointer-events-none absolute border border-dashed border-indigo-400/35"
            style={{
              left: `${geom.boxX * scale}px`,
              top: `${geom.boxY * scale}px`,
              width: `${geom.boxWidthPt * scale}px`,
              height: `${geom.boxHeightPt * scale}px`,
            }}
          />
        )}

        {/* Placed image viewport */}
        <div
          className="absolute overflow-hidden flex items-center justify-center"
          style={{
            left: `${drawLeft}px`,
            top: `${drawTop}px`,
            width: `${drawW}px`,
            height: `${drawH}px`,
          }}
        >
          <img
            src={item.previewUrl}
            alt={item.name}
            draggable={false}
            style={{
              width: `${unrotW}px`,
              height: `${unrotH}px`,
              maxWidth: 'none',
              maxHeight: 'none',
              objectFit: options.fitMode === 'cover' ? 'cover' : 'contain',
              transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
            }}
          />
        </div>

        {/* Optional footer page number */}
        {options.showPageNumbers && (
          <div
            className="pointer-events-none absolute left-0 right-0 flex justify-center"
            style={{
              bottom: `${Math.max(4, (geom.marginPt * 0.32 || 6) * scale)}px`,
            }}
          >
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                color: isDarkBg ? '#e2e8f0' : '#475569',
                backgroundColor:
                  geom.marginPt < 12
                    ? isDarkBg
                      ? 'rgba(15,23,42,0.82)'
                      : 'rgba(255,255,255,0.85)'
                    : 'transparent',
              }}
            >
              Page {pageIndex + 1} of {totalCount}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Privacy Trust Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            <strong>100% In-Browser Processing:</strong> Your images and ZIP archives stay strictly on your device — zero uploads, zero servers.
          </span>
        </div>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          PNG · JPG · WebP · AVIF · BMP · ICO · HEIC/HEIF · Image-Only ZIP
        </span>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverZone(true);
        }}
        onDragLeave={() => setDragOverZone(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverZone(false);
          if (e.dataTransfer.files?.length) {
            void handleFilesSelected(e.dataTransfer.files);
          }
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-7 text-center transition ${
          dragOverZone
            ? 'border-indigo-400 bg-indigo-500/10'
            : 'border-slate-700/80 bg-slate-900/50 hover:border-indigo-500/60 hover:bg-slate-900/80'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_INPUT}
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleFilesSelected(e.target.files);
            }
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-300">
          {isLoadingFiles ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            <UploadCloud className="h-6 w-6" />
          )}
        </div>
        <h3 className="text-sm font-semibold text-white">
          {isLoadingFiles
            ? loadingMessage || 'Decoding files locally...'
            : items.length > 0
            ? 'Drop more images or a ZIP of images to append'
            : 'Drop images or an image-only ZIP file here'}
        </h3>
        <p className="mx-auto mt-1.5 max-w-xl text-xs text-slate-400">
          Supports PNG, JPG, JPEG, WebP, AVIF, BMP, ICO, HEIC, HEIF — or a <code className="text-indigo-300">.zip</code> containing only image files.
        </p>
      </div>

      {/* Notices & Errors */}
      {zipNotes.length > 0 && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-xs text-indigo-200 flex items-center gap-2">
          <FileArchive className="h-4 w-4 shrink-0 text-indigo-300" />
          <span>{zipNotes.join(' ')}</span>
        </div>
      )}

      {errors.length > 0 && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-1.5">
          {errors.map((err, i) => (
            <div key={i} className="flex items-start gap-2 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{err}</span>
            </div>
          ))}
        </div>
      )}

      {/* Workspace when images exist */}
      {items.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Page Queue + PDF Layout Settings */}
          <div className="space-y-5 lg:col-span-5">
            {/* Image Queue */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                    <ImageIcon className="h-4 w-4 text-indigo-400" />
                    Pages ({items.length})
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Total source size: {formatBytes(totalInputBytes)} · Drag rows to reorder
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={sortAlphabetically}
                    title="Sort A → Z"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 transition"
                  >
                    <ArrowDownAZ className="h-3.5 w-3.5" />
                    A–Z
                  </button>
                  <button
                    type="button"
                    onClick={reverseOrder}
                    className="rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 transition"
                  >
                    Reverse
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2 py-1 text-[11px] text-indigo-200 hover:bg-indigo-500/25 transition"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={clearAll}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                {items.map((item, idx) => {
                  const selected = idx === clampedIndex;
                  return (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={() => setDragItemIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragItemIndex !== null && dragItemIndex !== idx) {
                          moveItem(dragItemIndex, idx);
                        }
                        setDragItemIndex(null);
                      }}
                      onDragEnd={() => setDragItemIndex(null)}
                      onClick={() => {
                        setSelectedIndex(idx);
                        setSheetLayout('single');
                      }}
                      className={`group flex cursor-pointer items-center gap-3 rounded-xl border p-2.5 transition ${
                        selected
                          ? 'border-indigo-500 bg-indigo-500/12'
                          : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                      }`}
                    >
                      <GripVertical className="h-4 w-4 shrink-0 text-slate-600 group-hover:text-slate-400" />
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          className="h-full w-full object-cover"
                          style={{
                            transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                          }}
                        />
                        <span className="absolute left-0.5 top-0.5 rounded bg-slate-950/85 px-1 text-[10px] font-bold text-indigo-300">
                          {idx + 1}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-slate-100">
                          {item.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                          <span>
                            {item.width}×{item.height}
                          </span>
                          <span>·</span>
                          <span>{formatBytes(item.originalSize)}</span>
                          {item.rotation !== 0 && (
                            <span className="rounded bg-indigo-500/20 px-1 text-indigo-300">
                              {item.rotation}°
                            </span>
                          )}
                          {item.sourceLabel !== 'Local file' && (
                            <span className="truncate max-w-[110px] rounded bg-slate-800 px-1 text-slate-300">
                              {item.sourceLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => moveItem(idx, idx - 1)}
                          disabled={idx === 0}
                          title="Move up"
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(idx, idx + 1)}
                          disabled={idx === items.length - 1}
                          title="Move down"
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => rotateItem(idx)}
                          title="Rotate 90° clockwise"
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-indigo-300"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          title="Remove page"
                          className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PDF Settings */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <SlidersHorizontal className="h-4 w-4 text-indigo-400" />
                PDF Layout &amp; Quality
              </h3>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Page Size</label>
                  <select
                    value={options.pageSize}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        pageSize: e.target.value as PdfPageSizePreset,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="a4">A4 (210 × 297 mm)</option>
                    <option value="letter">US Letter (8.5 × 11 in)</option>
                    <option value="legal">US Legal (8.5 × 14 in)</option>
                    <option value="fit">Fit Exact Image Size</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Orientation</label>
                  <select
                    value={options.orientation}
                    disabled={options.pageSize === 'fit'}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        orientation: e.target.value as PdfOrientationMode,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white disabled:opacity-50 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="auto">Auto (Match each image)</option>
                    <option value="portrait">Portrait (Vertical)</option>
                    <option value="landscape">Landscape (Horizontal)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Page Margin</label>
                  <select
                    value={options.marginPreset}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        marginPreset: e.target.value as PdfMarginPreset,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="none">None (0 mm)</option>
                    <option value="narrow">Narrow (8 mm)</option>
                    <option value="standard">Standard (15 mm)</option>
                    <option value="wide">Wide (25 mm)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Image Fit</label>
                  <select
                    value={options.fitMode}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        fitMode: e.target.value as PdfFitMode,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="contain">Contain (Full image, no crop)</option>
                    <option value="cover">Cover (Fill printable area)</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Compression / Quality</label>
                  <select
                    value={options.qualityPreset}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        qualityPreset: e.target.value as PdfQualityPreset,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="high">High Quality (Smart Pass-Through)</option>
                    <option value="balanced">Balanced (JPG 82%, ≤2600px)</option>
                    <option value="compact">Compact Small PDF (JPG 68%, ≤1800px)</option>
                    <option value="lossless">Maximum Lossless (PNG)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">Output Filename (Optional)</label>
                  <input
                    type="text"
                    value={options.pdfTitle}
                    onChange={(e) =>
                      setOptions((prev) => ({ ...prev, pdfTitle: e.target.value }))
                    }
                    placeholder="e.g. scanned-receipts"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Background color + Page Numbers */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">Page Bg:</span>
                  {BG_PRESETS.map((bg) => (
                    <button
                      key={bg.color}
                      type="button"
                      title={bg.label}
                      onClick={() =>
                        setOptions((prev) => ({ ...prev, backgroundColor: bg.color }))
                      }
                      className={`h-6 w-6 rounded-md border transition ${
                        options.backgroundColor.toLowerCase() === bg.color.toLowerCase()
                          ? 'border-indigo-400 ring-2 ring-indigo-500/40'
                          : 'border-slate-600'
                      }`}
                      style={{ backgroundColor: bg.color }}
                    />
                  ))}
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={options.showPageNumbers}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        showPageNumbers: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-600 bg-slate-950 text-indigo-500 focus:ring-indigo-500"
                  />
                  Show page numbers
                </label>
              </div>
            </div>
          </div>

          {/* Right Column: Live WYSIWYG Preview + Verified PDF Output */}
          <div className="lg:col-span-7">
            <div className="sticky top-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
              {/* Preview Tabs & Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('sheet')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      previewTab === 'sheet'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Live Page Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGenerateAndPreviewPdf()}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      previewTab === 'pdf'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <FileCheck2 className="h-3.5 w-3.5" />
                    Verified PDF Output
                  </button>
                </div>

                {previewTab === 'sheet' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSheetLayout('single')}
                      title="Single page preview"
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition ${
                        sheetLayout === 'single'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Square className="h-3.5 w-3.5" />
                      Single
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetLayout('grid')}
                      title="All pages grid preview"
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition ${
                        sheetLayout === 'grid'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Grid2x2 className="h-3.5 w-3.5" />
                      All ({items.length})
                    </button>
                  </div>
                )}
              </div>

              {/* Preview Stage */}
              {previewTab === 'sheet' ? (
                sheetLayout === 'single' && activeItem ? (
                  <div className="space-y-3">
                    <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-slate-800 bg-slate-950/90 p-6">
                      {renderSheetPagePreview(activeItem, clampedIndex, items.length, 380)}
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <button
                        type="button"
                        disabled={clampedIndex === 0}
                        onClick={() => setSelectedIndex(clampedIndex - 1)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-slate-200 hover:border-slate-700 disabled:opacity-40"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        Prev Page
                      </button>

                      <span className="font-medium text-slate-200">
                        Page {clampedIndex + 1} of {items.length} ·{' '}
                        <span className="text-slate-400">{activeItem.name}</span>
                      </span>

                      <button
                        type="button"
                        disabled={clampedIndex >= items.length - 1}
                        onClick={() => setSelectedIndex(clampedIndex + 1)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-slate-200 hover:border-slate-700 disabled:opacity-40"
                      >
                        Next Page
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="max-h-[480px] overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
                    <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
                      {items.map((item, idx) => (
                        <div
                          key={item.id}
                          onClick={() => {
                            setSelectedIndex(idx);
                            setSheetLayout('single');
                          }}
                          className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3 transition ${
                            idx === clampedIndex
                              ? 'border-indigo-500 bg-indigo-500/10'
                              : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                          }`}
                        >
                          {renderSheetPagePreview(item, idx, items.length, 150)}
                          <div className="w-full truncate text-center text-[11px] text-slate-300">
                            {idx + 1}. {item.name}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  {isBuildingPdf || isRenderingPdfPreview ? (
                    <div className="flex min-h-[380px] flex-col items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/90 p-6 text-xs text-slate-300">
                      <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
                      <p>{buildProgress || 'Rendering compiled PDF pages...'}</p>
                    </div>
                  ) : renderedPdfThumbUrls.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
                        <span>
                          Rendered actual PDF bytes via PDF.js ·{' '}
                          <strong>{builtPdf?.pageCount} pages</strong> ·{' '}
                          <strong>{builtPdf ? formatBytes(builtPdf.fileSize) : ''}</strong>
                        </span>
                        {isPdfStale && (
                          <button
                            type="button"
                            onClick={() => void handleGenerateAndPreviewPdf()}
                            className="rounded-lg bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                          >
                            Settings changed · Refresh PDF Preview
                          </button>
                        )}
                      </div>

                      <div className="max-h-[430px] overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                          {renderedPdfThumbUrls.map((url, idx) => (
                            <div
                              key={idx}
                              className="flex flex-col items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3"
                            >
                              <img
                                src={url}
                                alt={`Compiled PDF Page ${idx + 1}`}
                                className="max-h-[260px] w-auto rounded shadow-lg ring-1 ring-slate-700"
                              />
                              <span className="text-[11px] text-slate-400">
                                Compiled Page {idx + 1} of {renderedPdfThumbUrls.length}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex min-h-[380px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-950/90 p-6 text-center text-xs text-slate-400">
                      <FileCheck2 className="h-9 w-9 text-slate-600" />
                      <p>Click "Build &amp; Preview PDF" to inspect the exact compiled PDF pages.</p>
                    </div>
                  )}
                </div>
              )}

              {/* Primary Export Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
                <div className="text-xs text-slate-400">
                  {builtPdf && !isPdfStale ? (
                    <span className="text-emerald-300">
                      Ready: {builtPdf.pageCount} page(s) · {formatBytes(builtPdf.fileSize)}
                    </span>
                  ) : isBuildingPdf ? (
                    <span className="text-indigo-300">{buildProgress}</span>
                  ) : (
                    <span>
                      {items.length} image(s) queued ·{' '}
                      {options.pageSize.toUpperCase()} · {options.fitMode}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isBuildingPdf}
                    onClick={() => void handleGenerateAndPreviewPdf()}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 transition"
                  >
                    {isBuildingPdf ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileCheck2 className="h-4 w-4 text-emerald-400" />
                    )}
                    Build &amp; Preview PDF
                  </button>

                  <button
                    type="button"
                    disabled={isBuildingPdf}
                    onClick={() => void handleDownloadPdf()}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition"
                  >
                    <Download className="h-4 w-4" />
                    Download PDF
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
