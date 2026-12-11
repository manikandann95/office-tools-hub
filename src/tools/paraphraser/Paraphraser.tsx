import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Cpu,
  Eye,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_LOCAL_AI_MODEL,
  generateWithLocalAi,
  type LocalAiProgress,
} from '../../lib/localAiClient';
import {
  buildDiffFromTexts,
  instantParaphrase,
  type DiffSegment,
  type ParaphraseTone,
} from './paraphraseEngine';

type ParaphraseEngineMode = 'instant' | 'browser-ai';

const TONES: Array<{ id: ParaphraseTone; label: string; hint: string }> = [
  { id: 'standard', label: 'Standard', hint: 'Balanced everyday clarity' },
  { id: 'formal', label: 'Formal', hint: 'Professional & executive tone' },
  { id: 'concise', label: 'Concise', hint: 'Shorter, trims filler words' },
  { id: 'fluency', label: 'Fluency', hint: 'Smoother natural flow' },
  { id: 'creative', label: 'Creative', hint: 'Expressive & vivid phrasing' },
];

const SAMPLE_TEXT =
  'In order to improve our team workflow at this point in time, we need to make sure everyone uses the new system. Due to the fact that there are a lot of manual steps, we should check the current process and fix any big problems fast.';

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export const Paraphraser: React.FC = () => {
  const [inputText, setInputText] = useState(SAMPLE_TEXT);
  const [outputText, setOutputText] = useState('');
  const [diffSegments, setDiffSegments] = useState<DiffSegment[]>([]);
  const [changesCount, setChangesCount] = useState(0);

  const [tone, setTone] = useState<ParaphraseTone>('standard');
  const [engineMode, setEngineMode] = useState<ParaphraseEngineMode>('instant');
  const [intensity, setIntensity] = useState(0.75);
  const [variationSeed, setVariationSeed] = useState(0);
  const [keepWordsInput, setKeepWordsInput] = useState('');
  const [showDiffHighlight, setShowDiffHighlight] = useState(true);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiProgress, setAiProgress] = useState<LocalAiProgress | null>(null);
  const [activeDevice, setActiveDevice] = useState<'webgpu' | 'wasm' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const keepWordsList = useMemo(
    () =>
      keepWordsInput
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean),
    [keepWordsInput]
  );

  const runInstant = (nextSeed: number, nextTone: ParaphraseTone = tone) => {
    setErrorMsg(null);
    const res = instantParaphrase(inputText, nextTone, intensity, nextSeed, keepWordsList);
    setOutputText(res.output);
    setDiffSegments(res.segments);
    setChangesCount(res.changesCount);
  };

  const runBrowserAi = async () => {
    const trimmed = inputText.trim();
    if (!trimmed) return;

    setErrorMsg(null);
    setAiLoading(true);
    setAiProgress({ status: 'Preparing local AI model...', progress: 0 });

    const toneInstruction: Record<ParaphraseTone, string> = {
      standard: 'Rewrite clearly and naturally while keeping the exact original meaning.',
      formal: 'Rewrite in a polished, formal, professional business tone.',
      concise: 'Rewrite as concisely as possible, removing fluff while keeping all facts.',
      fluency: 'Rewrite for smooth grammar, readability, and natural sentence flow.',
      creative: 'Rewrite with fresh, engaging, expressive wording while preserving meaning.',
    };

    const keepNote =
      keepWordsList.length > 0
        ? ` Keep these exact terms unchanged: ${keepWordsList.join(', ')}.`
        : '';

    try {
      const { text, device } = await generateWithLocalAi({
        modelId: DEFAULT_LOCAL_AI_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'You are an expert editor. Paraphrase the user text accurately. Output ONLY the rewritten text with no preamble, quotes, or explanation.',
          },
          {
            role: 'user',
            content: `${toneInstruction[tone]}${keepNote}\n\nText:\n${trimmed}`,
          },
        ],
        maxNewTokens: Math.min(512, Math.max(120, Math.round(countWords(trimmed) * 2.2))),
        temperature: tone === 'creative' ? 0.8 : 0.55,
        onProgress: (info) => setAiProgress(info),
      });

      setActiveDevice(device);
      const cleaned = text.replace(/^["']|["']$/g, '').trim();
      const diff = buildDiffFromTexts(trimmed, cleaned);
      setOutputText(diff.output);
      setDiffSegments(diff.segments);
      setChangesCount(diff.changesCount);
    } catch (err) {
      console.error(err);
      setErrorMsg(
        err instanceof Error
          ? `Local AI failed: ${err.message}`
          : 'Local AI model failed to load or run.'
      );
    } finally {
      setAiLoading(false);
      setAiProgress(null);
    }
  };

  const handleParaphrase = (regenerate = false) => {
    if (!inputText.trim()) return;
    if (engineMode === 'browser-ai') {
      void runBrowserAi();
      return;
    }
    const nextSeed = regenerate ? variationSeed + 1 : variationSeed;
    if (regenerate) setVariationSeed(nextSeed);
    runInstant(nextSeed);
  };

  const handleToneClick = (newTone: ParaphraseTone) => {
    setTone(newTone);
    if (engineMode === 'instant' && inputText.trim() && outputText) {
      runInstant(variationSeed, newTone);
    }
  };

  const handleSwap = () => {
    if (!outputText.trim()) return;
    setInputText(outputText);
    setOutputText('');
    setDiffSegments([]);
    setChangesCount(0);
  };

  const handleCopy = async () => {
    if (!outputText) return;
    await navigator.clipboard.writeText(outputText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Engine & Tone Bar */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Tone Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            {TONES.map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={aiLoading}
                onClick={() => handleToneClick(t.id)}
                title={t.hint}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  tone === t.id
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Engine Selector */}
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => setEngineMode('instant')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                engineMode === 'instant'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              Instant (0 MB)
            </button>
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => setEngineMode('browser-ai')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                engineMode === 'browser-ai'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              Browser AI (SmolLM2)
            </button>
          </div>
        </div>

        {/* Sub-controls */}
        <div className="grid gap-3 border-t border-slate-800 pt-3 md:grid-cols-12 md:items-center">
          {engineMode === 'instant' ? (
            <div className="flex items-center gap-3 md:col-span-5">
              <span className="shrink-0 text-xs text-slate-400">
                Rewrite Intensity ({Math.round(intensity * 100)}%)
              </span>
              <input
                type="range"
                min={0.25}
                max={1}
                step={0.05}
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>
          ) : (
            <div className="text-xs text-slate-400 md:col-span-5">
              <span className="inline-flex items-center gap-1.5 text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" />
                Runs <code>{DEFAULT_LOCAL_AI_MODEL}</code> locally in a Web Worker
                {activeDevice ? ` (${activeDevice.toUpperCase()})` : ''}. First run downloads &amp;
                caches the model (~220 MB).
              </span>
            </div>
          )}

          <div className="md:col-span-5">
            <input
              type="text"
              value={keepWordsInput}
              onChange={(e) => setKeepWordsInput(e.target.value)}
              placeholder="Keep words unchanged (comma-separated, e.g. Fortinet, Q4)"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end md:col-span-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={showDiffHighlight}
                onChange={(e) => setShowDiffHighlight(e.target.checked)}
                className="h-4 w-4 accent-indigo-500"
              />
              <span>Highlight Diff</span>
            </label>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {aiLoading && aiProgress && (
        <div className="space-y-2 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-indigo-200">
            <span>
              {aiProgress.file ? `Loading ${aiProgress.file}` : aiProgress.status}
              {aiProgress.device ? ` (${aiProgress.device.toUpperCase()})` : ''}
            </span>
            {typeof aiProgress.progress === 'number' && (
              <span>{Math.round(aiProgress.progress)}%</span>
            )}
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900">
            <div
              className="h-full bg-indigo-500 transition-all duration-150"
              style={{
                width: `${
                  typeof aiProgress.progress === 'number'
                    ? Math.max(5, Math.round(aiProgress.progress))
                    : 40
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Dual Pane Input / Output */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Original Input */}
        <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Original Text
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInputText(SAMPLE_TEXT)}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
              >
                Sample
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputText('');
                  setOutputText('');
                  setDiffSegments([]);
                  setChangesCount(0);
                }}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1 text-slate-400 hover:text-rose-300"
                title="Clear text"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            rows={12}
            placeholder="Paste or type your paragraph here..."
            className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {countWords(inputText)} words · {inputText.length} chars
            </span>

            <button
              type="button"
              disabled={aiLoading || !inputText.trim()}
              onClick={() => handleParaphrase(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-45"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {aiLoading
                ? 'Generating...'
                : engineMode === 'browser-ai'
                  ? 'Paraphrase with AI'
                  : 'Paraphrase'}
            </button>
          </div>
        </div>

        {/* Paraphrased Output */}
        <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Paraphrased Output
            </span>
            <div className="flex items-center gap-1.5">
              {outputText && (
                <>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => handleParaphrase(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
                    title="Generate another variation"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Vary
                  </button>
                  <button
                    type="button"
                    onClick={handleSwap}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
                    title="Move output to input to iterate further"
                  >
                    <ArrowLeftRight className="h-3 w-3" />
                    Swap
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

          {showDiffHighlight && outputText ? (
            <div className="min-h-[260px] flex-1 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-100 whitespace-pre-wrap">
              {diffSegments.map((seg, i) =>
                seg.changed ? (
                  <span
                    key={i}
                    className="rounded bg-emerald-500/20 px-1 py-0.5 text-emerald-200 underline decoration-emerald-400/50 underline-offset-2"
                  >
                    {seg.text}
                  </span>
                ) : (
                  <React.Fragment key={i}>{seg.text}</React.Fragment>
                )
              )}
            </div>
          ) : (
            <textarea
              value={outputText}
              onChange={(e) => {
                setOutputText(e.target.value);
                const d = buildDiffFromTexts(inputText, e.target.value);
                setDiffSegments(d.segments);
                setChangesCount(d.changesCount);
              }}
              rows={12}
              placeholder="Your rewritten text will appear here..."
              className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              {countWords(outputText)} words · {outputText.length} chars
              {outputText ? ` · ${changesCount} words changed` : ''}
            </span>
            {outputText && showDiffHighlight && (
              <button
                type="button"
                onClick={() => setShowDiffHighlight(false)}
                className="inline-flex items-center gap-1 text-indigo-300 hover:underline"
              >
                <Eye className="h-3 w-3" />
                Switch to editable plain text
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
