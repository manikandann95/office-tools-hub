import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileText,
  FileType2,
  Image as ImageIcon,
  RotateCcw,
  ScanText,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { OCR_LANGUAGES } from '../../lib/ocrEngine';
import { type OcrCorrection } from '../../lib/ocrSpellCorrector';
import { parsePageRangeInput, triggerBlobDownload } from '../../lib/pdfWorker';
import {
  DocxConversionMode,
  generateDocxFromPdf,
  inspectPdfForDocx,
  PdfInspectionResult,
  runOcrOnPdfPages,
} from './pdfToDocxEngine';

export const PdfToDocx: React.FC = () => {
  const [inspection, setInspection] = useState<PdfInspectionResult | null>(null);
  const [mode, setMode] = useState<DocxConversionMode>('editable-text');
  const [ocrLang, setOcrLang] = useState<string>('eng');
  const [autoCorrectOcr, setAutoCorrectOcr] = useState(true);
  const [keepWordsInput, setKeepWordsInput] = useState('');
  const [preserveStyling, setPreserveStyling] = useState(true);
  const [includePageBreaks, setIncludePageBreaks] = useState(true);
  const [visualDpiScale, setVisualDpiScale] = useState<number>(1.8);
  const [rangeMode, setRangeMode] = useState<'all' | 'custom'>('all');
  const [customRange, setCustomRange] = useState('');
  const [outputName, setOutputName] = useState('converted-document');

  const [activePreviewPage, setActivePreviewPage] = useState<number>(1);
  const [editedTextByKey, setEditedTextByKey] = useState<Map<string, string>>(new Map());

  const [isDragging, setIsDragging] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{
    pageIndex: number;
    totalPages: number;
    status: string;
    progress: number;
  } | null>(null);
  const [converting, setConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Please select a valid PDF (.pdf) file.');
      return;
    }

    setErrorMsg(null);
    setOcrProgress(null);
    setLoadingMsg(`Inspecting ${file.name}...`);

    try {
      const result = await inspectPdfForDocx(file, (cur, tot) => {
        setLoadingMsg(`Analyzing ${file.name}: page ${cur}/${tot}...`);
      });

      setInspection(result);
      setEditedTextByKey(new Map());
      setActivePreviewPage(1);
      setRangeMode('all');
      setCustomRange(`1-${result.pageCount}`);
      setOutputName(file.name.replace(/\.pdf$/i, ''));
      setMode(result.isLikelyScanned ? 'ocr-text' : 'editable-text');
    } catch (err) {
      console.error(err);
      setErrorMsg(
        err instanceof Error
          ? `Could not read PDF: ${err.message}`
          : 'Could not read PDF. Encrypted or corrupted PDFs may not be supported.'
      );
    } finally {
      setLoadingMsg(null);
    }
  }, []);

  const selectedPageNumbers = useMemo(() => {
    if (!inspection) return [];
    if (rangeMode === 'all') {
      return Array.from({ length: inspection.pageCount }, (_, i) => i + 1);
    }
    const zeroBased = parsePageRangeInput(customRange, inspection.pageCount);
    return zeroBased.map((i) => i + 1);
  }, [customRange, inspection, rangeMode]);

  const activePageData = useMemo(() => {
    if (!inspection) return null;
    return (
      inspection.pages.find((p) => p.pageNumber === activePreviewPage) ??
      inspection.pages[0] ??
      null
    );
  }, [activePreviewPage, inspection]);

  const previewKey = (pageNumber: number, targetMode: DocxConversionMode) =>
    `${targetMode === 'ocr-text' ? 'ocr' : 'native'}-${pageNumber}`;

  const currentEditorText = useMemo(() => {
    if (!activePageData) return '';
    const key = previewKey(activePageData.pageNumber, mode);
    const edited = editedTextByKey.get(key);
    if (edited !== undefined) return edited;
    return mode === 'ocr-text'
      ? (activePageData.ocrPlainText ?? '')
      : activePageData.plainText;
  }, [activePageData, editedTextByKey, mode]);

  const missingOcrPages = useMemo(() => {
    if (!inspection) return [];
    return selectedPageNumbers.filter((num) => {
      const page = inspection.pages.find((p) => p.pageNumber === num);
      return !page || page.ocrPlainText === undefined;
    });
  }, [inspection, selectedPageNumbers]);

  const handleRunOcr = useCallback(
    async (pagesToScan: number[]): Promise<PdfInspectionResult | null> => {
      if (!inspection || pagesToScan.length === 0) return inspection;
      setErrorMsg(null);
      setOcrProgress({
        pageIndex: 1,
        totalPages: pagesToScan.length,
        status: 'Initializing OCR engine...',
        progress: 0,
      });

      try {
        const ignoreList = keepWordsInput
          .split(',')
          .map((w) => w.trim())
          .filter(Boolean);
        const updatedPages = await runOcrOnPdfPages(
          inspection,
          pagesToScan,
          ocrLang,
          autoCorrectOcr,
          ignoreList,
          (info) => setOcrProgress(info)
        );
        const updatedInspection: PdfInspectionResult = {
          ...inspection,
          pages: updatedPages,
        };
        setInspection(updatedInspection);
        return updatedInspection;
      } catch (err) {
        console.error(err);
        setErrorMsg(
          err instanceof Error
            ? `OCR failed: ${err.message}`
            : 'OCR failed. Make sure your browser can fetch Tesseract language data.'
        );
        return null;
      } finally {
        setOcrProgress(null);
      }
    },
    [autoCorrectOcr, inspection, keepWordsInput, ocrLang]
  );

  const handleRevertCorrection = (pageNumber: number, corr: OcrCorrection) => {
    const key = previewKey(pageNumber, 'ocr-text');
    const baseText =
      editedTextByKey.get(key) ??
      inspection?.pages.find((p) => p.pageNumber === pageNumber)?.ocrPlainText ??
      '';
    if (!baseText) return;
    const escaped = corr.corrected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const reverted = baseText.replace(new RegExp(`\\b${escaped}\\b`, 'g'), corr.original);
    handleEditPageText(pageNumber, reverted);
  };

  const handleEditPageText = (pageNumber: number, value: string) => {
    const key = previewKey(pageNumber, mode);
    setEditedTextByKey((prev) => {
      const next = new Map(prev);
      next.set(key, value);
      return next;
    });
  };

  const handleResetPageText = (pageNumber: number) => {
    const key = previewKey(pageNumber, mode);
    setEditedTextByKey((prev) => {
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  };

  const handleConvert = async () => {
    if (!inspection) return;
    if (selectedPageNumbers.length === 0) {
      setErrorMsg('Please enter a valid page range (e.g. 1-3, 5).');
      return;
    }

    setConverting(true);
    setErrorMsg(null);

    try {
      let currentInspection: PdfInspectionResult | null = inspection;

      // Automatically run OCR on any selected pages that haven't been OCR-scanned yet.
      if (mode === 'ocr-text' && missingOcrPages.length > 0) {
        currentInspection = await handleRunOcr(missingOcrPages);
        if (!currentInspection) return;
      }

      setLoadingMsg('Generating Word (.docx) document...');

      const editedForMode = new Map<number, string>();
      const prefix = mode === 'ocr-text' ? 'ocr-' : 'native-';
      for (const [k, val] of editedTextByKey.entries()) {
        if (k.startsWith(prefix)) {
          const pageNum = Number.parseInt(k.slice(prefix.length), 10);
          if (Number.isFinite(pageNum)) editedForMode.set(pageNum, val);
        }
      }

      const blob = await generateDocxFromPdf(currentInspection, {
        mode,
        selectedPageNumbers,
        preserveStyling,
        includePageBreaks,
        visualDpiScale,
        editedTextsByPage: editedForMode,
        onProgress: (cur, tot) => {
          setLoadingMsg(`Building DOCX: page ${cur}/${tot}...`);
        },
      });

      const cleanBase = (outputName.trim() || 'converted-document').replace(/\.docx$/i, '');
      triggerBlobDownload(blob, `${cleanBase}.docx`);
    } catch (err) {
      console.error(err);
      setErrorMsg(
        err instanceof Error ? `Conversion failed: ${err.message}` : 'Failed to build .docx file.'
      );
    } finally {
      setConverting(false);
      setLoadingMsg(null);
    }
  };

  const handleResetAll = () => {
    setInspection(null);
    setEditedTextByKey(new Map());
    setErrorMsg(null);
    setLoadingMsg(null);
    setOcrProgress(null);
  };

  const isBusy = converting || ocrProgress !== null;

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
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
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

      {!inspection ? (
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
          <h2 className="text-lg font-semibold text-slate-100">Drop a PDF to convert to DOCX</h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-400">
            Extracts native text &amp; formatting—or runs built-in <strong>OCR</strong> for scanned
            PDFs—into an editable Word (.docx) file directly in your browser.
          </p>
          <button
            type="button"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
          >
            <FileText className="h-4 w-4" />
            Choose PDF File
          </button>
          {loadingMsg && (
            <p className="mt-4 text-sm font-medium text-indigo-300">{loadingMsg}</p>
          )}
        </div>
      ) : (
        <>
          {/* File summary bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
                <FileType2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">{inspection.fileName}</div>
                <div className="text-xs text-slate-400">
                  {inspection.pageCount} {inspection.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                  {inspection.totalWords.toLocaleString()} native text words detected
                </div>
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
                onClick={handleResetAll}
                className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              >
                Clear
              </button>
            </div>
          </div>

          {inspection.isLikelyScanned && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  This PDF looks scanned or image-based. <strong>OCR Text Extraction</strong> is
                  selected—run OCR to extract editable text for Word (.docx).
                </span>
              </div>
              {mode === 'ocr-text' && missingOcrPages.length > 0 && !ocrProgress && (
                <button
                  type="button"
                  onClick={() => void handleRunOcr(selectedPageNumbers)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <ScanText className="h-3.5 w-3.5" />
                  Run OCR Now ({selectedPageNumbers.length}p)
                </button>
              )}
            </div>
          )}

          {/* OCR Progress Bar */}
          {ocrProgress && (
            <div className="space-y-2 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-indigo-200">
                <span>
                  OCR Page {ocrProgress.pageIndex}/{ocrProgress.totalPages} — {ocrProgress.status}
                </span>
                <span>{Math.round(ocrProgress.progress * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900">
                <div
                  className="h-full bg-indigo-500 transition-all duration-150"
                  style={{ width: `${Math.max(4, Math.round(ocrProgress.progress * 100))}%` }}
                />
              </div>
            </div>
          )}

          {/* Configuration + Export Grid */}
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left: Options Panel */}
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-5">
              <h3 className="text-sm font-semibold text-white">Conversion Settings</h3>

              {/* Mode Cards */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-400">Output Mode</label>
                <div className="grid gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setMode('editable-text')}
                    className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                      mode === 'editable-text'
                        ? 'border-indigo-400 bg-indigo-500/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Editable Text &amp; Structure
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Instant extraction for standard digital PDFs with selectable text.
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setMode('ocr-text')}
                    className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                      mode === 'ocr-text'
                        ? 'border-indigo-400 bg-indigo-500/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <ScanText className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <div className="text-xs font-semibold text-white">
                        OCR Text Extraction (Scanned PDFs → Editable DOCX)
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Recognizes text inside scanned pages &amp; images using Tesseract OCR.
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setMode('visual-pages')}
                    className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                      mode === 'visual-pages'
                        ? 'border-indigo-400 bg-indigo-500/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Exact Visual Pages (Image-in-DOCX)
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Embeds each page as an exact image when layout must stay 100% identical.
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* OCR Language & Scan Button */}
              {mode === 'ocr-text' && (
                <div className="space-y-3 rounded-xl border border-amber-500/30 bg-slate-950/60 p-3.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">OCR Language</label>
                    <select
                      value={ocrLang}
                      disabled={isBusy}
                      onChange={(e) => setOcrLang(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    >
                      {OCR_LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {ocrLang.split('+').includes('eng') && (
                    <div className="space-y-2">
                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-200">
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                          <span>Smart OCR Autocorrect (English)</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={autoCorrectOcr}
                          disabled={isBusy}
                          onChange={(e) => setAutoCorrectOcr(e.target.checked)}
                          className="h-4 w-4 accent-amber-400"
                        />
                      </label>
                      {autoCorrectOcr && (
                        <input
                          type="text"
                          value={keepWordsInput}
                          disabled={isBusy}
                          onChange={(e) => setKeepWordsInput(e.target.value)}
                          placeholder="Keep names/brands untouched (e.g. Fortinet, Acme)"
                          className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                        />
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isBusy || selectedPageNumbers.length === 0}
                    onClick={() => void handleRunOcr(selectedPageNumbers)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                  >
                    <ScanText className="h-3.5 w-3.5" />
                    {missingOcrPages.length > 0
                      ? `Run OCR Scan (${selectedPageNumbers.length}p)`
                      : `Re-run OCR Scan (${selectedPageNumbers.length}p)`}
                  </button>
                </div>
              )}

              {/* Mode-specific toggles */}
              {mode !== 'visual-pages' ? (
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-slate-200">
                    <span>Preserve Headings, Bold &amp; Italic</span>
                    <input
                      type="checkbox"
                      checked={preserveStyling}
                      onChange={(e) => setPreserveStyling(e.target.checked)}
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-slate-200">
                    <span>Insert Page Breaks Between PDF Pages</span>
                    <input
                      type="checkbox"
                      checked={includePageBreaks}
                      onChange={(e) => setIncludePageBreaks(e.target.checked)}
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </label>
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
                  <label className="text-xs font-medium text-slate-300">
                    Page Render Quality
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setVisualDpiScale(1.5)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        visualDpiScale === 1.5
                          ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      Standard (1.5×)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisualDpiScale(1.8)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        visualDpiScale === 1.8
                          ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      Crisp (1.8×)
                    </button>
                  </div>
                </div>
              )}

              {/* Page Range */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-400">Pages to Include</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRangeMode('all')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      rangeMode === 'all'
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                  >
                    All ({inspection.pageCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRangeMode('custom')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      rangeMode === 'custom'
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                  >
                    Custom Range
                  </button>
                </div>
                {rangeMode === 'custom' && (
                  <input
                    type="text"
                    value={customRange}
                    onChange={(e) => setCustomRange(e.target.value)}
                    placeholder="e.g. 1-3, 5"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                )}
              </div>

              {/* Output Filename + Convert CTA */}
              <div className="space-y-2 pt-2">
                <label className="text-xs font-medium text-slate-400">Output Filename</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={outputName}
                    onChange={(e) => setOutputName(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                  <span className="text-xs text-slate-400">.docx</span>
                </div>
              </div>

              <button
                type="button"
                disabled={isBusy || selectedPageNumbers.length === 0}
                onClick={() => void handleConvert()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {converting
                  ? loadingMsg || 'Converting...'
                  : mode === 'ocr-text' && missingOcrPages.length > 0
                    ? `Run OCR & Download .docx (${selectedPageNumbers.length}p)`
                    : `Convert & Download .docx (${selectedPageNumbers.length}p)`}
              </button>
            </div>

            {/* Right: Live Extracted Text Preview & Inline Editor */}
            <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    {mode === 'ocr-text'
                      ? 'OCR Text Preview & Quick Editor'
                      : 'Extracted Text Preview & Quick Editor'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {mode === 'visual-pages'
                      ? 'Exact Visual Pages mode embeds each page directly as an image in Word.'
                      : mode === 'ocr-text'
                        ? 'Run OCR Scan to preview recognized text and fix any typos before exporting.'
                        : 'Optional: review or edit extracted text per page before downloading.'}
                  </p>
                </div>

                {activePageData &&
                  editedTextByKey.has(previewKey(activePageData.pageNumber, mode)) && (
                    <button
                      type="button"
                      onClick={() => handleResetPageText(activePageData.pageNumber)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Page Edits
                    </button>
                  )}
              </div>

              {/* Page Tabs */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {inspection.pages.map((p) => {
                  const isActive = p.pageNumber === activePageData?.pageNumber;
                  const isIncluded = selectedPageNumbers.includes(p.pageNumber);
                  const hasOcr = p.ocrPlainText !== undefined;
                  const isEdited = editedTextByKey.has(previewKey(p.pageNumber, mode));
                  return (
                    <button
                      key={p.pageNumber}
                      type="button"
                      onClick={() => setActivePreviewPage(p.pageNumber)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        isActive
                          ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                          : isIncluded
                            ? 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-600'
                            : 'border-slate-800/50 bg-slate-950/40 text-slate-600'
                      }`}
                    >
                      Page {p.pageNumber}
                      {mode === 'ocr-text' && hasOcr ? ' ✓' : ''}
                      {isEdited ? ' *' : ''}
                    </button>
                  );
                })}
              </div>

              {activePageData && (
                <div className="mt-3 flex flex-1 flex-col">
                  <textarea
                    value={currentEditorText}
                    onChange={(e) => handleEditPageText(activePageData.pageNumber, e.target.value)}
                    readOnly={mode === 'visual-pages'}
                    rows={14}
                    placeholder={
                      mode === 'ocr-text'
                        ? activePageData.ocrPlainText === undefined
                          ? 'Click "Run OCR Scan" (or "Run OCR & Download .docx") to extract text from this scanned page.'
                          : 'OCR did not detect readable text on this page.'
                        : 'No selectable text detected on this page. Switch to "OCR Text Extraction" mode to scan this page.'
                    }
                    className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-sans text-xs leading-relaxed text-slate-200 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none read-only:opacity-60"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    {mode === 'ocr-text' ? (
                      <span>
                        Page {activePageData.pageNumber} ·{' '}
                        {activePageData.ocrPlainText !== undefined
                          ? `${activePageData.ocrWordCount ?? 0} OCR words · ${activePageData.ocrConfidence ?? 0}% confidence`
                          : 'OCR not scanned yet'}
                      </span>
                    ) : (
                      <span>
                        Page {activePageData.pageNumber} · {activePageData.wordCount} words ·{' '}
                        {activePageData.blocks.length} detected blocks
                      </span>
                    )}
                    {editedTextByKey.has(previewKey(activePageData.pageNumber, mode)) && (
                      <span className="text-amber-300">
                        Edited text will be used for Page {activePageData.pageNumber}
                      </span>
                    )}
                  </div>

                  {mode === 'ocr-text' &&
                    activePageData.ocrCorrections &&
                    activePageData.ocrCorrections.length > 0 && (
                      <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3">
                        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>
                            Smart OCR Autocorrect fixed {activePageData.ocrCorrections.length}{' '}
                            {activePageData.ocrCorrections.length === 1 ? 'word' : 'words'} on Page{' '}
                            {activePageData.pageNumber} (click any to revert):
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {activePageData.ocrCorrections.map((corr) => (
                            <button
                              key={corr.id}
                              type="button"
                              onClick={() =>
                                handleRevertCorrection(activePageData.pageNumber, corr)
                              }
                              title={`Click to revert "${corr.corrected}" back to "${corr.original}"`}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-slate-900/80 px-2 py-0.5 text-[11px] text-slate-200 hover:border-amber-400/50 hover:text-amber-200"
                            >
                              <span className="text-rose-300 line-through">{corr.original}</span>
                              <span className="text-slate-500">→</span>
                              <span className="font-medium text-emerald-300">{corr.corrected}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
