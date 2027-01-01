import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bold,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Eraser,
  Eye,
  FilePlus2,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Italic,
  Loader2,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  PenTool,
  Redo2,
  ShieldCheck,
  Square,
  Trash2,
  Type,
  Undo2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  openPdfDocument,
  renderPdfPageSafe,
  triggerBlobDownload,
} from '../../lib/pdfWorker';
import { formatBytes } from '../image-converter/imageConverterEngine';
import { exportEditedPdf, loadPdfBytesForEditor } from './pdfEditorEngine';
import {
  clearAllEditorStorage,
  deleteReusableSignature,
  deleteStoredProject,
  listReusableSignatures,
  listStoredProjects,
  loadActivePdfProject,
  loadStoredProjectById,
  savePdfProject,
  saveReusableSignature,
  updateActiveProjectAnnotations,
} from './pdfEditorStorage';
import {
  EditorToolMode,
  FontFamilyOption,
  ImageAnnotation,
  LoadedEditorDocument,
  PdfAnnotation,
  SavedSignatureItem,
  StoredPdfProjectMeta,
  TextAnnotation,
} from './pdfEditorTypes';
import { SignaturePadModal } from './SignaturePadModal';

const TEXT_COLORS = ['#0f172a', '#1d4ed8', '#b91c1c', '#15803d', '#475569'];
const HIGHLIGHT_COLORS = [
  { label: 'Yellow', color: '#facc15' },
  { label: 'Green', color: '#4ade80' },
  { label: 'Cyan', color: '#22d3ee' },
  { label: 'Pink', color: '#f472b6' },
];
const INK_COLORS = ['#1d4ed8', '#0f172a', '#dc2626', '#15803d'];
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

type InteractionState =
  | { kind: 'idle' }
  | {
      kind: 'drag-box';
      startNormX: number;
      startNormY: number;
      curNormX: number;
      curNormY: number;
    }
  | {
      kind: 'draw-ink';
      points: Array<{ x: number; y: number }>;
    }
  | {
      kind: 'move-ann';
      annId: string;
      startNormX: number;
      startNormY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: 'resize-ann';
      annId: string;
      startNormX: number;
      startNormY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    };

export function PdfEditor() {
  const [doc, setDoc] = useState<LoadedEditorDocument | null>(null);
  const [activePage, setActivePage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [showSidebar, setShowSidebar] = useState(true);

  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [past, setPast] = useState<PdfAnnotation[][]>([]);
  const [future, setFuture] = useState<PdfAnnotation[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<EditorToolMode>('text');

  // Default tool styles
  const [fontSizePt, setFontSizePt] = useState(14);
  const [fontFamily, setFontFamily] = useState<FontFamilyOption>('sans');
  const [fontBold, setFontBold] = useState(false);
  const [fontItalic, setFontItalic] = useState(false);
  const [textColor, setTextColor] = useState('#0f172a');
  const [textFillBg, setTextFillBg] = useState(false);
  const [highlightColor, setHighlightColor] = useState('#facc15');
  const [inkColor, setInkColor] = useState('#1d4ed8');
  const [strokeWidth, setStrokeWidth] = useState(2.5);

  // Storage & UI state
  const [savedProjects, setSavedProjects] = useState<StoredPdfProjectMeta[]>([]);
  const [savedSignatures, setSavedSignatures] = useState<SavedSignatureItem[]>([]);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string>('Ready');

  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [loadMsg, setLoadMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [previewPdfPages, setPreviewPdfPages] = useState<string[] | null>(null);
  const [previewFileSize, setPreviewFileSize] = useState<number>(0);

  const [interaction, setInteraction] = useState<InteractionState>({ kind: 'idle' });

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const pageStageRef = useRef<HTMLDivElement | null>(null);
  const textEditorRef = useRef<HTMLTextAreaElement | null>(null);

  const currentPageData = useMemo(
    () => doc?.pages.find((p) => p.pageNumber === activePage) ?? null,
    [doc, activePage]
  );

  const pageAnnotations = useMemo(
    () => annotations.filter((a) => a.pageNumber === activePage),
    [annotations, activePage]
  );

  const selectedAnn = useMemo(
    () => annotations.find((a) => a.id === selectedId) ?? null,
    [annotations, selectedId]
  );

  const refreshStoredLists = useCallback(async () => {
    const [projects, sigs] = await Promise.all([
      listStoredProjects(),
      listReusableSignatures(),
    ]);
    setSavedProjects(projects);
    setSavedSignatures(sigs);
  }, []);

  // Restore last active PDF & annotations from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await refreshStoredLists();
      const active = await loadActivePdfProject();
      if (!active || cancelled) return;

      setIsLoadingPdf(true);
      setLoadMsg(`Restoring "${active.fileName}" from browser storage...`);
      try {
        const loaded = await loadPdfBytesForEditor(
          active.pdfBytes,
          active.fileName,
          active.id,
          (cur, total) => setLoadMsg(`Restoring page ${cur} of ${total}...`)
        );
        if (cancelled) return;
        setDoc(loaded);
        setAnnotations(active.annotations ?? []);
        setActivePage(1);
        setPast([]);
        setFuture([]);
        setSaveStatus(
          `Restored from browser storage (${new Date(active.updatedAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })})`
        );
      } catch {
        // ignore stale corrupted restore cleanly
      } finally {
        if (!cancelled) {
          setIsLoadingPdf(false);
          setLoadMsg(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshStoredLists]);

  // Auto-save annotations into IndexedDB whenever annotations change for open doc
  useEffect(() => {
    if (!doc) return;
    setSaveStatus('Saving locally...');
    const timer = window.setTimeout(() => {
      void updateActiveProjectAnnotations(doc.projectId, annotations)
        .then(() => {
          setSaveStatus(
            `Saved in browser · ${new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}`
          );
          return refreshStoredLists();
        })
        .catch(() => {
          setSaveStatus('Browser storage quota/unavailable');
        });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [annotations, doc, refreshStoredLists]);

  const commitAnnotations = useCallback(
    (updater: PdfAnnotation[] | ((prev: PdfAnnotation[]) => PdfAnnotation[])) => {
      setAnnotations((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        setPast((p) => [...p.slice(-29), prev]);
        setFuture([]);
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      setAnnotations((curr) => {
        setFuture((f) => [curr, ...f.slice(0, 29)]);
        return previous;
      });
      return prevPast.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const [nextState, ...rest] = prevFuture;
      setAnnotations((curr) => {
        setPast((p) => [...p.slice(-29), curr]);
        return nextState;
      });
      return rest;
    });
  }, []);

  // Keyboard shortcuts (Delete, Ctrl+Z, Ctrl+Y, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isInput) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key === 'Escape') {
        setSelectedId(null);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isInput && selectedId) {
        e.preventDefault();
        commitAnnotations((prev) => prev.filter((a) => a.id !== selectedId));
        setSelectedId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, commitAnnotations, handleUndo, handleRedo]);

  const handleOpenPdfFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setErrorMsg('Please select a valid .pdf file.');
      return;
    }
    setErrorMsg(null);
    setIsLoadingPdf(true);
    setLoadMsg(`Loading "${file.name}" in browser...`);
    try {
      const rawBytes = new Uint8Array(await file.arrayBuffer());
      const projectId = makeId('pdf');
      const loaded = await loadPdfBytesForEditor(
        rawBytes,
        file.name,
        projectId,
        (cur, total) => setLoadMsg(`Rendering page ${cur} of ${total}...`)
      );
      setDoc(loaded);
      setAnnotations([]);
      setPast([]);
      setFuture([]);
      setSelectedId(null);
      setActivePage(1);
      setPreviewPdfPages(null);
      await savePdfProject({
        id: loaded.projectId,
        fileName: loaded.fileName,
        pageCount: loaded.pageCount,
        pdfBytes: loaded.pdfBytes,
        annotations: [],
      });
      await refreshStoredLists();
      setSaveStatus('Saved in browser');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not open this PDF file.'
      );
    } finally {
      setIsLoadingPdf(false);
      setLoadMsg(null);
    }
  };

  const handleSwitchStoredProject = async (id: string) => {
    const found = await loadStoredProjectById(id);
    if (!found) return;
    setIsLoadingPdf(true);
    setLoadMsg(`Loading "${found.fileName}" from browser storage...`);
    try {
      const loaded = await loadPdfBytesForEditor(
        found.pdfBytes,
        found.fileName,
        found.id,
        (cur, total) => setLoadMsg(`Rendering page ${cur} of ${total}...`)
      );
      setDoc(loaded);
      setAnnotations(found.annotations ?? []);
      setPast([]);
      setFuture([]);
      setSelectedId(null);
      setActivePage(1);
      setShowSavedDrawer(false);
      setSaveStatus('Loaded from browser storage');
    } finally {
      setIsLoadingPdf(false);
      setLoadMsg(null);
    }
  };

  const placeImageOnCurrentPage = (
    dataUrl: string,
    naturalWidth: number,
    naturalHeight: number,
    label: string
  ) => {
    if (!currentPageData) return;
    const aspect = naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1;
    const targetW = Math.min(0.32, Math.max(0.12, naturalWidth / currentPageData.widthPx));
    const pageAspect = currentPageData.widthPx / currentPageData.heightPx;
    const targetH = Math.min(0.45, (targetW * pageAspect) / aspect);

    const newImg: ImageAnnotation = {
      id: makeId('img'),
      kind: 'image',
      pageNumber: activePage,
      x: Math.max(0.05, 0.5 - targetW / 2),
      y: Math.max(0.05, 0.45 - targetH / 2),
      width: targetW,
      height: targetH,
      dataUrl,
      naturalWidth,
      naturalHeight,
      label,
    };
    commitAnnotations((prev) => [...prev, newImg]);
    setSelectedId(newImg.id);
    setTool('select');
  };

  const handleUploadInsertImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentPageData) return;

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = dataUrl;
    });

    placeImageOnCurrentPage(
      dataUrl,
      img.naturalWidth,
      img.naturalHeight,
      file.name
    );
  };

  const placeQuickStamp = (text: string, color = '#0f172a') => {
    if (!currentPageData) return;
    const item: TextAnnotation = {
      id: makeId('txt'),
      kind: 'text',
      pageNumber: activePage,
      x: 0.35,
      y: 0.42,
      width: Math.max(0.14, Math.min(0.45, text.length * 0.015 + 0.08)),
      height: 0.05,
      text,
      fontSizePt,
      fontFamily,
      bold: true,
      italic: false,
      color,
      fillBackground: false,
    };
    commitAnnotations((prev) => [...prev, item]);
    setSelectedId(item.id);
    setTool('select');
  };

  const getStageNormCoords = (clientX: number, clientY: number) => {
    const stage = pageStageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!currentPageData) return;
    const pt = getStageNormCoords(e.clientX, e.clientY);

    if (tool === 'select') {
      setSelectedId(null);
      return;
    }

    if (tool === 'text') {
      const defaultW = 0.28;
      const defaultH = 0.055;
      const created: TextAnnotation = {
        id: makeId('txt'),
        kind: 'text',
        pageNumber: activePage,
        x: Math.min(1 - defaultW, Math.max(0.01, pt.x)),
        y: Math.min(1 - defaultH, Math.max(0.01, pt.y - 0.02)),
        width: defaultW,
        height: defaultH,
        text: 'Type here',
        fontSizePt,
        fontFamily,
        bold: fontBold,
        italic: fontItalic,
        color: textColor,
        fillBackground: textFillBg,
      };
      commitAnnotations((prev) => [...prev, created]);
      setSelectedId(created.id);
      setTool('select');
      window.setTimeout(() => {
        textEditorRef.current?.focus();
        textEditorRef.current?.select();
      }, 30);
      return;
    }

    if (tool === 'image') {
      imageInputRef.current?.click();
      return;
    }

    if (tool === 'draw') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setSelectedId(null);
      setInteraction({ kind: 'draw-ink', points: [pt] });
      return;
    }

    if (tool === 'highlight' || tool === 'rect' || tool === 'whiteout') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setSelectedId(null);
      setInteraction({
        kind: 'drag-box',
        startNormX: pt.x,
        startNormY: pt.y,
        curNormX: pt.x,
        curNormY: pt.y,
      });
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interaction.kind === 'idle') return;
    const pt = getStageNormCoords(e.clientX, e.clientY);

    if (interaction.kind === 'drag-box') {
      setInteraction({ ...interaction, curNormX: pt.x, curNormY: pt.y });
      return;
    }

    if (interaction.kind === 'draw-ink') {
      const prev = interaction.points[interaction.points.length - 1];
      const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
      if (dist > 0.0025) {
        setInteraction({
          kind: 'draw-ink',
          points: [...interaction.points, pt],
        });
      }
      return;
    }

    if (interaction.kind === 'move-ann') {
      const dx = pt.x - interaction.startNormX;
      const dy = pt.y - interaction.startNormY;
      const nx = Math.min(1 - interaction.origW, Math.max(0, interaction.origX + dx));
      const ny = Math.min(1 - interaction.origH, Math.max(0, interaction.origY + dy));
      setAnnotations((prev) =>
        prev.map((a) =>
          a.id === interaction.annId && a.kind !== 'ink'
            ? { ...a, x: nx, y: ny }
            : a
        )
      );
      return;
    }

    if (interaction.kind === 'resize-ann') {
      const dx = pt.x - interaction.startNormX;
      const dy = pt.y - interaction.startNormY;
      const ann = annotations.find((a) => a.id === interaction.annId);
      if (!ann || ann.kind === 'ink') return;

      const minW = 0.04;
      const minH = 0.025;
      let nw = Math.min(1 - interaction.origX, Math.max(minW, interaction.origW + dx));
      let nh = Math.min(1 - interaction.origY, Math.max(minH, interaction.origH + dy));

      if (ann.kind === 'image' && currentPageData) {
        const imgAspect =
          ann.naturalWidth > 0 && ann.naturalHeight > 0
            ? ann.naturalWidth / ann.naturalHeight
            : 1;
        const pageAspect = currentPageData.widthPx / currentPageData.heightPx;
        nh = (nw * pageAspect) / imgAspect;
        if (interaction.origY + nh > 1) {
          nh = 1 - interaction.origY;
          nw = (nh * imgAspect) / pageAspect;
        }
      }

      setAnnotations((prev) =>
        prev.map((a) =>
          a.id === interaction.annId && a.kind !== 'ink'
            ? { ...a, width: nw, height: nh }
            : a
        )
      );
    }
  };

  const handleStagePointerUp = () => {
    if (interaction.kind === 'drag-box') {
      const x = Math.min(interaction.startNormX, interaction.curNormX);
      const y = Math.min(interaction.startNormY, interaction.curNormY);
      const width = Math.abs(interaction.curNormX - interaction.startNormX);
      const height = Math.abs(interaction.curNormY - interaction.startNormY);

      if (width > 0.01 && height > 0.008) {
        if (tool === 'highlight') {
          const item: PdfAnnotation = {
            id: makeId('hl'),
            kind: 'highlight',
            pageNumber: activePage,
            x,
            y,
            width,
            height,
            color: highlightColor,
            opacity: 0.36,
          };
          commitAnnotations((prev) => [...prev, item]);
          setSelectedId(item.id);
        } else if (tool === 'whiteout') {
          const item: PdfAnnotation = {
            id: makeId('wo'),
            kind: 'whiteout',
            pageNumber: activePage,
            x,
            y,
            width,
            height,
            strokeColor: '#ffffff',
            strokeWidth: 0,
            fillColor: '#ffffff',
          };
          commitAnnotations((prev) => [...prev, item]);
          setSelectedId(item.id);
        } else if (tool === 'rect') {
          const item: PdfAnnotation = {
            id: makeId('rect'),
            kind: 'rect',
            pageNumber: activePage,
            x,
            y,
            width,
            height,
            strokeColor: inkColor,
            strokeWidth,
            fillColor: null,
          };
          commitAnnotations((prev) => [...prev, item]);
          setSelectedId(item.id);
        }
      }
      setInteraction({ kind: 'idle' });
      return;
    }

    if (interaction.kind === 'draw-ink') {
      if (interaction.points.length >= 2) {
        const item: PdfAnnotation = {
          id: makeId('ink'),
          kind: 'ink',
          pageNumber: activePage,
          points: interaction.points,
          color: inkColor,
          strokeWidth,
        };
        commitAnnotations((prev) => [...prev, item]);
      }
      setInteraction({ kind: 'idle' });
      return;
    }

    if (interaction.kind === 'move-ann' || interaction.kind === 'resize-ann') {
      setInteraction({ kind: 'idle' });
    }
  };

  const updateSelectedAnnotation = (
    patch: Partial<TextAnnotation> | { color?: string; strokeWidth?: number }
  ) => {
    if (!selectedId) return;
    commitAnnotations((prev) =>
      prev.map((a) => (a.id === selectedId ? ({ ...a, ...patch } as PdfAnnotation) : a))
    );
  };

  const handlePreviewCompiledPdf = async () => {
    if (!doc) return;
    setIsExporting(true);
    setErrorMsg(null);
    try {
      const { pdfBytes, fileSize } = await exportEditedPdf(doc.pdfBytes, annotations);
      const rendered = await openPdfDocument(pdfBytes.slice());
      const urls: string[] = [];
      for (let p = 1; p <= rendered.numPages; p++) {
        const { canvas } = await renderPdfPageSafe(rendered, p, {
          scale: 1.5,
          maxDimension: 1800,
        });
        urls.push(canvas.toDataURL('image/png'));
      }
      await rendered.destroy();
      setPreviewFileSize(fileSize);
      setPreviewPdfPages(urls);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to compile PDF preview.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!doc) return;
    setIsExporting(true);
    setErrorMsg(null);
    try {
      const { pdfBytes } = await exportEditedPdf(doc.pdfBytes, annotations);
      const blob = new Blob([pdfBytes.buffer as ArrayBuffer], {
        type: 'application/pdf',
      });
      triggerBlobDownload(blob, `${doc.baseName}-edited.pdf`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleClearStorage = async () => {
    await clearAllEditorStorage();
    setSavedProjects([]);
    setSavedSignatures([]);
    setDoc(null);
    setAnnotations([]);
    setSelectedId(null);
    setShowSavedDrawer(false);
    setSaveStatus('Browser storage cleared');
  };

  // Visual stage width in CSS pixels
  const baseRenderWidth = currentPageData
    ? Math.min(760, Math.max(520, currentPageData.visualWidthPt * 1.15))
    : 680;
  const stageWidthPx = Math.round(baseRenderWidth * zoom);
  const stageHeightPx = currentPageData
    ? Math.round((stageWidthPx * currentPageData.heightPx) / currentPageData.widthPx)
    : 880;
  const ptToPxScale = currentPageData
    ? stageWidthPx / currentPageData.visualWidthPt
    : 1;

  return (
    <div className="space-y-4">
      {/* Privacy & Browser Storage Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            <strong>Zero Server Upload · Stored Locally in Browser:</strong> Scanned &amp; normal PDFs + annotations auto-save in IndexedDB on your device.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">
            <Database className="h-3 w-3" />
            {saveStatus}
          </span>

          <button
            type="button"
            onClick={() => setShowSavedDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-300" />
            Saved ({savedProjects.length})
          </button>
        </div>
      </div>

      {/* Saved Browser Documents Drawer */}
      {showSavedDrawer && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-xs font-semibold text-white">
              <Database className="h-4 w-4 text-indigo-400" />
              Documents Stored Locally in IndexedDB
            </h3>
            <div className="flex items-center gap-2">
              {(savedProjects.length > 0 || savedSignatures.length > 0) && (
                <button
                  type="button"
                  onClick={() => void handleClearStorage()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear All Browser Data
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSavedDrawer(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {savedProjects.length === 0 ? (
            <p className="text-xs text-slate-400">
              No PDFs stored in browser yet. Open a PDF below to auto-save your edits locally.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {savedProjects.map((proj) => (
                <div
                  key={proj.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                    doc?.projectId === proj.id
                      ? 'border-indigo-500 bg-indigo-500/15'
                      : 'border-slate-800 bg-slate-950/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleSwitchStoredProject(proj.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-semibold text-white">
                      {proj.fileName}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {proj.pageCount} pg · {proj.annotationCount} edits ·{' '}
                      {formatBytes(proj.fileSize)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteStoredProject(proj.id);
                      await refreshStoredLists();
                    }}
                    title="Delete stored PDF"
                    className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={pdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleOpenPdfFile(f);
        }}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={(e) => void handleUploadInsertImage(e)}
        className="hidden"
      />

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-300 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Initial Empty Upload Zone */}
      {!doc && !isLoadingPdf && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleOpenPdfFile(f);
          }}
          onClick={() => pdfInputRef.current?.click()}
          className="cursor-pointer rounded-2xl border-2 border-dashed border-slate-700 bg-slate-900/50 p-12 text-center hover:border-indigo-500/70 hover:bg-slate-900/80 transition"
        >
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-300">
            <UploadCloud className="h-7 w-7" />
          </div>
          <h3 className="text-base font-semibold text-white">
            Drop a Scanned or Normal PDF to Read, Fill &amp; Annotate
          </h3>
          <p className="mx-auto mt-1.5 max-w-lg text-xs text-slate-400">
            Add text fields, signatures/images, highlights, freehand ink, or whiteout boxes right in your browser. Your work is stored locally in IndexedDB.
          </p>
        </div>
      )}

      {isLoadingPdf && (
        <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-xs text-slate-300">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
          <p>{loadMsg || 'Loading PDF in browser...'}</p>
        </div>
      )}

      {/* Main Editor Workspace */}
      {doc && !isLoadingPdf && (
        <div className="space-y-3">
          {/* Primary Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-2.5">
            {/* Tool Mode Buttons */}
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'select', label: 'Select', icon: MousePointer2 },
                  { id: 'text', label: 'Add Text', icon: Type },
                  { id: 'image', label: 'Add Image', icon: ImagePlus },
                  { id: 'highlight', label: 'Highlight', icon: Highlighter },
                  { id: 'draw', label: 'Draw', icon: PenLine },
                  { id: 'whiteout', label: 'Whiteout', icon: Eraser },
                  { id: 'rect', label: 'Box', icon: Square },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'image') {
                        imageInputRef.current?.click();
                      } else {
                        setTool(item.id);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-indigo-600 text-white shadow'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowSignaturePad(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 transition"
              >
                <PenTool className="h-3.5 w-3.5" />
                Sign
              </button>
            </div>

            {/* Reader Navigation & Export */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={past.length === 0}
                title="Undo (Ctrl+Z)"
                className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:text-white disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={future.length === 0}
                title="Redo (Ctrl+Y)"
                className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:text-white disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>

              <div className="mx-1 h-4 w-px bg-slate-800" />

              <button
                type="button"
                onClick={() => {
                  const idx = ZOOM_STEPS.indexOf(zoom);
                  if (idx > 0) setZoom(ZOOM_STEPS[idx - 1]);
                }}
                disabled={zoom <= ZOOM_STEPS[0]}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:text-white disabled:opacity-35"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-11 text-center font-mono text-[11px] text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => {
                  const idx = ZOOM_STEPS.indexOf(zoom);
                  if (idx < ZOOM_STEPS.length - 1) setZoom(ZOOM_STEPS[idx + 1]);
                }}
                disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:text-white disabled:opacity-35"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>

              <div className="mx-1 h-4 w-px bg-slate-800" />

              <button
                type="button"
                onClick={() => pdfInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Open PDF
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handlePreviewCompiledPdf()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-slate-700 disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                Preview PDF
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Download PDF
              </button>
            </div>
          </div>

          {/* Contextual Style & Quick Stamps Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              {(tool === 'text' || selectedAnn?.kind === 'text') && (
                <>
                  <select
                    value={
                      selectedAnn?.kind === 'text'
                        ? selectedAnn.fontFamily
                        : fontFamily
                    }
                    onChange={(e) => {
                      const val = e.target.value as FontFamilyOption;
                      setFontFamily(val);
                      if (selectedAnn?.kind === 'text') {
                        updateSelectedAnnotation({ fontFamily: val });
                      }
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  >
                    <option value="sans">Sans (Helvetica)</option>
                    <option value="serif">Serif (Times)</option>
                    <option value="mono">Mono (Courier)</option>
                  </select>

                  <select
                    value={
                      selectedAnn?.kind === 'text'
                        ? selectedAnn.fontSizePt
                        : fontSizePt
                    }
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setFontSizePt(val);
                      if (selectedAnn?.kind === 'text') {
                        updateSelectedAnnotation({ fontSizePt: val });
                      }
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  >
                    {[9, 10, 12, 14, 16, 18, 22, 28, 36].map((sz) => (
                      <option key={sz} value={sz}>
                        {sz} pt
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      const next =
                        selectedAnn?.kind === 'text' ? !selectedAnn.bold : !fontBold;
                      setFontBold(next);
                      if (selectedAnn?.kind === 'text') {
                        updateSelectedAnnotation({ bold: next });
                      }
                    }}
                    className={`rounded-lg border p-1 ${
                      (selectedAnn?.kind === 'text' ? selectedAnn.bold : fontBold)
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next =
                        selectedAnn?.kind === 'text'
                          ? !selectedAnn.italic
                          : !fontItalic;
                      setFontItalic(next);
                      if (selectedAnn?.kind === 'text') {
                        updateSelectedAnnotation({ italic: next });
                      }
                    }}
                    className={`rounded-lg border p-1 ${
                      (selectedAnn?.kind === 'text' ? selectedAnn.italic : fontItalic)
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>

                  <div className="flex items-center gap-1">
                    {TEXT_COLORS.map((c) => {
                      const active =
                        (selectedAnn?.kind === 'text'
                          ? selectedAnn.color
                          : textColor) === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setTextColor(c);
                            if (selectedAnn?.kind === 'text') {
                              updateSelectedAnnotation({ color: c });
                            }
                          }}
                          className={`h-5 w-5 rounded-full border-2 ${
                            active ? 'border-white scale-110' : 'border-slate-600'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      );
                    })}
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={
                        selectedAnn?.kind === 'text'
                          ? selectedAnn.fillBackground
                          : textFillBg
                      }
                      onChange={(e) => {
                        setTextFillBg(e.target.checked);
                        if (selectedAnn?.kind === 'text') {
                          updateSelectedAnnotation({ fillBackground: e.target.checked });
                        }
                      }}
                      className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                    />
                    White form mask
                  </label>
                </>
              )}

              {(tool === 'highlight' || selectedAnn?.kind === 'highlight') && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Highlight Color:</span>
                  {HIGHLIGHT_COLORS.map((h) => {
                    const active =
                      (selectedAnn?.kind === 'highlight'
                        ? selectedAnn.color
                        : highlightColor) === h.color;
                    return (
                      <button
                        key={h.color}
                        type="button"
                        onClick={() => {
                          setHighlightColor(h.color);
                          if (selectedAnn?.kind === 'highlight') {
                            updateSelectedAnnotation({ color: h.color });
                          }
                        }}
                        className={`h-5 w-5 rounded-full border-2 ${
                          active ? 'border-white scale-110' : 'border-slate-600'
                        }`}
                        style={{ backgroundColor: h.color }}
                        title={h.label}
                      />
                    );
                  })}
                  <span className="text-[11px] text-slate-400">
                    Drag across text lines to highlight
                  </span>
                </div>
              )}

              {(tool === 'draw' || tool === 'rect' || selectedAnn?.kind === 'rect') && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-slate-400">Color:</span>
                  {INK_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setInkColor(c);
                        if (selectedAnn?.kind === 'rect') {
                          updateSelectedAnnotation({ strokeColor: c } as never);
                        }
                      }}
                      className={`h-5 w-5 rounded-full border-2 ${
                        inkColor === c ? 'border-white scale-110' : 'border-slate-600'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <span className="text-slate-400">Thickness:</span>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={0.5}
                    value={strokeWidth}
                    onChange={(e) => setStrokeWidth(Number(e.target.value))}
                    className="w-20 accent-indigo-500"
                  />
                </div>
              )}

              {tool === 'whiteout' && (
                <span className="text-slate-300">
                  Drag over text or marks on scanned forms to cover with solid white.
                </span>
              )}

              {tool === 'select' && !selectedAnn && (
                <span className="text-slate-400">
                  Click any text, signature, highlight, or box to move, resize, or edit.
                </span>
              )}

              {selectedAnn && (
                <button
                  type="button"
                  onClick={() => {
                    commitAnnotations((prev) =>
                      prev.filter((a) => a.id !== selectedAnn.id)
                    );
                    setSelectedId(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected
                </button>
              )}
            </div>

            {/* Quick Form Fill Stamps & Saved Signatures */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => placeQuickStamp('✓', '#15803d')}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-emerald-300 hover:border-emerald-500/50"
                title="Insert Checkmark"
              >
                ✓ Check
              </button>
              <button
                type="button"
                onClick={() => placeQuickStamp('✗', '#b91c1c')}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-rose-300 hover:border-rose-500/50"
                title="Insert Cross"
              >
                ✗ Cross
              </button>
              <button
                type="button"
                onClick={() =>
                  placeQuickStamp(
                    new Date().toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    }),
                    '#0f172a'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 hover:border-indigo-500/50"
                title="Insert Today's Date"
              >
                <Calendar className="h-3 w-3 text-indigo-300" />
                Today
              </button>

              {savedSignatures.slice(0, 3).map((sig) => (
                <div
                  key={sig.id}
                  className="inline-flex items-center overflow-hidden rounded-lg border border-slate-700 bg-slate-950"
                >
                  <button
                    type="button"
                    onClick={() =>
                      placeImageOnCurrentPage(
                        sig.dataUrl,
                        sig.width,
                        sig.height,
                        sig.name
                      )
                    }
                    className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-indigo-200 hover:bg-slate-800"
                    title={`Insert saved signature: ${sig.name}`}
                  >
                    <img
                      src={sig.dataUrl}
                      alt={sig.name}
                      className="h-3.5 w-auto rounded bg-white px-0.5"
                    />
                    <span className="max-w-[72px] truncate">{sig.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteReusableSignature(sig.id);
                      await refreshStoredLists();
                    }}
                    title="Remove saved signature"
                    className="border-l border-slate-800 px-1 py-1 text-slate-500 hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Inline Text Editor Input when a Text Annotation is selected */}
          {selectedAnn?.kind === 'text' && (
            <div className="flex flex-wrap items-start gap-3 rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3">
              <div className="text-xs font-semibold text-indigo-200 pt-1">
                Edit Text:
              </div>
              <textarea
                ref={textEditorRef}
                rows={2}
                value={selectedAnn.text}
                onChange={(e) => updateSelectedAnnotation({ text: e.target.value })}
                placeholder="Enter text for PDF form..."
                className="min-w-[240px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
              <span className="text-[11px] text-slate-300 pt-1">
                Drag box on page to position · Drag bottom-right corner to resize width
              </span>
            </div>
          )}

          {/* Main Reader Layout: Thumbnails Sidebar + Interactive Page Canvas */}
          <div className="flex gap-4">
            {showSidebar && (
              <div className="hidden w-40 shrink-0 flex-col gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-2.5 lg:flex">
                <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-slate-400">
                  <span>Pages ({doc.pageCount})</span>
                  <button
                    type="button"
                    onClick={() => setShowSidebar(false)}
                    className="text-slate-400 hover:text-white"
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="max-h-[640px] space-y-2 overflow-y-auto pr-1">
                  {doc.pages.map((p) => {
                    const count = annotations.filter(
                      (a) => a.pageNumber === p.pageNumber
                    ).length;
                    return (
                      <button
                        key={p.pageNumber}
                        type="button"
                        onClick={() => {
                          setActivePage(p.pageNumber);
                          setSelectedId(null);
                        }}
                        className={`w-full rounded-xl border p-1.5 text-center transition ${
                          p.pageNumber === activePage
                            ? 'border-indigo-500 bg-indigo-500/15'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <img
                          src={p.previewUrl}
                          alt={`Page ${p.pageNumber}`}
                          className="mx-auto max-h-32 w-auto rounded bg-white"
                        />
                        <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-slate-300">
                          <span>Pg {p.pageNumber}</span>
                          {count > 0 && (
                            <span className="rounded bg-indigo-500/25 px-1 text-indigo-200">
                              {count}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Interactive PDF Page Stage */}
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2">
                  {!showSidebar && (
                    <button
                      type="button"
                      onClick={() => setShowSidebar(true)}
                      className="hidden lg:inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:text-white"
                    >
                      <PanelLeftOpen className="h-3.5 w-3.5" />
                      Pages
                    </button>
                  )}
                  <span className="max-w-[240px] truncate font-medium text-white">
                    {doc.fileName}
                  </span>
                  {currentPageData && (
                    <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-300">
                      {currentPageData.hasSelectableText
                        ? 'Digital PDF'
                        : 'Scanned / Image PDF'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={activePage <= 1}
                    onClick={() => {
                      setActivePage((p) => Math.max(1, p - 1));
                      setSelectedId(null);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 p-1 text-slate-200 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] text-slate-200">
                    Page {activePage} / {doc.pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={activePage >= doc.pageCount}
                    onClick={() => {
                      setActivePage((p) => Math.min(doc.pageCount, p + 1));
                      setSelectedId(null);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 p-1 text-slate-200 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
                {currentPageData && (
                  <div
                    ref={pageStageRef}
                    onPointerDown={handleStagePointerDown}
                    onPointerMove={handleStagePointerMove}
                    onPointerUp={handleStagePointerUp}
                    onPointerCancel={handleStagePointerUp}
                    style={{
                      width: `${stageWidthPx}px`,
                      height: `${stageHeightPx}px`,
                    }}
                    className={`relative mx-auto select-none bg-white shadow-2xl ring-1 ring-slate-700 ${
                      tool === 'select'
                        ? 'cursor-default'
                        : tool === 'text'
                        ? 'cursor-text'
                        : 'cursor-crosshair touch-none'
                    }`}
                  >
                    <img
                      src={currentPageData.previewUrl}
                      alt={`PDF Page ${activePage}`}
                      draggable={false}
                      className="pointer-events-none h-full w-full block"
                    />

                    {/* Vector Freehand Ink Overlay */}
                    <svg
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      {pageAnnotations
                        .filter((a) => a.kind === 'ink')
                        .map((ann) => {
                          if (ann.kind !== 'ink' || ann.points.length < 2) return null;
                          const d = ann.points
                            .map(
                              (pt, idx) =>
                                `${idx === 0 ? 'M' : 'L'} ${(pt.x * 1000).toFixed(1)} ${(
                                  pt.y * 1000
                                ).toFixed(1)}`
                            )
                            .join(' ');
                          return (
                            <path
                              key={ann.id}
                              d={d}
                              fill="none"
                              stroke={ann.color}
                              strokeWidth={ann.strokeWidth * 1.4}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          );
                        })}

                      {interaction.kind === 'draw-ink' &&
                        interaction.points.length >= 2 && (
                          <path
                            d={interaction.points
                              .map(
                                (pt, idx) =>
                                  `${idx === 0 ? 'M' : 'L'} ${(pt.x * 1000).toFixed(
                                    1
                                  )} ${(pt.y * 1000).toFixed(1)}`
                              )
                              .join(' ')}
                            fill="none"
                            stroke={inkColor}
                            strokeWidth={strokeWidth * 1.4}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                    </svg>

                    {/* Positioned Box Annotations (Highlight / Rect / Whiteout / Image / Text) */}
                    {pageAnnotations.map((ann) => {
                      if (ann.kind === 'ink') return null;
                      const isSel = ann.id === selectedId;

                      const startMoveOrSelect = (
                        e: React.PointerEvent<HTMLDivElement>
                      ) => {
                        e.stopPropagation();
                        setSelectedId(ann.id);
                        const pt = getStageNormCoords(e.clientX, e.clientY);
                        setInteraction({
                          kind: 'move-ann',
                          annId: ann.id,
                          startNormX: pt.x,
                          startNormY: pt.y,
                          origX: ann.x,
                          origY: ann.y,
                          origW: ann.width,
                          origH: ann.height,
                        });
                      };

                      const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
                        e.stopPropagation();
                        const pt = getStageNormCoords(e.clientX, e.clientY);
                        setInteraction({
                          kind: 'resize-ann',
                          annId: ann.id,
                          startNormX: pt.x,
                          startNormY: pt.y,
                          origX: ann.x,
                          origY: ann.y,
                          origW: ann.width,
                          origH: ann.height,
                        });
                      };

                      return (
                        <div
                          key={ann.id}
                          onPointerDown={startMoveOrSelect}
                          style={{
                            left: `${ann.x * 100}%`,
                            top: `${ann.y * 100}%`,
                            width: `${ann.width * 100}%`,
                            height:
                              ann.kind === 'text' ? 'auto' : `${ann.height * 100}%`,
                            minHeight:
                              ann.kind === 'text'
                                ? `${ann.height * 100}%`
                                : undefined,
                          }}
                          className={`absolute cursor-move ${
                            isSel
                              ? 'ring-2 ring-indigo-500 ring-offset-1'
                              : 'hover:ring-1 hover:ring-indigo-400/70'
                          }`}
                        >
                          {ann.kind === 'highlight' && (
                            <div
                              className="h-full w-full mix-blend-multiply"
                              style={{
                                backgroundColor: ann.color,
                                opacity: ann.opacity,
                              }}
                            />
                          )}

                          {(ann.kind === 'rect' || ann.kind === 'whiteout') && (
                            <div
                              className="h-full w-full"
                              style={{
                                backgroundColor: ann.fillColor ?? 'transparent',
                                border:
                                  ann.strokeWidth > 0
                                    ? `${Math.max(1, ann.strokeWidth * ptToPxScale)}px solid ${
                                        ann.strokeColor
                                      }`
                                    : undefined,
                              }}
                            />
                          )}

                          {ann.kind === 'image' && (
                            <img
                              src={ann.dataUrl}
                              alt={ann.label}
                              draggable={false}
                              className="pointer-events-none h-full w-full object-contain"
                            />
                          )}

                          {ann.kind === 'text' && (
                            <div
                              onDoubleClick={() => {
                                setSelectedId(ann.id);
                                window.setTimeout(
                                  () => textEditorRef.current?.focus(),
                                  20
                                );
                              }}
                              style={{
                                fontSize: `${Math.max(8, ann.fontSizePt * ptToPxScale)}px`,
                                lineHeight: 1.25,
                                color: ann.color,
                                fontWeight: ann.bold ? 700 : 400,
                                fontStyle: ann.italic ? 'italic' : 'normal',
                                fontFamily:
                                  ann.fontFamily === 'serif'
                                    ? 'Georgia, Times, serif'
                                    : ann.fontFamily === 'mono'
                                    ? 'ui-monospace, Courier, monospace'
                                    : 'Helvetica, Arial, sans-serif',
                                backgroundColor: ann.fillBackground
                                  ? '#ffffff'
                                  : 'transparent',
                                padding: `${Math.max(2, 3 * ptToPxScale)}px`,
                              }}
                              className="whitespace-pre-wrap break-words"
                            >
                              {ann.text || ' '}
                            </div>
                          )}

                          {isSel && (
                            <div
                              onPointerDown={startResize}
                              title="Drag to resize"
                              className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-600 shadow"
                            />
                          )}
                        </div>
                      );
                    })}

                    {/* Live Drag-Draw Box Ghost */}
                    {interaction.kind === 'drag-box' && (
                      <div
                        className="pointer-events-none absolute border-2 border-dashed border-indigo-500"
                        style={{
                          left: `${
                            Math.min(interaction.startNormX, interaction.curNormX) *
                            100
                          }%`,
                          top: `${
                            Math.min(interaction.startNormY, interaction.curNormY) *
                            100
                          }%`,
                          width: `${
                            Math.abs(interaction.curNormX - interaction.startNormX) *
                            100
                          }%`,
                          height: `${
                            Math.abs(interaction.curNormY - interaction.startNormY) *
                            100
                          }%`,
                          backgroundColor:
                            tool === 'highlight'
                              ? `${highlightColor}55`
                              : tool === 'whiteout'
                              ? 'rgba(255,255,255,0.85)'
                              : 'transparent',
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Draw Signature Modal */}
      {showSignaturePad && (
        <SignaturePadModal
          onClose={() => setShowSignaturePad(false)}
          onConfirm={async (res) => {
            setShowSignaturePad(false);
            if (res.saveToLibrary) {
              await saveReusableSignature({
                id: makeId('sig'),
                name: res.name,
                dataUrl: res.dataUrl,
                width: res.width,
                height: res.height,
                createdAt: Date.now(),
              });
              await refreshStoredLists();
            }
            placeImageOnCurrentPage(res.dataUrl, res.width, res.height, res.name);
          }}
        />
      )}

      {/* Compiled Output PDF Verification Modal */}
      {previewPdfPages && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Check className="h-4 w-4 text-emerald-400" />
                  Verified Edited PDF Output ({previewPdfPages.length} pages ·{' '}
                  {formatBytes(previewFileSize)})
                </h3>
                <p className="text-[11px] text-slate-400">
                  Rendered directly from your final compiled PDF bytes inside the browser.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Edited PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPdfPages(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
              {previewPdfPages.map((url, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3"
                >
                  <img
                    src={url}
                    alt={`Compiled PDF Page ${idx + 1}`}
                    className="w-full rounded bg-white shadow"
                  />
                  <span className="text-[11px] text-slate-400">
                    Page {idx + 1} of {previewPdfPages.length}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
