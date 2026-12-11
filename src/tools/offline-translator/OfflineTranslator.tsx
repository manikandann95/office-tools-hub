import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Globe,
  HardDriveDownload,
  Languages,
  OctagonX,
  Trash2,
  Zap,
} from 'lucide-react';
import { triggerBlobDownload } from '../../lib/pdfWorker';
import { translateOnlineFast } from './onlineTranslator';
import {
  preloadTranslatorModel,
  terminateTranslationWorker,
  translateOfflineText,
  type TranslationProgress,
} from './translationClient';
import {
  TRANSLATION_SAMPLES,
  TRANSLATOR_LANGUAGES,
} from './translatorLanguages';
import { NLLB_MODEL_ID } from './translationWorker';

type TranslatorMode = 'online' | 'offline';
type OnlineProvider = 'mymemory' | 'lingva';

function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export const OfflineTranslator: React.FC = () => {
  const [mode, setMode] = useState<TranslatorMode>('online');
  const [onlineProvider, setOnlineProvider] = useState<OnlineProvider>('mymemory');
  const [optionalEmail, setOptionalEmail] = useState('');

  const [srcLang, setSrcLang] = useState('eng_Latn');
  const [tgtLang, setTgtLang] = useState('tam_Taml');
  const [inputText, setInputText] = useState(TRANSLATION_SAMPLES[0].text);
  const [outputText, setOutputText] = useState('');
  const [lastInfo, setLastInfo] = useState<string | null>(null);

  const [modelReady, setModelReady] = useState(false);
  const [activeDevice, setActiveDevice] = useState<'webgpu' | 'wasm' | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<TranslationProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const groupedLanguages = useMemo(() => {
    const indian = TRANSLATOR_LANGUAGES.filter((l) => l.group === 'Indian & English');
    const global = TRANSLATOR_LANGUAGES.filter((l) => l.group === 'Global');
    return { indian, global };
  }, []);

  const langByCode = useMemo(() => {
    const map = new Map<string, (typeof TRANSLATOR_LANGUAGES)[number]>();
    for (const l of TRANSLATOR_LANGUAGES) map.set(l.code, l);
    return map;
  }, []);

  const handleSwapLanguages = () => {
    const prevSrc = srcLang;
    setSrcLang(tgtLang);
    setTgtLang(prevSrc);
    if (outputText.trim()) {
      setInputText(outputText);
      setOutputText('');
    }
  };

  const handleCancelOffline = () => {
    terminateTranslationWorker();
    setBusy(false);
    setProgress(null);
    setModelReady(false);
    setLastInfo('Offline AI worker stopped and memory freed.');
  };

  const handlePreload = async () => {
    setErrorMsg(null);
    setLastInfo(null);
    setBusy(true);
    setProgress({ status: 'Downloading & caching NLLB-200 model...' });
    try {
      const device = await preloadTranslatorModel((p) => setProgress(p));
      setModelReady(true);
      setActiveDevice(device);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load translation model.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleTranslate = async () => {
    if (!inputText.trim()) return;
    if (srcLang === tgtLang) {
      setOutputText(inputText);
      return;
    }

    setErrorMsg(null);
    setLastInfo(null);
    setBusy(true);

    if (mode === 'online') {
      const srcIso = langByCode.get(srcLang)?.iso ?? 'en';
      const tgtIso = langByCode.get(tgtLang)?.iso ?? 'ta';
      setProgress({ status: 'Translating online...' });

      try {
        const { text, providerUsed } = await translateOnlineFast(inputText, srcIso, tgtIso, {
          provider: onlineProvider,
          email: optionalEmail,
          onProgress: (cur, tot) =>
            setProgress({
              status: `Translating chunk ${cur}/${tot}...`,
              progress: Math.round((cur / Math.max(1, tot)) * 100),
            }),
        });
        setOutputText(text);
        setLastInfo(`Translated instantly via ${providerUsed}`);
      } catch (err) {
        console.error(err);
        setErrorMsg(
          err instanceof Error
            ? `Online translation failed: ${err.message}`
            : 'Online translation failed. Check your internet connection or try the other provider.'
        );
      } finally {
        setBusy(false);
        setProgress(null);
      }
      return;
    }

    // Offline NLLB-200 Mode
    setProgress({
      status: modelReady
        ? 'Translating locally...'
        : 'Downloading NLLB-200 model (heavy on first run)...',
    });

    try {
      const { text, device } = await translateOfflineText(
        inputText,
        srcLang,
        tgtLang,
        (p) => setProgress(p)
      );
      setModelReady(true);
      setActiveDevice(device);
      setOutputText(text);
      setLastInfo(`Translated 100% locally (${device.toUpperCase()})`);
    } catch (err) {
      console.error(err);
      setErrorMsg(
        err instanceof Error
          ? `Translation error: ${err.message}`
          : 'Failed to run offline AI translation.'
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleCopy = async () => {
    if (!outputText) return;
    await navigator.clipboard.writeText(outputText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadTxt = () => {
    if (!outputText) return;
    const blob = new Blob([outputText], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `translation-${tgtLang}.txt`);
  };

  return (
    <div className="space-y-5">
      {/* Mode & Language Controls */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          {/* Online vs Offline Toggle */}
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode('online')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === 'online'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              Instant Online (0 MB · Fast)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode('offline')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === 'offline'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              Offline AI (Local NLLB-200)
            </button>
          </div>

          {mode === 'online' ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <Globe className="h-3.5 w-3.5 text-emerald-400" />
              <select
                value={onlineProvider}
                disabled={busy}
                onChange={(e) => setOnlineProvider(e.target.value as OnlineProvider)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="mymemory">MyMemory API (CORS-safe, auto-fallback)</option>
                <option value="lingva">Lingva Translate (auto-fallback)</option>
              </select>
              {onlineProvider === 'mymemory' && (
                <input
                  type="email"
                  value={optionalEmail}
                  disabled={busy}
                  onChange={(e) => setOptionalEmail(e.target.value)}
                  placeholder="Optional email (50k chars/day)"
                  className="w-48 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {modelReady ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Cached Ready {activeDevice ? `(${activeDevice.toUpperCase()})` : ''}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePreload()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-45"
                >
                  <HardDriveDownload className="h-3.5 w-3.5" />
                  Pre-download Model
                </button>
              )}
            </div>
          )}
        </div>

        {mode === 'offline' && !modelReady && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong>Heavy Local Model Warning:</strong> <code>{NLLB_MODEL_ID}</code> downloads
              ~400–600 MB on first use and uses significant RAM/CPU in the browser. For instant
              zero-lag translation, use <strong>Instant Online</strong> above.
            </span>
          </div>
        )}

        {/* Language Pickers */}
        <div className="grid gap-3 sm:grid-cols-11 sm:items-end">
          <div className="space-y-1 sm:col-span-5">
            <label className="text-xs font-medium text-slate-400">Source Language</label>
            <select
              value={srcLang}
              disabled={busy}
              onChange={(e) => setSrcLang(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-medium text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <optgroup label="Indian Languages & English">
                {groupedLanguages.indian.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} — {lang.nativeName}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Global Languages">
                {groupedLanguages.global.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} — {lang.nativeName}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="flex justify-center sm:col-span-1">
            <button
              type="button"
              disabled={busy}
              onClick={handleSwapLanguages}
              title="Swap source & target languages"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:border-indigo-400 hover:text-white disabled:opacity-40"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-1 sm:col-span-5">
            <label className="text-xs font-medium text-slate-400">Target Language</label>
            <select
              value={tgtLang}
              disabled={busy}
              onChange={(e) => setTgtLang(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-medium text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <optgroup label="Indian Languages & English">
                {groupedLanguages.indian.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} — {lang.nativeName}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Global Languages">
                {groupedLanguages.global.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} — {lang.nativeName}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {busy && progress && (
        <div className="space-y-2 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-indigo-200">
            <span>
              {progress.file ? `Downloading ${progress.file}` : progress.status}
              {progress.device ? ` (${progress.device.toUpperCase()})` : ''}
            </span>
            <div className="flex items-center gap-3">
              {typeof progress.progress === 'number' && (
                <span>{Math.round(progress.progress)}%</span>
              )}
              {mode === 'offline' && (
                <button
                  type="button"
                  onClick={handleCancelOffline}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/35"
                >
                  <OctagonX className="h-3.5 w-3.5" />
                  Stop &amp; Free RAM
                </button>
              )}
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900">
            <div
              className="h-full bg-indigo-500 transition-all duration-150"
              style={{
                width: `${
                  typeof progress.progress === 'number'
                    ? Math.max(5, Math.round(progress.progress))
                    : 35
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Dual Pane Text Areas */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Source Text */}
        <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Source Text
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {TRANSLATION_SAMPLES.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSrcLang(s.srcLang);
                    setInputText(s.text);
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600"
                >
                  {s.label}
                </button>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setInputText('');
                  setOutputText('');
                }}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1 text-slate-400 hover:text-rose-300"
                title="Clear"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            rows={10}
            placeholder="Enter or paste text to translate..."
            className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {countWords(inputText)} words · {inputText.length} chars
            </span>

            <button
              type="button"
              disabled={busy || !inputText.trim()}
              onClick={() => void handleTranslate()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-45"
            >
              <Languages className="h-4 w-4" />
              {busy
                ? 'Translating...'
                : mode === 'online'
                  ? 'Translate Now'
                  : 'Translate Offline'}
            </button>
          </div>
        </div>

        {/* Translated Output */}
        <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Translated Output
            </span>
            <div className="flex items-center gap-1.5">
              {outputText && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
                  >
                    <Download className="h-3 w-3" />
                    .txt
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25"
                  >
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </>
              )}
            </div>
          </div>

          <textarea
            readOnly
            value={outputText}
            rows={10}
            placeholder="Your translation will appear here..."
            className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-emerald-200 placeholder:text-slate-600 focus:outline-none"
          />

          <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {countWords(outputText)} words · {outputText.length} chars
            </span>
            <span className="text-emerald-300">
              {lastInfo ??
                (mode === 'online'
                  ? 'Instant online translation (zero model download)'
                  : 'Runs locally inside a background Web Worker')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
