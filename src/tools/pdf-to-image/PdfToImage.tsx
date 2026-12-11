import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileArchive,
  Image as ImageIcon,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { parsePageRangeInput } from '../../lib/pdfWorker';
import {
  downloadSelectedPdfPagesAsZip,
  downloadSinglePdfPageAsImage,
  LoadedPdfForImages,
  loadPdfForImages,
  OutputImageFormat,
} from './pdfToImageEngine';

const SCALE_PRESETS = [
  { value: 1.0, label: '1× (72 DPI)' },
  { value: 1.5, label: '1.5× (108 DPI)' },
  { value: 2.0, label: '2× (144 DPI)' },
  { value: 3.0, label: '3× (216 DPI)' },
];

export const PdfToImage: React.FC = () => {
  const [loaded, setLoaded] = useState<LoadedPdfForImages | null>(null);
  const [selectedPages, setSelectedPages] = useState<Set<number>>(new Set());
  const [lastClickedPage, setLastClickedPage] = useState<number | null>(null);
  const [rangeInput, setRangeInput] = useState('');

  const [format, setFormat] = useState<OutputImageFormat>('png');
  const [scale, setScale] = useState<number>(2.0);
  const [quality, setQuality] = useState<number>(0.92);
  const [transparentBg, setTransparentBg] = useState<boolean>(false);

  const [isDragging, setIsDragging] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [exportingMsg, setExportingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Please select a valid PDF (.pdf) file.');
      return;
    }

    setErrorMsg(null);
    setLoadingMsg(`Loading ${file.name}...`);

    try {
      const result = await loadPdfForImages(file, (cur, tot) => {
        setLoadingMsg(`Rendering preview ${cur}/${tot}...`);
      });
      setLoaded(result);
      setSelectedPages(new Set(result.pages.map((p) => p.pageNumber)));
      setLastClickedPage(null);
      setRangeInput('');
    } catch (err) {
      console.error(err);
      setErrorMsg(
        err instanceof Error
          ? `Could not load PDF: ${err.message}`
          : 'Failed to read PDF. Encrypted or corrupted files may not be supported.'
      );
    } finally {
      setLoadingMsg(null);
    }
  }, []);

  const togglePage = (pageNum: number, e: React.MouseEvent) => {
    if (e.shiftKey && lastClickedPage !== null && loaded) {
      const lo = Math.min(lastClickedPage, pageNum);
      const hi = Math.max(lastClickedPage, pageNum);
      setSelectedPages((prev) => {
        const next = new Set(prev);
        for (let p = lo; p <= hi; p++) next.add(p);
        return next;
      });
      return;
    }

    setSelectedPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageNum)) next.delete(pageNum);
      else next.add(pageNum);
      return next;
    });
    setLastClickedPage(pageNum);
  };

  const handleSelectAll = () => {
    if (!loaded) return;
    setSelectedPages(new Set(loaded.pages.map((p) => p.pageNumber)));
  };

  const handleClearSelection = () => {
    setSelectedPages(new Set());
  };

  const handleApplyRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loaded) return;
    const zeroBased = parsePageRangeInput(rangeInput, loaded.pageCount);
    setSelectedPages(new Set(zeroBased.map((i) => i + 1)));
  };

  const handleDownloadSingle = async (pageNum: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!loaded || exportingMsg) return;
    setErrorMsg(null);
    setExportingMsg(`Exporting page ${pageNum}...`);
    try {
      await downloadSinglePdfPageAsImage(loaded, pageNum, {
        format,
        scale,
        quality,
        transparentBg,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export image.');
    } finally {
      setExportingMsg(null);
    }
  };

  const handleDownloadSelected = async () => {
    if (!loaded || selectedPages.size === 0 || exportingMsg) return;
    setErrorMsg(null);
    const list = Array.from(selectedPages).sort((a, b) => a - b);
    setExportingMsg(`Rendering 1/${list.length}...`);
    try {
      await downloadSelectedPdfPagesAsZip(
        loaded,
        list,
        { format, scale, quality, transparentBg },
        (cur, tot) => setExportingMsg(`Rendering image ${cur}/${tot}...`)
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export images.');
    } finally {
      setExportingMsg(null);
    }
  };

  const selectedCount = selectedPages.size;
  const isBusy = Boolean(loadingMsg || exportingMsg);

  const estimatedLabel = useMemo(() => {
    if (!loaded || loaded.pages.length === 0) return '';
    const sample = loaded.pages[0];
    const w = Math.round(sample.widthPt * scale);
    const h = Math.round(sample.heightPt * scale);
    return `~${w} × ${h} px`;
  }, [loaded, scale]);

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
          void handleFile(e.dataTransfer.files[0]);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
        className="hidden"
      />

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="rounded p-1 hover:bg-rose-900/50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!loaded ? (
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
            Drop a PDF to convert pages to Images
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-400">
            Render crisp PNG, JPG, or WebP images at up to 3× resolution. Download individual pages
            or export all selected pages in a single ZIP—100% in your browser.
          </p>
          <button
            type="button"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
          >
            <ImageIcon className="h-4 w-4" />
            Choose PDF File
          </button>
          {loadingMsg && (
            <p className="mt-4 text-sm font-medium text-indigo-300">{loadingMsg}</p>
          )}
        </div>
      ) : (
        <>
          {/* File & Output Settings Bar */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <div className="text-sm font-semibold text-white">{loaded.fileName}</div>
                <div className="text-xs text-slate-400">
                  {loaded.pageCount} {loaded.pageCount === 1 ? 'page' : 'pages'} · Output size{' '}
                  {estimatedLabel}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  Change PDF
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setLoaded(null);
                    setSelectedPages(new Set());
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-4">
              {/* Format */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-400">Image Format</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['png', 'jpeg', 'webp'] as OutputImageFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setFormat(fmt)}
                      className={`rounded-lg border py-1.5 text-xs font-semibold uppercase ${
                        format === fmt
                          ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      {fmt === 'jpeg' ? 'JPG' : fmt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Resolution Scale */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-400">Resolution / DPI</label>
                <select
                  value={scale}
                  disabled={isBusy}
                  onChange={(e) => setScale(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {SCALE_PRESETS.map((preset) => (
                    <option key={preset.value} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Quality / Transparent */}
              <div className="space-y-1.5">
                {format === 'png' ? (
                  <>
                    <label className="text-xs font-medium text-slate-400">Background</label>
                    <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200">
                      <span>Transparent PNG</span>
                      <input
                        type="checkbox"
                        checked={transparentBg}
                        disabled={isBusy}
                        onChange={(e) => setTransparentBg(e.target.checked)}
                        className="h-4 w-4 accent-indigo-500"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-400">Compression Quality</span>
                      <span className="font-semibold text-indigo-300">
                        {Math.round(quality * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1}
                      step={0.02}
                      value={quality}
                      disabled={isBusy}
                      onChange={(e) => setQuality(Number(e.target.value))}
                      className="w-full accent-indigo-500"
                    />
                  </>
                )}
              </div>

              {/* Primary Export Button */}
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={isBusy || selectedCount === 0}
                  onClick={() => void handleDownloadSelected()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-45"
                >
                  {selectedCount === 1 ? (
                    <Download className="h-4 w-4" />
                  ) : (
                    <FileArchive className="h-4 w-4" />
                  )}
                  {exportingMsg
                    ? exportingMsg
                    : selectedCount === 1
                      ? `Download Page as ${format === 'jpeg' ? 'JPG' : format.toUpperCase()}`
                      : `Download ${selectedCount} Images (ZIP)`}
                </button>
              </div>
            </div>
          </div>

          {/* Selection Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <CheckSquare className="h-3.5 w-3.5 text-indigo-400" />
                Select All
              </button>
              <button
                type="button"
                onClick={handleClearSelection}
                disabled={selectedCount === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5" />
                Clear ({selectedCount})
              </button>

              <form onSubmit={handleApplyRange} className="flex items-center gap-1">
                <input
                  type="text"
                  value={rangeInput}
                  onChange={(e) => setRangeInput(e.target.value)}
                  placeholder="Range e.g. 1-3, 5"
                  className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  Select
                </button>
              </form>
            </div>

            <span className="text-xs text-slate-400">
              Click cards to select (<strong>Shift+Click</strong> for range) or download any single
              page directly.
            </span>
          </div>

          {/* Pages Grid */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {loaded.pages.map((page) => {
              const isSelected = selectedPages.has(page.pageNumber);
              return (
                <div
                  key={page.pageNumber}
                  onClick={(e) => togglePage(page.pageNumber, e)}
                  className={`group flex cursor-pointer flex-col rounded-xl border p-2 transition select-none ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/15 ring-2 ring-indigo-500/40'
                      : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-200">
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border text-[10px] ${
                          isSelected
                            ? 'border-indigo-400 bg-indigo-500 text-white'
                            : 'border-slate-600 bg-slate-950 text-transparent group-hover:border-slate-400'
                        }`}
                      >
                        ✓
                      </span>
                      Page {page.pageNumber}
                    </span>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={(e) => void handleDownloadSingle(page.pageNumber, e)}
                      title={`Download Page ${page.pageNumber} as ${format.toUpperCase()}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-200 hover:border-indigo-400 hover:bg-indigo-600 hover:text-white disabled:opacity-40"
                    >
                      <Download className="h-3 w-3" />
                      {format === 'jpeg' ? 'JPG' : format.toUpperCase()}
                    </button>
                  </div>

                  <div className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg bg-slate-950">
                    <img
                      src={page.thumbnailUrl}
                      alt={`Page ${page.pageNumber}`}
                      draggable={false}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
