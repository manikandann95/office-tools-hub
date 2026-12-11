import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { triggerBlobDownload } from '../../lib/pdfWorker';
import { DIAGRAM_TEMPLATES } from './diagramTemplates';
import {
  convertPlainStepsToMermaid,
  exportSvgStringToPngBlob,
  renderMermaidDiagram,
  type MermaidTheme,
} from './mermaidLoader';

type SurfaceMode = 'dark' | 'light' | 'transparent';

const THEMES: Array<{ id: MermaidTheme; label: string }> = [
  { id: 'dark', label: 'Dark' },
  { id: 'default', label: 'Default (Light)' },
  { id: 'forest', label: 'Forest' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'base', label: 'Base' },
];

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #1e293b 25%, transparent 25%), linear-gradient(-45deg, #1e293b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1e293b 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
  backgroundColor: '#0f172a',
};

export const TextToDiagram: React.FC = () => {
  const [code, setCode] = useState(DIAGRAM_TEMPLATES[0].code);
  const [activeTemplateId, setActiveTemplateId] = useState(DIAGRAM_TEMPLATES[0].id);
  const [theme, setTheme] = useState<MermaidTheme>('dark');
  const [surface, setSurface] = useState<SurfaceMode>('dark');

  // Optional Plain-English Steps Builder
  const [showPlainHelper, setShowPlainHelper] = useState(false);
  const [plainSteps, setPlainSteps] = useState(
    'Upload PDF -> Is Scanned? -> Yes: Run OCR\nIs Scanned? -> No: Read Text\nRun OCR -> Export DOCX\nRead Text -> Export DOCX'
  );
  const [flowDir, setFlowDir] = useState<'TD' | 'LR'>('TD');

  const [svgOutput, setSvgOutput] = useState<string>('');
  const [rendering, setRendering] = useState(false);
  const [syntaxError, setSyntaxError] = useState<string | null>(null);

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedSvg, setCopiedSvg] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  // Debounced live Mermaid rendering
  useEffect(() => {
    const trimmed = code.trim();
    if (!trimmed) {
      setSvgOutput('');
      setSyntaxError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setRendering(true);
      void renderMermaidDiagram(trimmed, theme)
        .then(({ svg }) => {
          if (cancelled) return;
          setSvgOutput(svg);
          setSyntaxError(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setSyntaxError(
            err instanceof Error ? err.message : 'Invalid Mermaid syntax.'
          );
        })
        .finally(() => {
          if (!cancelled) setRendering(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, theme]);

  // Keep surface aligned when switching between dark and light Mermaid themes
  const handleThemeChange = (nextTheme: MermaidTheme) => {
    setTheme(nextTheme);
    if (nextTheme === 'dark' && surface === 'light') setSurface('dark');
    if ((nextTheme === 'default' || nextTheme === 'forest' || nextTheme === 'neutral') && surface === 'dark') {
      setSurface('light');
    }
  };

  const handleSelectTemplate = (tplId: string) => {
    const found = DIAGRAM_TEMPLATES.find((t) => t.id === tplId);
    if (!found) return;
    setActiveTemplateId(tplId);
    setCode(found.code);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleGenerateFromPlainSteps = () => {
    const generated = convertPlainStepsToMermaid(plainSteps, flowDir);
    if (generated) {
      setCode(generated);
      setActiveTemplateId('custom');
      setShowPlainHelper(false);
    }
  };

  const handleDownloadSvg = () => {
    if (!svgOutput) return;
    const blob = new Blob([svgOutput], { type: 'image/svg+xml;charset=utf-8' });
    triggerBlobDownload(blob, `diagram-${activeTemplateId || 'mermaid'}.svg`);
  };

  const handleDownloadPng = async () => {
    if (!svgOutput) return;
    try {
      const bg =
        surface === 'transparent' ? null : surface === 'light' ? '#ffffff' : '#0f172a';
      const blob = await exportSvgStringToPngBlob(svgOutput, 2.5, bg);
      triggerBlobDownload(blob, `diagram-${activeTemplateId || 'mermaid'}.png`);
    } catch (err) {
      setSyntaxError(err instanceof Error ? err.message : 'PNG export failed.');
    }
  };

  const handleCopySvg = async () => {
    if (!svgOutput) return;
    await navigator.clipboard.writeText(svgOutput);
    setCopiedSvg(true);
    setTimeout(() => setCopiedSvg(false), 1800);
  };

  const handleCopyCode = async () => {
    if (!code) return;
    await navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const onPanStart = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const onPanMove = (e: React.PointerEvent) => {
    if (!panDragRef.current) return;
    setPan({
      x: panDragRef.current.origX + (e.clientX - panDragRef.current.startX),
      y: panDragRef.current.origY + (e.clientY - panDragRef.current.startY),
    });
  };

  const onPanEnd = (e: React.PointerEvent) => {
    if (!panDragRef.current) return;
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    }
    panDragRef.current = null;
  };

  const previewSurfaceStyle: React.CSSProperties =
    surface === 'transparent'
      ? CHECKERBOARD_STYLE
      : surface === 'light'
        ? { backgroundColor: '#ffffff' }
        : { backgroundColor: '#020617' };

  return (
    <div className="space-y-4">
      {/* Top Bar: Templates, Theme, Plain-Text Helper, Export */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Diagram Templates */}
          <div className="flex flex-wrap items-center gap-1.5">
            {DIAGRAM_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  activeTemplateId === tpl.id
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowPlainHelper((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              showPlainHelper
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            Plain Steps → Flowchart
          </button>
        </div>

        {/* Optional Plain Steps Builder */}
        {showPlainHelper && (
          <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-slate-950/80 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-amber-200">
                Write simple arrows (<code>A -&gt; B</code>, <code>Valid? -&gt; Yes: Save</code>) or
                one step per line:
              </span>
              <div className="flex items-center gap-1.5">
                {(['TD', 'LR'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setFlowDir(dir)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      flowDir === dir
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400'
                    }`}
                  >
                    {dir === 'TD' ? 'Top → Down' : 'Left → Right'}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              value={plainSteps}
              onChange={(e) => setPlainSteps(e.target.value)}
              rows={4}
              className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2.5 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleGenerateFromPlainSteps}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generate Mermaid Code
              </button>
            </div>
          </div>
        )}

        {/* Controls Row: Theme, Background, Export */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-2 text-slate-400">
              <span>Theme:</span>
              <select
                value={theme}
                onChange={(e) => handleThemeChange(e.target.value as MermaidTheme)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5">
              {(['dark', 'light', 'transparent'] as SurfaceMode[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSurface(s)}
                  className={`rounded-md px-2 py-1 text-[11px] capitalize ${
                    surface === s
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!svgOutput}
              onClick={() => void handleCopySvg()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              {copiedSvg ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedSvg ? 'Copied SVG' : 'Copy SVG'}
            </button>
            <button
              type="button"
              disabled={!svgOutput}
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              SVG
            </button>
            <button
              type="button"
              disabled={!svgOutput}
              onClick={() => void handleDownloadPng()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              PNG (HD)
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Editor + Live Preview */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Mermaid Code Editor */}
        <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Mermaid Diagram Code
            </span>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
            >
              {copiedCode ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copiedCode ? 'Copied' : 'Copy Code'}
            </button>
          </div>

          <textarea
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setActiveTemplateId('custom');
            }}
            spellCheck={false}
            rows={18}
            placeholder="Write Mermaid syntax (e.g. flowchart TD)..."
            className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />

          {syntaxError && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/50 px-3 py-2.5 text-[11px] text-rose-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span className="break-words">{syntaxError}</span>
            </div>
          )}
        </div>

        {/* Right: Interactive Pan/Zoom Live Preview */}
        <div
          className={`flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 ${
            isFullscreen ? 'fixed inset-4 z-50 bg-slate-950 shadow-2xl' : 'lg:col-span-7'
          }`}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Live Diagram Preview {rendering ? '· Rendering...' : ''}
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.15).toFixed(2)))}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:border-slate-600"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-12 text-center font-mono text-[11px] text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, +(z + 0.15).toFixed(2)))}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:border-slate-600"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:border-slate-600"
                title="Reset View"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen((f) => !f)}
                className="ml-1 rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:border-slate-600"
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Preview'}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div
            style={previewSurfaceStyle}
            onPointerDown={onPanStart}
            onPointerMove={onPanMove}
            onPointerUp={onPanEnd}
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.1 : -0.1;
                setZoom((z) => Math.min(3, Math.max(0.3, +(z + delta).toFixed(2))));
              }
            }}
            className="relative flex min-h-[440px] flex-1 cursor-grab items-center justify-center overflow-hidden rounded-xl border border-slate-800 active:cursor-grabbing"
          >
            {svgOutput ? (
              <div
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'center center',
                }}
                className="pointer-events-none select-none transition-transform duration-75"
                dangerouslySetInnerHTML={{ __html: svgOutput }}
              />
            ) : (
              <span className="text-xs text-slate-500">
                {rendering ? 'Loading Mermaid.js...' : 'Diagram preview will appear here'}
              </span>
            )}
          </div>

          <p className="mt-2 text-[11px] text-slate-500">
            Drag to pan · Ctrl + Scroll (or buttons) to zoom · Powered client-side by Mermaid.js
          </p>
        </div>
      </div>
    </div>
  );
};
