import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  Image as ImageIcon,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { triggerBlobDownload } from '../../lib/pdfWorker';
import {
  checkAvifEncodeSupport,
  convertSingleImage,
  exportBatchImagesAsZip,
  formatBytes,
  getFormatSpec,
  IMAGE_FORMATS,
  inspectImageFile,
  type ConvertedPreviewResult,
  type InspectedImage,
  type TargetImageFormat,
} from './imageConverterEngine';

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #1e293b 25%, transparent 25%), linear-gradient(-45deg, #1e293b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1e293b 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
  backgroundColor: '#0f172a',
};

function getQualityTierLabel(q: number): string {
  if (q >= 0.92) return 'Maximum (near-lossless)';
  if (q >= 0.8) return 'High (recommended)';
  if (q >= 0.65) return 'Balanced';
  if (q >= 0.45) return 'Compact (visible compression)';
  return 'Ultra-small (heavy artifacts)';
}

export const ImageConverter: React.FC = () => {
  const [images, setImages] = useState<InspectedImage[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const [format, setFormat] = useState<TargetImageFormat>('webp');
  const [quality, setQuality] = useState<number>(0.85);
  const [scalePercent, setScalePercent] = useState<number>(100);
  const [icoSize, setIcoSize] = useState<number>(256);
  const [flattenTransparency, setFlattenTransparency] = useState<boolean>(false);
  const [backgroundColor, setBackgroundColor] = useState<string>('#ffffff');
  const [avifSupported, setAvifSupported] = useState<boolean>(true);

  const [previewResult, setPreviewResult] = useState<ConvertedPreviewResult | null>(null);
  const [calculatingPreview, setCalculatingPreview] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [exportingMsg, setExportingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void checkAvifEncodeSupport().then(setAvifSupported);
  }, []);

  const activeImage = useMemo(
    () => images.find((im) => im.id === activeId) ?? images[0] ?? null,
    [activeId, images]
  );

  const activeSpec = useMemo(() => getFormatSpec(format), [format]);

  const handleFiles = useCallback(async (fileList: FileList | File[]) => {
    const validFiles = Array.from(fileList).filter(
      (f) =>
        f.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|avif|bmp|gif|svg|ico|heic|heif)$/i.test(f.name) ||
        f.type === ''
    );
    if (validFiles.length === 0) {
      setErrorMsg(
        'Please select valid image files (HEIC, HEIF, PNG, JPG, JPEG, WebP, AVIF, BMP, GIF, SVG).'
      );
      return;
    }

    setErrorMsg(null);
    setLoadingMsg(`Loading ${validFiles.length} image(s) (decoding HEIC/HEIF if present)...`);
    try {
      const inspected = await Promise.all(validFiles.map((f) => inspectImageFile(f)));
      setImages((prev) => [...prev, ...inspected]);
      setActiveId((prev) => prev ?? inspected[0]?.id ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load image.');
    } finally {
      setLoadingMsg(null);
    }
  }, []);

  // Recompute real live converted blob/size/preview for the active image
  useEffect(() => {
    if (!activeImage) {
      setPreviewResult(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    const timer = setTimeout(() => {
      setCalculatingPreview(true);
      void convertSingleImage(activeImage, {
        format,
        quality,
        scalePercent,
        icoSize,
        flattenTransparency,
        backgroundColor,
      })
        .then((res) => {
          createdUrl = res.url;
          if (cancelled) {
            URL.revokeObjectURL(res.url);
            return;
          }
          setPreviewResult((prev) => {
            if (prev?.url) URL.revokeObjectURL(prev.url);
            return res;
          });
          setErrorMsg(null);
        })
        .catch((err) => {
          if (!cancelled) {
            setErrorMsg(err instanceof Error ? err.message : 'Preview conversion failed.');
          }
        })
        .finally(() => {
          if (!cancelled) setCalculatingPreview(false);
        });
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [activeImage, backgroundColor, flattenTransparency, format, icoSize, quality, scalePercent]);

  const sizeDeltaInfo = useMemo(() => {
    if (!activeImage || !previewResult) return null;
    const diff = previewResult.outputSize - activeImage.originalSize;
    const pct =
      activeImage.originalSize > 0
        ? Math.round((diff / activeImage.originalSize) * 100)
        : 0;
    return {
      diff,
      pct,
      smaller: diff <= 0,
    };
  }, [activeImage, previewResult]);

  const handleDownloadActive = async () => {
    if (!activeImage) return;
    if (previewResult) {
      triggerBlobDownload(previewResult.blob, `${activeImage.baseName}.${activeSpec.extension}`);
      return;
    }
    const res = await convertSingleImage(activeImage, {
      format,
      quality,
      scalePercent,
      icoSize,
      flattenTransparency,
      backgroundColor,
    });
    URL.revokeObjectURL(res.url);
    triggerBlobDownload(res.blob, `${activeImage.baseName}.${activeSpec.extension}`);
  };

  const handleDownloadAll = async () => {
    if (images.length === 0) return;
    setErrorMsg(null);
    setExportingMsg(`Converting 1/${images.length}...`);
    try {
      await exportBatchImagesAsZip(
        images,
        {
          format,
          quality,
          scalePercent,
          icoSize,
          flattenTransparency,
          backgroundColor,
        },
        (cur, tot) => setExportingMsg(`Converting ${cur}/${tot}...`)
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Batch export failed.');
    } finally {
      setExportingMsg(null);
    }
  };

  const removeImage = (id: string) => {
    setImages((prev) => {
      const next = prev.filter((im) => im.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const willLoseTransparency =
    Boolean(activeImage?.hasTransparency) &&
    (!activeSpec.supportsTransparency || flattenTransparency);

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
        accept="image/*,.heic,.heif,.png,.jpg,.jpeg,.webp,.avif,.bmp,.gif,.svg,.ico"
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
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="rounded p-1 hover:bg-rose-900/50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {images.length === 0 ? (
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
            Drop one or multiple images to convert
          </h2>
          <p className="mt-1.5 max-w-lg text-sm text-slate-400">
            Accepts <strong>HEIC, HEIF, PNG, JPG, JPEG, WebP, AVIF, BMP, GIF, SVG</strong> — compare
            exact output file size, compression quality, and transparency impact live before
            converting.
          </p>
          <button
            type="button"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
          >
            <ImageIcon className="h-4 w-4" />
            Choose Image Files
          </button>
          {loadingMsg && (
            <p className="mt-4 text-sm font-medium text-indigo-300">{loadingMsg}</p>
          )}
        </div>
      ) : (
        <>
          {/* Uploaded Files Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <Layers className="h-3.5 w-3.5" />
                Images ({images.length}):
              </span>
              {images.map((im) => (
                <button
                  key={im.id}
                  type="button"
                  onClick={() => setActiveId(im.id)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1 text-xs transition ${
                    activeImage?.id === im.id
                      ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
                      : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span className="max-w-[160px] truncate">{im.name}</span>
                  <span className="text-[10px] text-slate-400">{formatBytes(im.originalSize)}</span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeImage(im.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        removeImage(im.id);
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
              {loadingMsg && <span className="text-xs text-indigo-300">{loadingMsg}</span>}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
              >
                <Plus className="h-3.5 w-3.5" />
                Add More
              </button>
              <button
                type="button"
                onClick={() => {
                  setImages([]);
                  setActiveId(null);
                  setPreviewResult(null);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            </div>
          </div>

          {/* Step 1: Pick Target Format */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">1. Choose Output Image Format</h3>
              <span className="text-xs text-slate-400">
                Selected: <strong className="text-indigo-300">.{activeSpec.extension}</strong> —{' '}
                {activeSpec.bestFor}
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
              {IMAGE_FORMATS.map((spec) => {
                const disabled = spec.id === 'avif' && !avifSupported;
                const isSelected = format === spec.id;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setFormat(spec.id)}
                    title={disabled ? 'AVIF encoding is not supported by this browser' : spec.description}
                    className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-indigo-400 bg-indigo-500/20 ring-1 ring-indigo-400/50'
                        : disabled
                          ? 'cursor-not-allowed border-slate-800/50 bg-slate-950/30 opacity-45'
                          : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-bold text-white">{spec.label}</span>
                      <span className="text-[10px] font-mono text-slate-400">
                        .{spec.extension}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          spec.supportsTransparency
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {spec.supportsTransparency ? 'Alpha ✓' : 'No Alpha'}
                      </span>
                      <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {spec.isLossy ? 'Lossy' : 'Lossless'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Informed Decision Summary + Controls */}
          {activeImage && (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Left: Quality, Size, Transparency Controls + Impact Readout */}
              <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-5">
                <h3 className="text-sm font-semibold text-white">
                  2. Quality, Size &amp; Transparency Impact
                </h3>

                {/* 3 Informed-Decision Readout Cards */}
                <div className="space-y-2.5">
                  {/* File Size Impact */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-400">Estimated Output Size</span>
                      {sizeDeltaInfo && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            sizeDeltaInfo.smaller
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {sizeDeltaInfo.pct > 0 ? `+${sizeDeltaInfo.pct}%` : `${sizeDeltaInfo.pct}%`}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between">
                      <div className="text-base font-bold text-white">
                        {calculatingPreview
                          ? 'Calculating...'
                          : previewResult
                            ? formatBytes(previewResult.outputSize)
                            : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Original: {formatBytes(activeImage.originalSize)}
                      </div>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      Dimensions:{' '}
                      <strong className="text-slate-200">
                        {previewResult
                          ? `${previewResult.outputWidth} × ${previewResult.outputHeight} px`
                          : `${activeImage.width} × ${activeImage.height} px`}
                      </strong>{' '}
                      (was {activeImage.width} × {activeImage.height} px)
                    </div>
                  </div>

                  {/* Quality Impact */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-400">Quality Outcome</span>
                      <span className="font-semibold text-indigo-300">
                        {activeSpec.isLossy
                          ? `${Math.round(quality * 100)}%`
                          : '100% Lossless'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-300">
                      {activeSpec.isLossy
                        ? `${getQualityTierLabel(quality)} — ${activeSpec.description}`
                        : `Lossless ${activeSpec.label} — preserves every pixel cleanly without JPEG block artifacts.`}
                    </p>
                    {activeSpec.isLossy && (
                      <div className="mt-2.5">
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={quality}
                          onChange={(e) => setQuality(Number(e.target.value))}
                          className="w-full accent-indigo-500"
                        />
                        <div className="flex justify-between text-[10px] text-slate-500">
                          <span>10% (Smallest)</span>
                          <span>80% (Balanced)</span>
                          <span>100% (Best)</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Transparency Impact */}
                  <div
                    className={`rounded-xl border p-3.5 ${
                      willLoseTransparency
                        ? 'border-amber-500/40 bg-amber-950/25'
                        : 'border-slate-800 bg-slate-950/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      {willLoseTransparency ? (
                        <>
                          <AlertTriangle className="h-4 w-4 text-amber-400" />
                          <span className="text-amber-200">
                            Transparency Will Be Filled ({activeSpec.label} has no alpha)
                          </span>
                        </>
                      ) : activeImage.hasTransparency ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          <span className="text-emerald-200">
                            Transparency Preserved ({activeSpec.label} keeps alpha)
                          </span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4 text-slate-400" />
                          <span className="text-slate-300">
                            Source Image Has No Transparent Pixels
                          </span>
                        </>
                      )}
                    </div>

                    <p className="mt-1 text-[11px] text-slate-400">
                      {willLoseTransparency
                        ? 'See-through areas in the original image will be replaced with the solid background color below.'
                        : activeImage.hasTransparency
                          ? 'Transparent pixels will stay see-through unless you enable flattening below.'
                          : 'All pixels in this image are opaque, so transparency loss will not affect it.'}
                    </p>

                    {activeSpec.supportsTransparency && activeImage.hasTransparency && (
                      <label className="mt-2.5 flex cursor-pointer items-center justify-between text-xs text-slate-200">
                        <span>Flatten transparent pixels to solid color</span>
                        <input
                          type="checkbox"
                          checked={flattenTransparency}
                          onChange={(e) => setFlattenTransparency(e.target.checked)}
                          className="h-4 w-4 accent-indigo-500"
                        />
                      </label>
                    )}

                    {(!activeSpec.supportsTransparency || flattenTransparency) && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-slate-300">Background Fill:</span>
                        {['#ffffff', '#000000', '#0f172a'].map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setBackgroundColor(hex)}
                            className={`h-6 w-6 rounded-md border ${
                              backgroundColor.toLowerCase() === hex
                                ? 'ring-2 ring-indigo-400 border-white'
                                : 'border-slate-600'
                            }`}
                            style={{ backgroundColor: hex }}
                            title={`Fill with ${hex}`}
                          />
                        ))}
                        <input
                          type="color"
                          value={backgroundColor}
                          onChange={(e) => setBackgroundColor(e.target.value)}
                          className="h-6 w-8 cursor-pointer rounded border border-slate-700 bg-transparent"
                          title="Pick custom background fill color"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Dimensions / ICO Size */}
                {format === 'ico' ? (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-400">
                      Icon Size (ICO dimensions)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[32, 64, 128, 256].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setIcoSize(sz)}
                          className={`rounded-lg border py-1.5 text-xs font-medium ${
                            icoSize === sz
                              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                              : 'border-slate-800 bg-slate-950 text-slate-400'
                          }`}
                        >
                          {sz}×{sz}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-400">Resize Scale</span>
                      <span className="font-semibold text-indigo-300">{scalePercent}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={scalePercent}
                      onChange={(e) => setScalePercent(Number(e.target.value))}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                )}

                {/* Download Actions */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={calculatingPreview || Boolean(exportingMsg)}
                    onClick={() => void handleDownloadActive()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    Download {activeImage.baseName}.{activeSpec.extension}
                    {previewResult ? ` (${formatBytes(previewResult.outputSize)})` : ''}
                  </button>

                  {images.length > 1 && (
                    <button
                      type="button"
                      disabled={Boolean(exportingMsg)}
                      onClick={() => void handleDownloadAll()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      <FileArchive className="h-4 w-4" />
                      {exportingMsg
                        ? exportingMsg
                        : `Convert & Download All ${images.length} Images (ZIP)`}
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Side-by-Side Visual Checkerboard Preview */}
              <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">
                    3. Visual Preview (Checkerboard = Transparent)
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Inspect quality &amp; transparency before saving
                  </span>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {/* Original */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-300">Original</span>
                      <span>
                        {formatBytes(activeImage.originalSize)} · {activeImage.width}×
                        {activeImage.height}
                      </span>
                    </div>
                    <div
                      style={CHECKERBOARD_STYLE}
                      className="flex h-72 items-center justify-center overflow-hidden rounded-xl border border-slate-800 p-2"
                    >
                      <img
                        src={activeImage.previewUrl}
                        alt="Original"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  </div>

                  {/* Converted */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-indigo-300">
                        Converted (.{activeSpec.extension})
                      </span>
                      <span>
                        {previewResult
                          ? `${formatBytes(previewResult.outputSize)} · ${previewResult.outputWidth}×${previewResult.outputHeight}`
                          : '...'}
                      </span>
                    </div>
                    <div
                      style={CHECKERBOARD_STYLE}
                      className="flex h-72 items-center justify-center overflow-hidden rounded-xl border border-indigo-500/40 p-2"
                    >
                      {previewResult ? (
                        <img
                          src={previewResult.url}
                          alt="Converted preview"
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-xs text-slate-500">Generating preview...</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
