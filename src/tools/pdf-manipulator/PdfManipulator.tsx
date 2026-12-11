import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  CopyPlus,
  Download,
  Eye,
  FileOutput,
  FilePlus2,
  GripVertical,
  Layers,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildPdfFromPages,
  loadPdfFile,
  parsePageRangeInput,
  PdfPageItem,
  renderHighResPage,
  SourcePdfFile,
  triggerPdfDownload,
} from './pdfEngine';

interface ContextMenuState {
  x: number;
  y: number;
  targetUid: string;
}

interface PreviewModalState {
  uid: string;
  pageNumber: number;
  sourceName: string;
  imageUrl: string | null;
  loading: boolean;
}

export const PdfManipulator: React.FC = () => {
  const [sources, setSources] = useState<Map<string, SourcePdfFile>>(new Map());
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [history, setHistory] = useState<PdfPageItem[][]>([]);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [lastClickedUid, setLastClickedUid] = useState<string | null>(null);

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputName, setOutputName] = useState('merged-document');
  const [rangeInput, setRangeInput] = useState('');

  // Drag-and-drop page reordering state
  const [draggedUid, setDraggedUid] = useState<string | null>(null);
  const [dragOverUid, setDragOverUid] = useState<string | null>(null);

  // Right-click context menu & full preview modal
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [previewModal, setPreviewModal] = useState<PreviewModalState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const pushHistory = useCallback((snapshot: PdfPageItem[]) => {
    setHistory((prev) => [...prev.slice(-19), snapshot]);
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previousPages = prev[prev.length - 1];
      setPages(previousPages);
      setSelectedUids(new Set());
      return prev.slice(0, -1);
    });
  }, []);

  // Close context menu on outside click, escape, or scroll
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

  // Close modal on Escape
  useEffect(() => {
    if (!previewModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewModal]);

  const processFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const pdfFiles = Array.from(fileList).filter(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
      );
      if (pdfFiles.length === 0) {
        setErrorMsg('Please select valid PDF (.pdf) files.');
        return;
      }

      setErrorMsg(null);
      let colorIdx = sources.size;
      const newSources = new Map(sources);
      const addedPages: PdfPageItem[] = [];

      try {
        for (let fIdx = 0; fIdx < pdfFiles.length; fIdx++) {
          const file = pdfFiles[fIdx];
          setLoadingStatus(`Rendering ${file.name} (${fIdx + 1}/${pdfFiles.length})...`);
          const { source, pages: loadedPages } = await loadPdfFile(
            file,
            colorIdx++,
            (cur, tot) => setLoadingStatus(`Rendering ${file.name}: page ${cur}/${tot}...`)
          );
          newSources.set(source.id, source);
          addedPages.push(...loadedPages);
        }

        if (pages.length > 0) {
          pushHistory(pages);
        } else if (pdfFiles.length === 1) {
          setOutputName(pdfFiles[0].name.replace(/\.pdf$/i, '') + '-edited');
        }

        setSources(newSources);
        setPages((prev) => [...prev, ...addedPages]);
      } catch (err) {
        console.error(err);
        setErrorMsg(
          err instanceof Error
            ? `Failed to load PDF: ${err.message}`
            : 'Failed to load PDF. Encrypted or corrupted PDFs may not be supported.'
        );
      } finally {
        setLoadingStatus(null);
      }
    },
    [pages, pushHistory, sources]
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void processFiles(e.target.files);
      e.target.value = '';
    }
  };

  // Multi-select click handler
  const handlePageClick = (uid: string, e: React.MouseEvent) => {
    setContextMenu(null);
    if (e.shiftKey && lastClickedUid) {
      const startIdx = pages.findIndex((p) => p.uid === lastClickedUid);
      const endIdx = pages.findIndex((p) => p.uid === uid);
      if (startIdx !== -1 && endIdx !== -1) {
        const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedUids((prev) => {
          const next = new Set(prev);
          for (let i = lo; i <= hi; i++) {
            next.add(pages[i].uid);
          }
          return next;
        });
        return;
      }
    }

    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
    setLastClickedUid(uid);
  };

  const handleSelectAll = () => {
    setSelectedUids(new Set(pages.map((p) => p.uid)));
  };

  const handleClearSelection = () => {
    setSelectedUids(new Set());
  };

  const handleInvertSelection = () => {
    setSelectedUids((prev) => {
      const next = new Set<string>();
      for (const p of pages) {
        if (!prev.has(p.uid)) next.add(p.uid);
      }
      return next;
    });
  };

  const handleApplyRange = (e: React.FormEvent) => {
    e.preventDefault();
    const indices = parsePageRangeInput(rangeInput, pages.length);
    const next = new Set<string>();
    for (const idx of indices) {
      if (pages[idx]) next.add(pages[idx].uid);
    }
    setSelectedUids(next);
  };

  // Action helpers operating on explicit list of UIDs
  const deletePagesByUid = useCallback(
    (uidsToDelete: Set<string>) => {
      if (uidsToDelete.size === 0) return;
      pushHistory(pages);
      setPages((prev) => prev.filter((p) => !uidsToDelete.has(p.uid)));
      setSelectedUids((prev) => {
        const next = new Set(prev);
        for (const uid of uidsToDelete) next.delete(uid);
        return next;
      });
    },
    [pages, pushHistory]
  );

  const rotatePagesByUid = useCallback(
    (uidsToRotate: Set<string>, delta: number) => {
      if (uidsToRotate.size === 0) return;
      pushHistory(pages);
      setPages((prev) =>
        prev.map((p) =>
          uidsToRotate.has(p.uid)
            ? { ...p, rotation: (p.rotation + delta + 360) % 360 }
            : p
        )
      );
    },
    [pages, pushHistory]
  );

  const duplicatePagesByUid = useCallback(
    (uidsToDup: Set<string>) => {
      if (uidsToDup.size === 0) return;
      pushHistory(pages);
      setPages((prev) => {
        const result: PdfPageItem[] = [];
        for (const p of prev) {
          result.push(p);
          if (uidsToDup.has(p.uid)) {
            result.push({
              ...p,
              uid: `${p.uid}-copy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            });
          }
        }
        return result;
      });
    },
    [pages, pushHistory]
  );

  const extractPagesByUid = useCallback(
    async (uidsToExtract: Set<string>, filenameSuffix = 'extracted') => {
      const targetPages = pages.filter((p) => uidsToExtract.has(p.uid));
      if (targetPages.length === 0) return;
      setExporting(true);
      setErrorMsg(null);
      try {
        const bytes = await buildPdfFromPages(targetPages, sources);
        triggerPdfDownload(bytes, `${outputName || 'document'}-${filenameSuffix}.pdf`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to extract pages.');
      } finally {
        setExporting(false);
      }
    },
    [outputName, pages, sources]
  );

  const handleExportAll = async () => {
    if (pages.length === 0) return;
    setExporting(true);
    setErrorMsg(null);
    try {
      const bytes = await buildPdfFromPages(pages, sources);
      triggerPdfDownload(bytes, outputName || 'merged-document');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to build final PDF.');
    } finally {
      setExporting(false);
    }
  };

  const handleRemoveSourceFile = (sourceId: string) => {
    pushHistory(pages);
    setPages((prev) => prev.filter((p) => p.sourceFileId !== sourceId));
    setSources((prev) => {
      const next = new Map(prev);
      next.delete(sourceId);
      return next;
    });
    setSelectedUids(new Set());
  };

  const handleClearAll = () => {
    if (pages.length > 0) pushHistory(pages);
    setPages([]);
    setSources(new Map());
    setSelectedUids(new Set());
    setRangeInput('');
  };

  // Drag & Drop Reordering
  const handleCardDragStart = (uid: string, e: React.DragEvent) => {
    setDraggedUid(uid);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', uid);
  };

  const handleCardDragOver = (uid: string, e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverUid !== uid) {
      setDragOverUid(uid);
    }
  };

  const handleCardDrop = (targetUid: string, e: React.DragEvent) => {
    e.preventDefault();
    const sourceUid = draggedUid || e.dataTransfer.getData('text/plain');
    setDraggedUid(null);
    setDragOverUid(null);
    if (!sourceUid || sourceUid === targetUid) return;

    // If dragging a page that is part of a multi-selection, move all selected pages as a block.
    const movingSet = selectedUids.has(sourceUid)
      ? selectedUids
      : new Set([sourceUid]);

    if (movingSet.has(targetUid)) return;

    pushHistory(pages);
    setPages((prev) => {
      const movingItems = prev.filter((p) => movingSet.has(p.uid));
      const remaining = prev.filter((p) => !movingSet.has(p.uid));
      const targetIndex = remaining.findIndex((p) => p.uid === targetUid);
      if (targetIndex === -1) return prev;
      const origSourceIndex = prev.findIndex((p) => p.uid === sourceUid);
      const origTargetIndex = prev.findIndex((p) => p.uid === targetUid);
      const insertAt = origSourceIndex < origTargetIndex ? targetIndex + 1 : targetIndex;
      return [
        ...remaining.slice(0, insertAt),
        ...movingItems,
        ...remaining.slice(insertAt),
      ];
    });
  };

  const movePageStep = (uid: string, delta: -1 | 1, e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = pages.findIndex((p) => p.uid === uid);
    const nextIdx = idx + delta;
    if (idx === -1 || nextIdx < 0 || nextIdx >= pages.length) return;
    pushHistory(pages);
    setPages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  // Right-click context menu handler
  const handleContextMenu = (uid: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // If user right-clicks a page outside current selection, switch selection to that page
    if (!selectedUids.has(uid)) {
      setSelectedUids(new Set([uid]));
      setLastClickedUid(uid);
    }

    const menuWidth = 230;
    const menuHeight = 290;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), targetUid: uid });
  };

  const openFullPreview = async (uid: string) => {
    const idx = pages.findIndex((p) => p.uid === uid);
    if (idx === -1) return;
    const item = pages[idx];
    const source = sources.get(item.sourceFileId);
    if (!source) return;

    setPreviewModal({
      uid,
      pageNumber: idx + 1,
      sourceName: item.sourceFileName,
      imageUrl: null,
      loading: true,
    });

    try {
      const imageUrl = await renderHighResPage(
        source.bytes,
        item.sourcePageIndex,
        item.rotation
      );
      setPreviewModal((prev) =>
        prev && prev.uid === uid ? { ...prev, imageUrl, loading: false } : prev
      );
    } catch {
      setPreviewModal((prev) =>
        prev && prev.uid === uid ? { ...prev, loading: false } : prev
      );
    }
  };

  const activeTargetSet = useMemo(() => {
    if (!contextMenu) return selectedUids;
    return selectedUids.has(contextMenu.targetUid)
      ? selectedUids
      : new Set([contextMenu.targetUid]);
  }, [contextMenu, selectedUids]);

  const sourceList = useMemo(() => Array.from(sources.values()), [sources]);

  return (
    <div
      className="space-y-5"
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
          void processFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Error banner */}
      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          <span>{errorMsg}</span>
          <button
            onClick={() => setErrorMsg(null)}
            className="rounded p-1 hover:bg-rose-900/50"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Upload Dropzone (expanded when empty, compact bar when pages loaded) */}
      {pages.length === 0 ? (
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
            Drop one or multiple PDF files here
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-400">
            Merge files, view every page, multi-select &amp; right-click to delete or extract pages,
            rotate, and drag-and-drop to reorder—100% locally in your browser.
          </p>
          <button
            type="button"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500"
          >
            <FilePlus2 className="h-4 w-4" />
            Choose PDF Files
          </button>
          {loadingStatus && (
            <p className="mt-4 text-sm font-medium text-indigo-300">{loadingStatus}</p>
          )}
        </div>
      ) : (
        <>
          {/* Source files summary strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">
                <Layers className="h-3.5 w-3.5" />
                Loaded PDFs ({sourceList.length}):
              </span>
              {sourceList.map((src) => (
                <span
                  key={src.id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${src.color}`}
                >
                  <span className="max-w-[180px] truncate" title={src.name}>
                    {src.name}
                  </span>
                  <span className="opacity-70">({src.pageCount}p)</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSourceFile(src.id)}
                    className="ml-0.5 rounded p-0.5 hover:bg-black/25"
                    title={`Remove all pages from ${src.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Add / Merge More PDFs
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                Clear All
              </button>
            </div>
          </div>

          {loadingStatus && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/40 px-4 py-2.5 text-sm text-indigo-200">
              {loadingStatus}
            </div>
          )}

          {/* Sticky Action & Selection Toolbar */}
          <div className="sticky top-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/95 p-3.5 shadow-xl backdrop-blur">
            {/* Left: Selection tools */}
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
                disabled={selectedUids.size === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5" />
                Clear ({selectedUids.size})
              </button>
              <button
                type="button"
                onClick={handleInvertSelection}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
              >
                Invert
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

              <div className="mx-1 h-5 w-px bg-slate-800" />

              {/* Bulk actions for selected pages */}
              <button
                type="button"
                disabled={selectedUids.size === 0 || exporting}
                onClick={() => void extractPagesByUid(selectedUids)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-35"
                title="Download selected pages as a separate PDF"
              >
                <FileOutput className="h-3.5 w-3.5" />
                Extract ({selectedUids.size})
              </button>
              <button
                type="button"
                disabled={selectedUids.size === 0}
                onClick={() => deletePagesByUid(selectedUids)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-35"
                title="Delete selected pages"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete ({selectedUids.size})
              </button>
              <button
                type="button"
                disabled={selectedUids.size === 0}
                onClick={() => rotatePagesByUid(selectedUids, -90)}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
                title="Rotate selected pages 90° left"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={selectedUids.size === 0}
                onClick={() => rotatePagesByUid(selectedUids, 90)}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
                title="Rotate selected pages 90° right"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={history.length === 0}
                onClick={handleUndo}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-35"
                title="Undo last page edit"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
            </div>

            {/* Right: Final Export */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={outputName}
                onChange={(e) => setOutputName(e.target.value)}
                aria-label="Output filename"
                className="w-40 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={exporting || pages.length === 0}
                onClick={() => void handleExportAll()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting ? 'Building PDF...' : `Download PDF (${pages.length}p)`}
              </button>
            </div>
          </div>

          {/* Helper hint */}
          <p className="text-xs text-slate-400">
            Tip: <strong>Click</strong> pages to multi-select (<strong>Shift+Click</strong> for range),{' '}
            <strong>Right-click</strong> any page preview to delete or extract, and{' '}
            <strong>Drag &amp; drop</strong> cards to reorder.
          </p>

          {/* Pages Thumbnail Grid */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {pages.map((page, index) => {
              const isSelected = selectedUids.has(page.uid);
              const isDragTarget = dragOverUid === page.uid && draggedUid !== page.uid;

              return (
                <div
                  key={page.uid}
                  draggable
                  onDragStart={(e) => handleCardDragStart(page.uid, e)}
                  onDragOver={(e) => handleCardDragOver(page.uid, e)}
                  onDragLeave={() => {
                    if (dragOverUid === page.uid) setDragOverUid(null);
                  }}
                  onDrop={(e) => handleCardDrop(page.uid, e)}
                  onDragEnd={() => {
                    setDraggedUid(null);
                    setDragOverUid(null);
                  }}
                  onClick={(e) => handlePageClick(page.uid, e)}
                  onContextMenu={(e) => handleContextMenu(page.uid, e)}
                  className={`group relative flex cursor-pointer flex-col rounded-xl border p-2 transition select-none ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/15 ring-2 ring-indigo-500/40'
                      : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
                  } ${isDragTarget ? 'ring-2 ring-amber-400 border-amber-400 scale-[1.02]' : ''}`}
                >
                  {/* Top overlay controls */}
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
                      #{index + 1}
                    </span>

                    <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => movePageStep(page.uid, -1, e)}
                        disabled={index === 0}
                        className="rounded p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        title="Move left"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => movePageStep(page.uid, 1, e)}
                        disabled={index === pages.length - 1}
                        className="rounded p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        title="Move right"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openFullPreview(page.uid);
                        }}
                        className="rounded p-1 text-slate-300 hover:bg-slate-800"
                        title="Inspect full page"
                      >
                        <Eye className="h-3 w-3" />
                      </button>
                    </div>

                    <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-slate-300" />
                  </div>

                  {/* Page preview image */}
                  <div className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg bg-slate-950">
                    <img
                      src={page.thumbnailUrl}
                      alt={`Page ${index + 1}`}
                      draggable={false}
                      style={{ transform: `rotate(${page.rotation}deg)` }}
                      className="max-h-full max-w-full object-contain transition-transform duration-150"
                    />
                  </div>

                  {/* Footer badge */}
                  <div className="mt-2 flex items-center justify-between gap-1 text-[11px] text-slate-400">
                    <span
                      className={`truncate rounded border px-1.5 py-0.5 text-[10px] ${page.sourceColor}`}
                      title={`${page.sourceFileName} (original p.${page.sourcePageIndex + 1})`}
                    >
                      {page.sourceFileName.length > 14
                        ? `${page.sourceFileName.slice(0, 11)}…`
                        : page.sourceFileName}{' '}
                      · p.{page.sourcePageIndex + 1}
                    </span>
                    {page.rotation !== 0 && (
                      <span className="shrink-0 text-[10px] text-amber-300">
                        {page.rotation}°
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-56 rounded-xl border border-slate-700 bg-slate-900 p-1.5 text-sm shadow-2xl"
        >
          <div className="px-2.5 py-1 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            {activeTargetSet.size > 1
              ? `${activeTargetSet.size} Pages Selected`
              : 'Page Actions'}
          </div>
          <button
            type="button"
            onClick={() => {
              const target = new Set(activeTargetSet);
              setContextMenu(null);
              void extractPagesByUid(target);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-emerald-300 hover:bg-slate-800"
          >
            <FileOutput className="h-4 w-4" />
            <span>
              Extract {activeTargetSet.size > 1 ? `${activeTargetSet.size} pages` : 'page'} as PDF
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = new Set(activeTargetSet);
              setContextMenu(null);
              deletePagesByUid(target);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-rose-300 hover:bg-slate-800"
          >
            <Trash2 className="h-4 w-4" />
            <span>
              Delete {activeTargetSet.size > 1 ? `${activeTargetSet.size} pages` : 'page'}
            </span>
          </button>

          <div className="my-1 h-px bg-slate-800" />

          <button
            type="button"
            onClick={() => {
              const target = new Set(activeTargetSet);
              setContextMenu(null);
              rotatePagesByUid(target, 90);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800"
          >
            <RotateCw className="h-4 w-4 text-slate-400" />
            <span>Rotate 90° Right</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = new Set(activeTargetSet);
              setContextMenu(null);
              rotatePagesByUid(target, -90);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4 text-slate-400" />
            <span>Rotate 90° Left</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = new Set(activeTargetSet);
              setContextMenu(null);
              duplicatePagesByUid(target);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800"
          >
            <CopyPlus className="h-4 w-4 text-slate-400" />
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const uid = contextMenu.targetUid;
              setContextMenu(null);
              void openFullPreview(uid);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-slate-800"
          >
            <Eye className="h-4 w-4 text-slate-400" />
            <span>Inspect Full Preview</span>
          </button>

          <div className="my-1 h-px bg-slate-800" />

          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              handleSelectAll();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-slate-300 hover:bg-slate-800"
          >
            <CheckSquare className="h-4 w-4 text-slate-400" />
            <span>Select All Pages</span>
          </button>
        </div>
      )}

      {/* Full Page Preview Modal */}
      {previewModal && (
        <div
          onClick={() => setPreviewModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="text-sm font-medium text-slate-100">
                Page #{previewModal.pageNumber}{' '}
                <span className="text-slate-400">· {previewModal.sourceName}</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-950 p-4">
              {previewModal.loading ? (
                <p className="text-sm text-slate-400">Rendering high-resolution preview...</p>
              ) : previewModal.imageUrl ? (
                <img
                  src={previewModal.imageUrl}
                  alt={`Page ${previewModal.pageNumber} full preview`}
                  className="max-h-[75vh] rounded shadow-lg"
                />
              ) : (
                <p className="text-sm text-rose-300">Unable to render preview.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
