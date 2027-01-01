import React, { useRef, useState } from 'react';
import { Check, Eraser, PenTool, X } from 'lucide-react';

interface SignaturePadModalProps {
  onClose: () => void;
  onConfirm: (result: {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
    saveToLibrary: boolean;
  }) => void;
}

const PEN_COLORS = [
  { label: 'Ink Blue', color: '#1d4ed8' },
  { label: 'Jet Black', color: '#0f172a' },
  { label: 'Crimson', color: '#b91c1c' },
];

export const SignaturePadModal: React.FC<SignaturePadModalProps> = ({
  onClose,
  onConfirm,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  const [penColor, setPenColor] = useState('#1d4ed8');
  const [lineWidth, setLineWidth] = useState(3);
  const [label, setLabel] = useState('My Signature');
  const [saveToLibrary, setSaveToLibrary] = useState(true);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const getLocalPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getLocalPoint(e);
    lastPtRef.current = pt;
    setDrawing(true);
    setHasInk(true);

    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = penColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing || !lastPtRef.current) return;
    const pt = getLocalPoint(e);
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.strokeStyle = penColor;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    setDrawing(false);
    lastPtRef.current = null;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      setHasInk(false);
    }
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasInk) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Trim transparent margins tightly so signature fits cleanly on form lines
    const { width, height } = canvas;
    const imgData = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (imgData[(y * width + x) * 4 + 3] > 5) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    const pad = 10;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + pad * 2 + 1);
    const sh = Math.min(height - sy, maxY - minY + pad * 2 + 1);

    const out = document.createElement('canvas');
    out.width = Math.max(40, sw);
    out.height = Math.max(24, sh);
    const octx = out.getContext('2d');
    if (octx) {
      octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
    }

    onConfirm({
      name: label.trim() || 'Signature',
      dataUrl: out.toDataURL('image/png'),
      width: out.width,
      height: out.height,
      saveToLibrary,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <PenTool className="h-4 w-4 text-indigo-400" />
            Draw Signature (Transparent PNG)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Ink:</span>
            {PEN_COLORS.map((p) => (
              <button
                key={p.color}
                type="button"
                title={p.label}
                onClick={() => setPenColor(p.color)}
                className={`h-6 w-6 rounded-full border-2 transition ${
                  penColor === p.color ? 'border-white scale-110' : 'border-slate-600'
                }`}
                style={{ backgroundColor: p.color }}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400">Stroke:</span>
            <input
              type="range"
              min={2}
              max={7}
              step={1}
              value={lineWidth}
              onChange={(e) => setLineWidth(Number(e.target.value))}
              className="w-24 accent-indigo-500"
            />
          </div>

          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
          >
            <Eraser className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-700 bg-white">
          <canvas
            ref={canvasRef}
            width={640}
            height={220}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="h-48 w-full cursor-crosshair touch-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Signature label"
              className="w-36 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={saveToLibrary}
                onChange={(e) => setSaveToLibrary(e.target.checked)}
                className="rounded border-slate-600 bg-slate-950 text-indigo-500"
              />
              Save in browser for reuse
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!hasInk}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              Place on Page
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
