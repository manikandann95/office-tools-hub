import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Home,
  Lock,
  Menu,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { terminateLocalAiWorker } from './lib/localAiClient';
import { terminateTranslationWorker } from './tools/offline-translator/translationClient';
import { OFFICE_TOOLS, ToolMeta } from './tools/registry';
import { PdfManipulator } from './tools/pdf-manipulator/PdfManipulator';
import { PdfToDocx } from './tools/pdf-to-docx/PdfToDocx';
import { PdfToImage } from './tools/pdf-to-image/PdfToImage';
import { Paraphraser } from './tools/paraphraser/Paraphraser';
import { PiiRedactor } from './tools/pii-redactor/PiiRedactor';
import { GrammarChecker } from './tools/grammar-checker/GrammarChecker';
import { OfflineTranslator } from './tools/offline-translator/OfflineTranslator';
import { ImageConverter } from './tools/image-converter/ImageConverter';
import { ImageCropper } from './tools/image-cropper/ImageCropper';
import { TextToDiagram } from './tools/text-to-diagram/TextToDiagram';
import { ImageToText } from './tools/image-to-text/ImageToText';
import { WordCounter } from './tools/word-counter/WordCounter';
import { EmailGenerator } from './tools/email-generator/EmailGenerator';
import { CalendarGenerator } from './tools/calendar-generator/CalendarGenerator';
import { QrCodeGenerator } from './tools/qr-generator/QrCodeGenerator';
import { ImageToPdf } from './tools/image-to-pdf/ImageToPdf';
import { PdfEditor } from './tools/pdf-editor/PdfEditor';

function getToolIdFromHash(): string | null {
  const hash = window.location.hash.replace(/^#\/?/, '').trim();
  if (!hash || hash === '/') return null;
  return hash;
}

export const App: React.FC = () => {
  const [activeToolId, setActiveToolId] = useState<string | null>(() => getToolIdFromHash());
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);

  useEffect(() => {
    const onHashChange = () => setActiveToolId(getToolIdFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Automatically release heavy NLLB-200 translator worker RAM when navigating away.
  useEffect(() => {
    if (activeToolId !== 'offline-translator') {
      terminateTranslationWorker();
    }
  }, [activeToolId]);

  const handleFreeAiMemoryAndCache = async () => {
    terminateLocalAiWorker();
    terminateTranslationWorker();
    try {
      if ('caches' in window) {
        await caches.delete('transformers-cache');
      }
      setCleanupNotice('Unloaded AI workers & cleared cached models.');
    } catch {
      setCleanupNotice('Unloaded active AI workers.');
    }
    setTimeout(() => setCleanupNotice(null), 3500);
  };

  const navigateTo = (toolId: string | null) => {
    window.location.hash = toolId ? `#/${toolId}` : '#/';
    setActiveToolId(toolId);
    setMobileMenuOpen(false);
  };

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return OFFICE_TOOLS;
    return OFFICE_TOOLS.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.badge.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const activeTool: ToolMeta | undefined = useMemo(
    () => OFFICE_TOOLS.find((t) => t.id === activeToolId),
    [activeToolId]
  );

  const renderToolContent = (tool: ToolMeta) => {
    if (tool.id === 'pdf-manipulator') {
      return <PdfManipulator />;
    }
    if (tool.id === 'pdf-to-docx') {
      return <PdfToDocx />;
    }
    if (tool.id === 'pdf-to-image') {
      return <PdfToImage />;
    }
    if (tool.id === 'paraphraser') {
      return <Paraphraser />;
    }
    if (tool.id === 'pii-redactor') {
      return <PiiRedactor />;
    }
    if (tool.id === 'grammar-checker') {
      return <GrammarChecker />;
    }
    if (tool.id === 'offline-translator') {
      return <OfflineTranslator />;
    }
    if (tool.id === 'image-converter') {
      return <ImageConverter />;
    }
    if (tool.id === 'image-cropper') {
      return <ImageCropper />;
    }
    if (tool.id === 'text-to-diagram') {
      return <TextToDiagram />;
    }
    if (tool.id === 'image-to-text') {
      return <ImageToText />;
    }
    if (tool.id === 'word-counter') {
      return <WordCounter />;
    }
    if (tool.id === 'email-generator') {
      return <EmailGenerator />;
    }
    if (tool.id === 'calendar-generator') {
      return <CalendarGenerator />;
    }
    if (tool.id === 'qr-generator') {
      return <QrCodeGenerator />;
    }
    if (tool.id === 'image-to-pdf') {
      return <ImageToPdf />;
    }
    if (tool.id === 'pdf-editor') {
      return <PdfEditor />;
    }
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800 text-slate-400">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="text-lg font-semibold text-slate-100">
          Tool ({tool.code}) — {tool.name}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
          This tool is queued in your roadmap and will be built next in sequence.
        </p>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100 lg:flex-row print:bg-white">
      {/* Mobile Header */}
      <header className="flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 py-3 lg:hidden print:hidden">
        <button
          type="button"
          onClick={() => navigateTo(null)}
          className="flex items-center gap-2 font-semibold text-white"
        >
          <Sparkles className="h-5 w-5 text-indigo-400" />
          <span>OfficeTools Hub</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="rounded-lg border border-slate-800 p-2 text-slate-300"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-0 z-40 flex' : 'hidden'
        } w-full flex-col border-r border-slate-800 bg-slate-950 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 print:hidden`}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <button
            type="button"
            onClick={() => navigateTo(null)}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600/20 text-indigo-400 ring-1 ring-indigo-500/30">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">OfficeTools Hub</div>
              <div className="text-[11px] text-slate-400">100% Client-Side · GitHub Pages</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search */}
        <div className="p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tools..."
              className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          <button
            type="button"
            onClick={() => navigateTo(null)}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
              !activeToolId
                ? 'bg-indigo-600/20 text-indigo-300 ring-1 ring-indigo-500/30'
                : 'text-slate-300 hover:bg-slate-900'
            }`}
          >
            <Home className="h-4 w-4" />
            <span>All Office Tools ({OFFICE_TOOLS.length})</span>
          </button>

          <div className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            1. Office Tools
          </div>

          {filteredTools.map((tool) => {
            const isActive = activeToolId === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => navigateTo(tool.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                  isActive
                    ? 'bg-indigo-600/20 font-medium text-indigo-200 ring-1 ring-indigo-500/30'
                    : tool.ready
                      ? 'text-slate-200 hover:bg-slate-900'
                      : 'text-slate-500 hover:bg-slate-900/60'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[10px] font-semibold text-slate-400 ring-1 ring-slate-800">
                    {tool.code}
                  </span>
                  <span className="truncate">{tool.name}</span>
                </span>
                {tool.ready ? (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                    Live
                  </span>
                ) : (
                  <span className="shrink-0 text-[10px] text-slate-600">Soon</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-slate-800 px-4 py-3 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Zero Server Uploads</span>
          </div>
          <p className="text-[10px] text-slate-500">
            Files stay on your device via WebAssembly &amp; Browser APIs.
          </p>
          <button
            type="button"
            onClick={() => void handleFreeAiMemoryAndCache()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[10px] font-medium text-slate-300 hover:border-rose-500/40 hover:text-rose-200"
          >
            <Trash2 className="h-3 w-3" />
            Unload AI &amp; Clear Model Cache
          </button>
          {cleanupNotice && (
            <p className="text-[10px] text-emerald-300">{cleanupNotice}</p>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 px-4 py-6 sm:px-8 lg:py-8 print:p-0">
        <div className="mx-auto max-w-7xl print:max-w-none">
          {activeTool ? (
            <div className="space-y-6 print:space-y-0">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-5 print:hidden">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-xs font-semibold text-indigo-300">
                      {activeTool.category} · {activeTool.code})
                    </span>
                    <span className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-xs text-slate-400">
                      {activeTool.badge}
                    </span>
                  </div>
                  <h1 className="mt-2 text-2xl font-bold tracking-tight text-white">
                    {activeTool.name}
                  </h1>
                  <p className="mt-1 text-sm text-slate-400">{activeTool.description}</p>
                </div>

                <button
                  type="button"
                  onClick={() => navigateTo(null)}
                  className="rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  ← All Tools
                </button>
              </div>

              {renderToolContent(activeTool)}
            </div>
          ) : (
            <div className="space-y-8">
              {/* Hero */}
              <div className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 p-6 sm:p-8">
                <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  100% Browser-Based · Private · Static GitHub Pages
                </div>
                <h1 className="mt-4 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  Office Tools Suite
                </h1>
                <p className="mt-2 max-w-2xl text-sm text-slate-300">
                  Free, zero-signup, privacy-first office utilities running directly in your browser.
                  Click any live tool below to start.
                </p>
              </div>

              {/* Tool Cards Grid */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => navigateTo(tool.id)}
                    className={`flex flex-col justify-between rounded-2xl border p-5 text-left transition ${
                      tool.ready
                        ? 'border-slate-800 bg-slate-900/70 hover:border-indigo-500/60 hover:bg-slate-900'
                        : 'border-slate-800/60 bg-slate-900/30 opacity-65 hover:opacity-90'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                          <FileText className="h-3.5 w-3.5" />
                          Tool {tool.code})
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            tool.ready
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {tool.ready ? 'Ready' : 'Coming Soon'}
                        </span>
                      </div>
                      <h2 className="mt-3 text-base font-semibold text-white">{tool.name}</h2>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                        {tool.description}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-[11px] text-slate-400">
                      <span>{tool.badge}</span>
                      <span className="text-indigo-300">
                        {tool.ready ? 'Open Tool →' : 'Queued'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default App;
