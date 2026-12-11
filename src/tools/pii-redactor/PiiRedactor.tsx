import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Highlighter,
  Image as ImageIcon,
  ScanSearch,
  ShieldAlert,
  SunMedium,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  applyTextRedactions,
  detectPiiMatches,
  PII_CATEGORY_LABELS,
  type PiiCategory,
} from './piiDetector';
import {
  detectPiiInDigitalPdfPage,
  detectPiiWithOcrOnPage,
  exportRedactedDocument,
  loadImageForRedaction,
  loadPdfForRedaction,
  renderRedactedPreviewDataUrl,
  type LoadedVisualDocument,
  type RedactionBox,
  type RedactionFillStyle,
} from './pdfVisualRedactor';

type RedactorTab = 'visual' | 'text';

const ALL_CATEGORIES: PiiCategory[] = [
  'email',
  'phone',
  'card',
  'ssn',
  'aadhaar',
  'pan',
  'ipv4',
  'token',
  'custom',
];

const SAMPLE_TEXT = `Hi Team,
Please send the invoice to billing@acmecorp.com or call +1 (415) 555-0198.
Customer Card: 4532-1234-5678-9012 | SSN: 123-45-6789 | Server IP: 192.168.10.42
PAN: ABCDE1234F | Token: sk-live-demo9876543210abcdef`;

interface DragRect {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

export const PiiRedactor: React.FC = () => {
  const [tab, setTab] = useState<RedactorTab>('visual');
  const [enabledCategories, setEnabledCategories] = useState<Set<PiiCategory>>(
    () => new Set(ALL_CATEGORIES)
  );
  const [customTermsInput, setCustomTermsInput] = useState('');

  // Visual PDF / Image State
  const [visualDoc, setVisualDoc] = useState<LoadedVisualDocument | null>(null);
  const [activePage, setActivePage] = useState(1);
  const [boxes, setBoxes] = useState<RedactionBox[]>([]);
  const [fillStyle, setFillStyle] = useState<RedactionFillStyle>('black');
  const [boostContrast, setBoostContrast] = useState(false);
  const [isConfirmPreview, setIsConfirmPreview] = useState(false);
  const [confirmPreviewUrl, setConfirmPreviewUrl] = useState<string | null>(null);

  const [dragRect, setDragRect] = useState<DragRect | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Plain Text Mode State
  const [plainInput, setPlainInput] = useState(SAMPLE_TEXT);
  const [maskStyle, setMaskStyle] = useState<'label' | 'blocks' | 'stars'>('label');
  const [disabledMatchKeys, setDisabledMatchKeys] = useState<Set<string>>(new Set());
  const [copiedText, setCopiedText] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const customTerms = useMemo(
    () =>
      customTermsInput
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length >= 2),
    [customTermsInput]
  );

  const currentPageData = useMemo(
    () => visualDoc?.pages.find((p) => p.pageNumber === activePage) ?? null,
    [activePage, visualDoc]
  );

  const currentPageBoxes = useMemo(
    () => boxes.filter((b) => b.pageNumber === activePage),
    [activePage, boxes]
  );

  // Re-render flattened confirmation preview whenever user enters confirm mode or edits boxes
  useEffect(() => {
    if (!isConfirmPreview || !currentPageData) {
      setConfirmPreviewUrl(null);
      return;
    }

    let cancelled = false;
    void renderRedactedPreviewDataUrl(currentPageData, currentPageBoxes, fillStyle).then(
      (url) => {
        if (!cancelled) setConfirmPreviewUrl(url);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [currentPageBoxes, currentPageData, fillStyle, isConfirmPreview]);

  const toggleCategory = (cat: PiiCategory) => {
    setEnabledCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const handleLoadVisualFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
      const isImage =
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|bmp)$/i.test(lower);

      if (!isPdf && !isImage) {
        setErrorMsg('Please upload a PDF (.pdf) or an Image (.png, .jpg, .webp).');
        return;
      }

      setErrorMsg(null);
      setIsConfirmPreview(false);
      setBoxes([]);
      setActivePage(1);
      setStatusMsg(`Loading ${file.name}...`);

      try {
        const doc = isPdf
          ? await loadPdfForRedaction(file, (cur, tot) =>
              setStatusMsg(`Rendering page ${cur}/${tot}...`)
            )
          : await loadImageForRedaction(file);

        setVisualDoc(doc);

        // Automatically detect PII on digital PDF pages immediately
        if (doc.kind === 'pdf' && doc.pdfBytes) {
          const digitalBoxes: RedactionBox[] = [];
          for (const page of doc.pages) {
            if (page.hasSelectableText) {
              setStatusMsg(`Scanning Page ${page.pageNumber} for PII...`);
              const found = await detectPiiInDigitalPdfPage(
                doc.pdfBytes,
                page.pageNumber,
                enabledCategories,
                customTerms
              );
              digitalBoxes.push(...found);
            }
          }
          if (digitalBoxes.length > 0) {
            setBoxes(digitalBoxes);
          }
        }
      } catch (err) {
        console.error(err);
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load file.');
      } finally {
        setStatusMsg(null);
      }
    },
    [customTerms, enabledCategories]
  );

  const handleRunAutoScanCurrentPage = async () => {
    if (!visualDoc || !currentPageData) return;
    setErrorMsg(null);
    setIsConfirmPreview(false);

    try {
      let found: RedactionBox[] = [];
      if (visualDoc.kind === 'pdf' && visualDoc.pdfBytes && currentPageData.hasSelectableText) {
        setStatusMsg(`Scanning digital PDF text on Page ${activePage}...`);
        found = await detectPiiInDigitalPdfPage(
          visualDoc.pdfBytes,
          activePage,
          enabledCategories,
          customTerms
        );
      } else {
        setStatusMsg(`Running OCR scan on Page ${activePage}...`);
        setOcrProgress(0);
        found = await detectPiiWithOcrOnPage(
          visualDoc,
          activePage,
          enabledCategories,
          customTerms,
          'eng',
          (st, prog) => {
            setStatusMsg(`OCR Page ${activePage}: ${st}`);
            setOcrProgress(Math.round(prog * 100));
          }
        );
      }

      // Keep manual boxes, replace previous auto boxes on this page
      setBoxes((prev) => [
        ...prev.filter((b) => b.pageNumber !== activePage || b.source === 'manual'),
        ...found,
      ]);

      if (found.length === 0) {
        setStatusMsg(
          'No automatic PII matches found on this page. Drag directly on the preview to highlight areas manually.'
        );
        setTimeout(() => setStatusMsg(null), 4000);
      } else {
        setStatusMsg(null);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : 'Auto-scan failed.');
      setStatusMsg(null);
    } finally {
      setOcrProgress(null);
    }
  };

  // Interactive Highlight Drawing Handlers
  const getNormalizedPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isConfirmPreview || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-box-action]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setDragRect({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRect) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setDragRect((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRect) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const x = Math.min(dragRect.startX, dragRect.curX);
    const y = Math.min(dragRect.startY, dragRect.curY);
    const width = Math.abs(dragRect.curX - dragRect.startX);
    const height = Math.abs(dragRect.curY - dragRect.startY);
    setDragRect(null);

    // Ignore accidental tiny clicks (< 0.8% of canvas)
    if (width < 0.008 || height < 0.008) return;

    const manualCount =
      boxes.filter((b) => b.pageNumber === activePage && b.source === 'manual').length + 1;

    setBoxes((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        pageNumber: activePage,
        x,
        y,
        width,
        height,
        label: `Manual Highlight #${manualCount}`,
        category: 'manual',
        source: 'manual',
        enabled: true,
      },
    ]);
  };

  const toggleBox = (id: string) => {
    setBoxes((prev) => prev.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b)));
  };

  const deleteBox = (id: string) => {
    setBoxes((prev) => prev.filter((b) => b.id !== id));
  };

  const handleExportVisual = async () => {
    if (!visualDoc) return;
    const enabledCount = boxes.filter((b) => b.enabled).length;
    if (enabledCount === 0) {
      setErrorMsg('Add or enable at least one redaction box before exporting.');
      return;
    }

    setExporting(true);
    setErrorMsg(null);
    setStatusMsg('Applying permanent redactions...');
    try {
      await exportRedactedDocument(visualDoc, boxes, fillStyle, (cur, tot) => {
        setStatusMsg(`Redacting & exporting page ${cur}/${tot}...`);
      });
    } catch (err) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
      setStatusMsg(null);
    }
  };

  // Plain Text Mode Logic
  const plainMatches = useMemo(
    () => detectPiiMatches(plainInput, enabledCategories, customTerms),
    [customTerms, enabledCategories, plainInput]
  );

  const activePlainMatches = useMemo(
    () => plainMatches.filter((m) => !disabledMatchKeys.has(`${m.start}-${m.end}`)),
    [disabledMatchKeys, plainMatches]
  );

  const redactedPlainOutput = useMemo(
    () => applyTextRedactions(plainInput, activePlainMatches, maskStyle),
    [activePlainMatches, maskStyle, plainInput]
  );

  const handleCopyPlain = async () => {
    await navigator.clipboard.writeText(redactedPlainOutput);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 1800);
  };

  const enabledTotalCount = boxes.filter((b) => b.enabled).length;
  const isBusy = Boolean(exporting || ocrProgress !== null);

  return (
    <div className="space-y-5">
      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('visual')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === 'visual'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Highlighter className="h-4 w-4" />
            PDF / Scanned PDF / Image (Draw &amp; Confirm)
          </button>
          <button
            type="button"
            onClick={() => setTab('text')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === 'text'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <FileText className="h-4 w-4" />
            Plain Text Redactor
          </button>
        </div>

        <span className="text-[11px] text-emerald-300">
          Permanent pixel-level redaction · Nothing leaves your browser
        </span>
      </div>

      {/* Category & Custom Keywords Bar */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-slate-400">Auto-Detect Rules:</span>
          {ALL_CATEGORIES.map((cat) => {
            const active = enabledCategories.has(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggleCategory(cat)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'border-indigo-400/60 bg-indigo-500/15 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-500'
                }`}
              >
                {PII_CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={customTermsInput}
            onChange={(e) => setCustomTermsInput(e.target.value)}
            placeholder="Custom names / IDs to auto-find (comma-separated, e.g. John Doe, EMP-9021)"
            className="min-w-[260px] flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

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

      {tab === 'visual' ? (
        <div
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setIsDraggingFiles(true);
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setIsDraggingFiles(false);
          }}
          onDrop={(e) => {
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              e.preventDefault();
              setIsDraggingFiles(false);
              void handleLoadVisualFile(e.dataTransfer.files[0]);
            }
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleLoadVisualFile(f);
              e.target.value = '';
            }}
            className="hidden"
          />

          {!visualDoc ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition ${
                isDraggingFiles
                  ? 'border-indigo-400 bg-indigo-500/10'
                  : 'border-slate-700 bg-slate-900/50 hover:border-indigo-500/60 hover:bg-slate-900/80'
              }`}
            >
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
                <Upload className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-semibold text-slate-100">
                Drop a PDF (digital or scanned) or Image to Redact
              </h2>
              <p className="mt-1.5 max-w-lg text-sm text-slate-400">
                Auto-detects PII via PDF text or OCR—and lets you{' '}
                <strong>drag directly on the document preview</strong> to highlight any missed
                names, signatures, or sensitive areas before confirming export.
              </p>
              <button
                type="button"
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
              >
                <ImageIcon className="h-4 w-4" />
                Choose PDF or Image
              </button>
              {statusMsg && (
                <p className="mt-4 text-sm font-medium text-indigo-300">{statusMsg}</p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Visual Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRunAutoScanCurrentPage()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                  >
                    <ScanSearch className="h-3.5 w-3.5" />
                    {currentPageData?.hasSelectableText
                      ? `Auto-Detect PII (Page ${activePage})`
                      : `Auto-Scan PII with OCR (Page ${activePage})`}
                  </button>

                  <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                    {(['black', 'slate', 'pixelate'] as RedactionFillStyle[]).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() => setFillStyle(style)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize ${
                          fillStyle === style
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {style}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setBoostContrast((v) => !v)}
                    title="Boost contrast on faint/low-quality scans in preview"
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      boostContrast
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <SunMedium className="h-3.5 w-3.5" />
                    Boost Scan Contrast
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsConfirmPreview((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      isConfirmPreview
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {isConfirmPreview ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        Back to Highlight Editor
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        Preview Redacted Output
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Change File
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || enabledTotalCount === 0}
                    onClick={() => void handleExportVisual()}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exporting
                      ? 'Exporting...'
                      : `Confirm & Download Redacted ${
                          visualDoc.kind === 'pdf' ? 'PDF' : 'PNG'
                        } (${enabledTotalCount})`}
                  </button>
                </div>
              </div>

              {/* Status / OCR Progress */}
              {statusMsg && (
                <div className="space-y-1.5 rounded-xl border border-indigo-500/30 bg-indigo-950/40 px-4 py-2.5 text-xs text-indigo-200">
                  <div className="flex items-center justify-between">
                    <span>{statusMsg}</span>
                    {ocrProgress !== null && <span>{ocrProgress}%</span>}
                  </div>
                  {ocrProgress !== null && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
                      <div
                        className="h-full bg-indigo-500 transition-all"
                        style={{ width: `${Math.max(5, ocrProgress)}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Workspace: Interactive Document Canvas + Redaction List */}
              <div className="grid gap-5 lg:grid-cols-12">
                {/* Left: Document Preview & Interactive Draw Area */}
                <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-8">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-slate-300">
                      {isConfirmPreview ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                          <CheckCircle2 className="h-4 w-4" />
                          Confirmation Preview — verify all sensitive info is covered before
                          downloading.
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-200">
                          <Highlighter className="h-4 w-4" />
                          Click and drag anywhere on the page to highlight extra PII manually.
                        </span>
                      )}
                    </div>

                    {visualDoc.pageCount > 1 && (
                      <div className="flex items-center gap-1">
                        {visualDoc.pages.map((p) => {
                          const pageBoxCount = boxes.filter(
                            (b) => b.pageNumber === p.pageNumber && b.enabled
                          ).length;
                          return (
                            <button
                              key={p.pageNumber}
                              type="button"
                              onClick={() => setActivePage(p.pageNumber)}
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                activePage === p.pageNumber
                                  ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                              }`}
                            >
                              P.{p.pageNumber}
                              {pageBoxCount > 0 ? ` (${pageBoxCount})` : ''}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {currentPageData && (
                    <div className="flex justify-center overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3">
                      <div
                        ref={stageRef}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        className={`relative inline-block select-none ${
                          isConfirmPreview ? 'cursor-default' : 'cursor-crosshair'
                        }`}
                      >
                        <img
                          src={
                            isConfirmPreview && confirmPreviewUrl
                              ? confirmPreviewUrl
                              : currentPageData.previewUrl
                          }
                          alt={`Page ${activePage} preview`}
                          draggable={false}
                          style={
                            boostContrast
                              ? { filter: 'grayscale(1) contrast(1.55) brightness(0.96)' }
                              : undefined
                          }
                          className="block max-h-[72vh] w-auto max-w-full rounded shadow-xl"
                        />

                        {/* Interactive Redaction Overlays (Edit Mode) */}
                        {!isConfirmPreview &&
                          currentPageBoxes.map((box) => (
                            <div
                              key={box.id}
                              style={{
                                left: `${box.x * 100}%`,
                                top: `${box.y * 100}%`,
                                width: `${box.width * 100}%`,
                                height: `${box.height * 100}%`,
                              }}
                              title={box.label}
                              className={`group absolute border-2 transition ${
                                box.enabled
                                  ? box.source === 'manual'
                                    ? 'border-amber-400 bg-amber-500/35'
                                    : 'border-rose-400 bg-rose-500/35'
                                  : 'border-dashed border-slate-400/60 bg-slate-500/10 opacity-50'
                              }`}
                            >
                              <button
                                type="button"
                                data-box-action="delete"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteBox(box.id);
                                }}
                                title="Remove highlight"
                                className="absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white shadow group-hover:flex"
                              >
                                ×
                              </button>
                            </div>
                          ))}

                        {/* Active Drag Highlight Box */}
                        {!isConfirmPreview && dragRect && (
                          <div
                            style={{
                              left: `${Math.min(dragRect.startX, dragRect.curX) * 100}%`,
                              top: `${Math.min(dragRect.startY, dragRect.curY) * 100}%`,
                              width: `${Math.abs(dragRect.curX - dragRect.startX) * 100}%`,
                              height: `${Math.abs(dragRect.curY - dragRect.startY) * 100}%`,
                            }}
                            className="pointer-events-none absolute border-2 border-amber-300 bg-amber-400/30"
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {visualDoc.kind === 'pdf' && (
                    <p className="text-[11px] text-slate-400">
                      Security note: Exported PDFs are rasterized at 2.0× and permanently flattened
                      so hidden text underneath redaction boxes cannot be copied or recovered.
                    </p>
                  )}
                </div>

                {/* Right: Detected & Manual Highlights List */}
                <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Redaction Queue (Page {activePage})
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        {currentPageBoxes.filter((b) => b.enabled).length} active on this page ·{' '}
                        {enabledTotalCount} total
                      </p>
                    </div>
                    {currentPageBoxes.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setBoxes((prev) => prev.filter((b) => b.pageNumber !== activePage))
                        }
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                      >
                        Clear Page
                      </button>
                    )}
                  </div>

                  {currentPageBoxes.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-xs text-slate-500">
                      <ShieldAlert className="mb-2 h-7 w-7 text-slate-600" />
                      <p className="max-w-xs">
                        No redaction boxes on Page {activePage} yet. Run{' '}
                        <strong>Auto-Detect / OCR</strong> or drag directly on the preview to draw
                        highlights.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 max-h-[520px] flex-1 space-y-2 overflow-y-auto pr-1">
                      {currentPageBoxes.map((box) => (
                        <div
                          key={box.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                            box.enabled
                              ? 'border-slate-700 bg-slate-950/90 text-slate-200'
                              : 'border-slate-800/60 bg-slate-950/30 text-slate-500'
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={box.enabled}
                              onChange={() => toggleBox(box.id)}
                              className="h-3.5 w-3.5 shrink-0 accent-indigo-500"
                            />
                            <div className="min-w-0">
                              <div className="truncate font-medium">{box.label}</div>
                              <div className="text-[10px] text-slate-500">
                                {box.source === 'manual'
                                  ? 'Manual highlight'
                                  : box.source === 'auto-ocr'
                                    ? 'Detected via OCR'
                                    : 'Detected via PDF text'}
                              </div>
                            </div>
                          </label>
                          <button
                            type="button"
                            onClick={() => deleteBox(box.id)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                            title="Delete highlight"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Plain Text Redactor Tab */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-400">Mask Style:</span>
              {(['label', 'blocks', 'stars'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setMaskStyle(st)}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium ${
                    maskStyle === st
                      ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  {st === 'label' ? '[REDACTED:TYPE]' : st === 'blocks' ? '██████' : '******'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-emerald-300">
                {activePlainMatches.length} of {plainMatches.length} detected items redacted
              </span>
              <button
                type="button"
                onClick={() => void handleCopyPlain()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {copiedText ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedText ? 'Copied Redacted Text' : 'Copy Redacted Text'}
              </button>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Source Text
                </span>
                <button
                  type="button"
                  onClick={() => setPlainInput(SAMPLE_TEXT)}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300"
                >
                  Sample
                </button>
              </div>
              <textarea
                value={plainInput}
                onChange={(e) => {
                  setPlainInput(e.target.value);
                  setDisabledMatchKeys(new Set());
                }}
                rows={11}
                placeholder="Paste emails, logs, or documents containing sensitive PII..."
                className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Redacted Output Preview
                </span>
              </div>
              <textarea
                readOnly
                value={redactedPlainOutput}
                rows={11}
                className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs leading-relaxed text-emerald-200 focus:outline-none"
              />
            </div>
          </div>

          {plainMatches.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-2 text-xs font-semibold text-slate-300">
                Detected PII Items (uncheck any item to keep it unredacted):
              </div>
              <div className="flex flex-wrap gap-2">
                {plainMatches.map((m) => {
                  const key = `${m.start}-${m.end}`;
                  const enabled = !disabledMatchKeys.has(key);
                  return (
                    <label
                      key={key}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                        enabled
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                          : 'border-slate-800 bg-slate-950 text-slate-500 line-through'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => {
                          setDisabledMatchKeys((prev) => {
                            const next = new Set(prev);
                            if (next.has(key)) next.delete(key);
                            else next.add(key);
                            return next;
                          });
                        }}
                        className="h-3.5 w-3.5 accent-rose-500"
                      />
                      <span className="font-semibold">{m.label}:</span>
                      <span>{m.value}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
