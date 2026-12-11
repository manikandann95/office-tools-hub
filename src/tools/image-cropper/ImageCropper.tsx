import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  Crop,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Image as ImageIcon,
  RotateCcw,
  RotateCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { triggerBlobDownload } from '../../lib/pdfWorker';
import { formatBytes, type InspectedImage } from '../image-converter/imageConverterEngine';
import {
  exportCroppedImage,
  loadImageForCropper,
  renderTransformedSourceCanvas,
  type CropOutputFormat,
  type CropRectPx,
  type CropTransform,
} from './imageCropEngine';

interface AspectPreset {
  id: string;
  label: string;
  ratio: number | null; // width / height, null = free
}

const ASPECT_PRESETS: AspectPreset[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: 'passport', label: 'Passport (35:45)', ratio: 35 / 45 },
];

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

interface DragSession {
  handle: DragHandle;
  startClientX: number;
  startClientY: number;
  startCrop: CropRectPx;
  stageWidth: number;
  stageHeight: number;
}

const MIN_CROP_SIZE = 20;

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #1e293b 25%, transparent 25%), linear-gradient(-45deg, #1e293b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1e293b 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
  backgroundColor: '#0f172a',
};

function clampCropToBounds(rect: CropRectPx, maxW: number, maxH: number): CropRectPx {
  const w = Math.max(MIN_CROP_SIZE, Math.min(maxW, Math.round(rect.width)));
  const h = Math.max(MIN_CROP_SIZE, Math.min(maxH, Math.round(rect.height)));
  const x = Math.max(0, Math.min(maxW - w, Math.round(rect.x)));
  const y = Math.max(0, Math.min(maxH - h, Math.round(rect.y)));
  return { x, y, width: w, height: h };
}

function fitAspectCentered(maxW: number, maxH: number, ratio: number | null): CropRectPx {
  if (!ratio) {
    return {
      x: Math.round(maxW * 0.1),
      y: Math.round(maxH * 0.1),
      width: Math.max(MIN_CROP_SIZE, Math.round(maxW * 0.8)),
      height: Math.max(MIN_CROP_SIZE, Math.round(maxH * 0.8)),
    };
  }

  let w = maxW * 0.85;
  let h = w / ratio;
  if (h > maxH * 0.85) {
    h = maxH * 0.85;
    w = h * ratio;
  }
  return clampCropToBounds(
    {
      x: (maxW - w) / 2,
      y: (maxH - h) / 2,
      width: w,
      height: h,
    },
    maxW,
    maxH
  );
}

export const ImageCropper: React.FC = () => {
  const [image, setImage] = useState<InspectedImage | null>(null);
  const [transform, setTransform] = useState<CropTransform>({
    rotate90: 0,
    straightenDeg: 0,
    flipH: false,
    flipV: false,
  });
  const [aspectId, setAspectId] = useState<string>('free');
  const [crop, setCrop] = useState<CropRectPx>({ x: 0, y: 0, width: 100, height: 100 });

  const [format, setFormat] = useState<CropOutputFormat>('png');
  const [quality, setQuality] = useState<number>(0.9);
  const [outputScale, setOutputScale] = useState<number>(1);
  const [circleMask, setCircleMask] = useState<boolean>(false);
  const [borderRadiusPct, setBorderRadiusPct] = useState<number>(0);

  const [previewOut, setPreviewOut] = useState<{
    blob: Blob;
    url: string;
    width: number;
    height: number;
  } | null>(null);

  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragSession | null>(null);

  const activeAspectRatio = useMemo(() => {
    if (circleMask) return 1;
    return ASPECT_PRESETS.find((p) => p.id === aspectId)?.ratio ?? null;
  }, [aspectId, circleMask]);

  // Transformed offscreen canvas representing rotated/flipped image
  const transformedCanvas = useMemo(() => {
    if (!image) return null;
    return renderTransformedSourceCanvas(image.element, transform);
  }, [image, transform]);

  const transformedUrl = useMemo(() => {
    if (!transformedCanvas) return null;
    return transformedCanvas.toDataURL('image/png');
  }, [transformedCanvas]);

  const canvasW = transformedCanvas?.width ?? 1;
  const canvasH = transformedCanvas?.height ?? 1;

  // Reset crop rect whenever image or 90-degree orientation changes
  useEffect(() => {
    if (!transformedCanvas) return;
    setCrop(fitAspectCentered(transformedCanvas.width, transformedCanvas.height, activeAspectRatio));
  }, [image?.id, transform.rotate90]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-fit crop box when aspect preset or circle mask is toggled
  const handleSelectAspect = (newId: string) => {
    setAspectId(newId);
    const nextRatio = ASPECT_PRESETS.find((p) => p.id === newId)?.ratio ?? null;
    if (nextRatio !== 1 && circleMask) setCircleMask(false);
    if (transformedCanvas) {
      setCrop(fitAspectCentered(transformedCanvas.width, transformedCanvas.height, nextRatio));
    }
  };

  const handleToggleCircle = () => {
    const next = !circleMask;
    setCircleMask(next);
    if (next) {
      setAspectId('1:1');
      if (format === 'jpeg') setFormat('png');
      if (transformedCanvas) {
        setCrop(fitAspectCentered(transformedCanvas.width, transformedCanvas.height, 1));
      }
    }
  };

  // Compute live cropped preview & exact size
  useEffect(() => {
    if (!transformedCanvas) {
      setPreviewOut(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    const timer = setTimeout(() => {
      void exportCroppedImage(transformedCanvas, crop, {
        format,
        quality,
        circleMask,
        borderRadiusPct,
        outputScale,
        backgroundColor: '#ffffff',
      })
        .then((res) => {
          createdUrl = res.url;
          if (cancelled) {
            URL.revokeObjectURL(res.url);
            return;
          }
          setPreviewOut((prev) => {
            if (prev?.url) URL.revokeObjectURL(prev.url);
            return res;
          });
        })
        .catch(() => {});
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [borderRadiusPct, circleMask, crop, format, outputScale, quality, transformedCanvas]);

  const handleFile = useCallback(async (file: File) => {
    setErrorMsg(null);
    setLoadingMsg(`Loading ${file.name}...`);
    try {
      const inspected = await loadImageForCropper(file);
      setImage(inspected);
      setTransform({ rotate90: 0, straightenDeg: 0, flipH: false, flipV: false });
      setAspectId('free');
      setCircleMask(false);
      setBorderRadiusPct(0);
      setOutputScale(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load image.');
    } finally {
      setLoadingMsg(null);
    }
  }, []);

  // Pointer drag / resize logic
  const startDrag = (handle: DragHandle, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: { ...crop },
      stageWidth: Math.max(1, rect.width),
      stageHeight: Math.max(1, rect.height),
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;

    const dxPx = ((e.clientX - drag.startClientX) / drag.stageWidth) * canvasW;
    const dyPx = ((e.clientY - drag.startClientY) / drag.stageHeight) * canvasH;
    const s = drag.startCrop;

    if (drag.handle === 'move') {
      setCrop(
        clampCropToBounds(
          { x: s.x + dxPx, y: s.y + dyPx, width: s.width, height: s.height },
          canvasW,
          canvasH
        )
      );
      return;
    }

    let left = s.x;
    let top = s.y;
    let right = s.x + s.width;
    let bottom = s.y + s.height;

    if (drag.handle.includes('w')) left = Math.min(right - MIN_CROP_SIZE, Math.max(0, s.x + dxPx));
    if (drag.handle.includes('e')) right = Math.max(left + MIN_CROP_SIZE, Math.min(canvasW, s.x + s.width + dxPx));
    if (drag.handle.includes('n')) top = Math.min(bottom - MIN_CROP_SIZE, Math.max(0, s.y + dyPx));
    if (drag.handle.includes('s')) bottom = Math.max(top + MIN_CROP_SIZE, Math.min(canvasH, s.y + s.height + dyPx));

    let width = right - left;
    let height = bottom - top;

    if (activeAspectRatio) {
      if (drag.handle === 'n' || drag.handle === 's') {
        width = height * activeAspectRatio;
      } else {
        height = width / activeAspectRatio;
      }

      if (drag.handle.includes('w')) {
        left = right - width;
      }
      if (drag.handle.includes('n')) {
        top = bottom - height;
      }

      // Clamp within canvas bounds while preserving exact aspect ratio
      if (left < 0) {
        left = 0;
        width = right;
        height = width / activeAspectRatio;
      }
      if (top < 0) {
        top = 0;
        height = bottom;
        width = height * activeAspectRatio;
      }
      if (left + width > canvasW) {
        width = canvasW - left;
        height = width / activeAspectRatio;
      }
      if (top + height > canvasH) {
        height = canvasH - top;
        width = height * activeAspectRatio;
      }
    }

    setCrop(clampCropToBounds({ x: left, y: top, width, height }, canvasW, canvasH));
  };

  const endDrag = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  const handleDownload = async () => {
    if (!image || !transformedCanvas) return;
    const ext = format === 'jpeg' ? 'jpg' : format;
    if (previewOut) {
      triggerBlobDownload(previewOut.blob, `${image.baseName}-cropped.${ext}`);
      return;
    }
    const res = await exportCroppedImage(transformedCanvas, crop, {
      format,
      quality,
      circleMask,
      borderRadiusPct,
      outputScale,
      backgroundColor: '#ffffff',
    });
    URL.revokeObjectURL(res.url);
    triggerBlobDownload(res.blob, `${image.baseName}-cropped.${ext}`);
  };

  const updateCropField = (field: keyof CropRectPx, val: number) => {
    if (!Number.isFinite(val)) return;
    const next = { ...crop, [field]: val };
    if (activeAspectRatio) {
      if (field === 'width') next.height = val / activeAspectRatio;
      if (field === 'height') next.width = val * activeAspectRatio;
    }
    setCrop(clampCropToBounds(next, canvasW, canvasH));
  };

  return (
    <div
      className="space-y-5"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDraggingFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setIsDraggingFile(false);
          void handleFile(e.dataTransfer.files[0]);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.heic,.heif,.png,.jpg,.jpeg,.webp,.avif,.bmp,.gif,.svg"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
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

      {!image ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition ${
            isDraggingFile
              ? 'border-indigo-400 bg-indigo-500/10'
              : 'border-slate-700 bg-slate-900/50 hover:border-indigo-500/60 hover:bg-slate-900/80'
          }`}
        >
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
            <Upload className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold text-slate-100">Drop an image to crop</h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-400">
            Supports PNG, JPG, WebP, HEIC/HEIF, AVIF, BMP &amp; SVG. Drag handles, lock aspect ratios
            (including Passport 35:45), rotate, flip, or apply circular avatar crops.
          </p>
          <button
            type="button"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
          >
            <ImageIcon className="h-4 w-4" />
            Choose Image
          </button>
          {loadingMsg && <p className="mt-4 text-sm text-indigo-300">{loadingMsg}</p>}
        </div>
      ) : (
        <>
          {/* Top Controls Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {ASPECT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectAspect(preset.id)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    aspectId === preset.id && !circleMask
                      ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={handleToggleCircle}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  circleMask
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                }`}
              >
                <Circle className="h-3.5 w-3.5" />
                Circle
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setTransform((t) => ({ ...t, rotate90: (t.rotate90 + 270) % 360 }))
                }
                title="Rotate 90° Left"
                className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-slate-300 hover:border-slate-600"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setTransform((t) => ({ ...t, rotate90: (t.rotate90 + 90) % 360 }))
                }
                title="Rotate 90° Right"
                className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-slate-300 hover:border-slate-600"
              >
                <RotateCw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setTransform((t) => ({ ...t, flipH: !t.flipH }))}
                title="Flip Horizontal"
                className={`rounded-lg border p-2 ${
                  transform.flipH
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-300'
                }`}
              >
                <FlipHorizontal2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setTransform((t) => ({ ...t, flipV: !t.flipV }))}
                title="Flip Vertical"
                className={`rounded-lg border p-2 ${
                  transform.flipV
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-300'
                }`}
              >
                <FlipVertical2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="ml-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Change Image
              </button>
              <button
                type="button"
                onClick={() => {
                  setImage(null);
                  setPreviewOut(null);
                }}
                className="rounded-xl border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:text-rose-300"
                title="Clear"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Main Workspace */}
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left: Interactive Crop Stage */}
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-8">
              {transformedUrl && (
                <div
                  ref={stageRef}
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  style={CHECKERBOARD_STYLE}
                  className="relative inline-block max-w-full overflow-hidden rounded-xl border border-slate-800 select-none touch-none"
                >
                  <img
                    src={transformedUrl}
                    alt="Crop workspace"
                    draggable={false}
                    className="block max-h-[68vh] w-auto max-w-full"
                  />

                  {/* Interactive Crop Box */}
                  <div
                    onPointerDown={(e) => startDrag('move', e)}
                    style={{
                      left: `${(crop.x / canvasW) * 100}%`,
                      top: `${(crop.y / canvasH) * 100}%`,
                      width: `${(crop.width / canvasW) * 100}%`,
                      height: `${(crop.height / canvasH) * 100}%`,
                      boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.68)',
                      borderRadius: circleMask
                        ? '9999px'
                        : borderRadiusPct > 0
                          ? `${borderRadiusPct}%`
                          : undefined,
                    }}
                    className="absolute cursor-move border-2 border-indigo-400"
                  >
                    {/* Rule of Thirds Grid */}
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                      <div className="border-r border-b border-white/25" />
                      <div className="border-r border-b border-white/25" />
                      <div className="border-b border-white/25" />
                      <div className="border-r border-b border-white/25" />
                      <div className="border-r border-b border-white/25" />
                      <div className="border-b border-white/25" />
                      <div className="border-r border-white/25" />
                      <div className="border-r border-white/25" />
                      <div />
                    </div>

                    {/* Size Pill */}
                    <div className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-mono text-indigo-200">
                      {crop.width} × {crop.height}
                    </div>

                    {/* 8 Resize Handles */}
                    {(
                      [
                        { id: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                        { id: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                        { id: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                        { id: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                        { id: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                        { id: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                        { id: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
                        { id: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
                      ] as Array<{ id: DragHandle; cls: string }>
                    ).map((h) => (
                      <div
                        key={h.id}
                        onPointerDown={(e) => startDrag(h.id, e)}
                        className={`absolute h-3 w-3 rounded-sm border border-slate-950 bg-indigo-400 shadow ${h.cls}`}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3 flex w-full max-w-md items-center gap-3 text-xs text-slate-400">
                <span className="shrink-0">Straighten ({transform.straightenDeg}°)</span>
                <input
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={transform.straightenDeg}
                  onChange={(e) =>
                    setTransform((t) => ({ ...t, straightenDeg: Number(e.target.value) }))
                  }
                  className="w-full accent-indigo-500"
                />
                {transform.straightenDeg !== 0 && (
                  <button
                    type="button"
                    onClick={() => setTransform((t) => ({ ...t, straightenDeg: 0 }))}
                    className="text-[11px] text-indigo-300 hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Right: Exact Coordinates, Output Preview & Export */}
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                  <Crop className="h-4 w-4 text-indigo-400" />
                  Crop &amp; Export Settings
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setTransform({ rotate90: 0, straightenDeg: 0, flipH: false, flipV: false });
                    setCrop(fitAspectCentered(image.width, image.height, activeAspectRatio));
                  }}
                  className="text-[11px] text-slate-400 hover:text-white"
                >
                  Reset Crop
                </button>
              </div>

              {/* Exact Pixel Coordinates */}
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: 'x', label: 'X (px)', val: crop.x },
                    { key: 'y', label: 'Y (px)', val: crop.y },
                    { key: 'width', label: 'Width (px)', val: crop.width },
                    { key: 'height', label: 'Height (px)', val: crop.height },
                  ] as Array<{ key: keyof CropRectPx; label: string; val: number }>
                ).map((field) => (
                  <label key={field.key} className="space-y-1 text-[11px] text-slate-400">
                    <span>{field.label}</span>
                    <input
                      type="number"
                      value={field.val}
                      onChange={(e) => updateCropField(field.key, Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </label>
                ))}
              </div>

              {/* Rounded corners (when not circle) */}
              {!circleMask && format !== 'jpeg' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Rounded Corners</span>
                    <span className="text-indigo-300">{borderRadiusPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={45}
                    step={1}
                    value={borderRadiusPct}
                    onChange={(e) => setBorderRadiusPct(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              {/* Output Scale */}
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Export Scale</span>
                  <span className="text-indigo-300">{Math.round(outputScale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={1}
                  step={0.05}
                  value={outputScale}
                  onChange={(e) => setOutputScale(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>

              {/* Output Format */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-400">Output Format</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['png', 'jpeg', 'webp'] as CropOutputFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={circleMask && fmt === 'jpeg'}
                      onClick={() => setFormat(fmt)}
                      className={`rounded-lg border py-1.5 text-xs font-semibold uppercase ${
                        format === fmt
                          ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                          : 'border-slate-800 bg-slate-950 text-slate-400 disabled:opacity-35'
                      }`}
                    >
                      {fmt === 'jpeg' ? 'JPG' : fmt}
                    </button>
                  ))}
                </div>
              </div>

              {format !== 'png' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Quality</span>
                    <span className="text-indigo-300">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              )}

              {/* Cropped Preview Box */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Cropped Preview</span>
                  {previewOut && (
                    <span className="font-mono text-emerald-300">
                      {previewOut.width}×{previewOut.height} · {formatBytes(previewOut.blob.size)}
                    </span>
                  )}
                </div>
                <div
                  style={CHECKERBOARD_STYLE}
                  className="flex h-36 items-center justify-center overflow-hidden rounded-xl border border-slate-800 p-2"
                >
                  {previewOut ? (
                    <img
                      src={previewOut.url}
                      alt="Cropped preview"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">Previewing...</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleDownload()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
              >
                <Download className="h-4 w-4" />
                Download Cropped {format === 'jpeg' ? 'JPG' : format.toUpperCase()}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
