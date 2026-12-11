import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Clock,
  Copy,
  Download,
  FileUp,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { triggerBlobDownload } from '../../lib/pdfWorker';
import { analyzeWordStats, transformTextCase } from './wordStatsEngine';

const SAMPLE_TEXT = `OfficeTools Hub helps teams edit PDFs, redact sensitive data, check Indian English grammar, and translate text directly inside the browser.

Because every file stays on your local device, sensitive HR forms, client contracts, and internal reports are never uploaded to third-party servers. Fast, private, and ready for everyday office work.`;

interface LimitPreset {
  id: string;
  label: string;
  unit: 'words' | 'chars';
  limit: number;
}

const LIMIT_PRESETS: LimitPreset[] = [
  { id: 'none', label: 'No Limit', unit: 'words', limit: 0 },
  { id: 'meta', label: 'SEO Meta (160 chars)', unit: 'chars', limit: 160 },
  { id: 'x-post', label: 'X / Tweet (280 chars)', unit: 'chars', limit: 280 },
  { id: 'linkedin', label: 'LinkedIn Post (3,000 chars)', unit: 'chars', limit: 3000 },
  { id: 'abstract', label: 'Executive Summary (250 words)', unit: 'words', limit: 250 },
  { id: 'essay', label: 'Article / Essay (1,000 words)', unit: 'words', limit: 1000 },
];

export const WordCounter: React.FC = () => {
  const [text, setText] = useState(SAMPLE_TEXT);
  const [excludeStopWords, setExcludeStopWords] = useState(true);
  const [ngramTab, setNgramTab] = useState<1 | 2 | 3>(1);
  const [limitPresetId, setLimitPresetId] = useState<string>('none');
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const stats = useMemo(
    () => analyzeWordStats(text, excludeStopWords),
    [excludeStopWords, text]
  );

  const activeLimit = useMemo(
    () => LIMIT_PRESETS.find((p) => p.id === limitPresetId) ?? LIMIT_PRESETS[0],
    [limitPresetId]
  );

  const limitProgress = useMemo(() => {
    if (!activeLimit || activeLimit.limit <= 0) return null;
    const current = activeLimit.unit === 'words' ? stats.words : stats.charsWithSpaces;
    const pct = Math.min(100, Math.round((current / activeLimit.limit) * 100));
    const over = current > activeLimit.limit;
    return { current, limit: activeLimit.limit, unit: activeLimit.unit, pct, over };
  }, [activeLimit, stats.charsWithSpaces, stats.words]);

  const activeKeywords =
    ngramTab === 1 ? stats.top1Words : ngramTab === 2 ? stats.top2Words : stats.top3Words;

  const handleUploadTextFile = async (file: File) => {
    const content = await file.text();
    setText(content);
  };

  const handleCopy = async () => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadTxt = () => {
    if (!text) return;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, 'document-text.txt');
  };

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.csv,.log,.json,text/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadTextFile(f);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Words', value: stats.words.toLocaleString(), accent: 'text-indigo-300' },
          {
            label: 'Characters',
            value: stats.charsWithSpaces.toLocaleString(),
            accent: 'text-emerald-300',
          },
          {
            label: 'No Spaces',
            value: stats.charsNoSpaces.toLocaleString(),
            accent: 'text-cyan-300',
          },
          { label: 'Sentences', value: stats.sentences.toLocaleString(), accent: 'text-amber-300' },
          {
            label: 'Paragraphs',
            value: stats.paragraphs.toLocaleString(),
            accent: 'text-violet-300',
          },
          {
            label: 'Unique Words',
            value: stats.uniqueWords.toLocaleString(),
            accent: 'text-rose-300',
          },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
          >
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              {card.label}
            </div>
            <div className={`mt-1 text-2xl font-bold ${card.accent}`}>{card.value}</div>
          </div>
        ))}
      </div>

      {/* Main Split Workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Text Input & Quick Actions */}
        <div className="flex flex-col space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-8">
          {/* Quick Utilities Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'upper', label: 'UPPERCASE' },
                  { id: 'lower', label: 'lowercase' },
                  { id: 'title', label: 'Title Case' },
                  { id: 'sentence', label: 'Sentence case' },
                  { id: 'clean-spaces', label: 'Clean Spaces' },
                ] as const
              ).map((action) => (
                <button
                  key={action.id}
                  type="button"
                  disabled={!text}
                  onClick={() => setText((prev) => transformTextCase(prev, action.id))}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-indigo-500/50 hover:text-white disabled:opacity-40"
                >
                  {action.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
              >
                <FileUp className="h-3 w-3" />
                Load File
              </button>
              <button
                type="button"
                onClick={() => setText(SAMPLE_TEXT)}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
              >
                Sample
              </button>
              <button
                type="button"
                onClick={() => setText('')}
                className="rounded-lg border border-slate-800 bg-slate-950 p-1 text-slate-400 hover:text-rose-300"
                title="Clear"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={14}
            placeholder="Start typing or paste your text here..."
            className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />

          {/* Goal / Limit Bar + Export Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-400">Target Limit:</span>
              <select
                value={limitPresetId}
                onChange={(e) => setLimitPresetId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                {LIMIT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!text}
                onClick={handleDownloadTxt}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                .txt
              </button>
              <button
                type="button"
                disabled={!text}
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Text'}
              </button>
            </div>
          </div>

          {limitProgress && (
            <div className="space-y-1 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className={limitProgress.over ? 'font-semibold text-rose-300' : 'text-slate-300'}>
                  {limitProgress.current.toLocaleString()} / {limitProgress.limit.toLocaleString()}{' '}
                  {limitProgress.unit}
                  {limitProgress.over
                    ? ` (${(limitProgress.current - limitProgress.limit).toLocaleString()} over limit)`
                    : ` (${(limitProgress.limit - limitProgress.current).toLocaleString()} remaining)`}
                </span>
                <span className="font-mono text-slate-400">{limitProgress.pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900">
                <div
                  className={`h-full transition-all ${
                    limitProgress.over
                      ? 'bg-rose-500'
                      : limitProgress.pct > 85
                        ? 'bg-amber-400'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${limitProgress.pct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Right: Reading Time, Readability & Keyword Density */}
        <div className="space-y-4 lg:col-span-4">
          {/* Time & Readability */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
              <Clock className="h-4 w-4 text-indigo-400" />
              Reading &amp; Readability
            </h3>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
                <span className="text-slate-400">Reading Time (200 wpm)</span>
                <span className="font-semibold text-slate-100">{stats.readingTimeLabel}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
                <span className="text-slate-400">Speaking Time (130 wpm)</span>
                <span className="font-semibold text-slate-100">{stats.speakingTimeLabel}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
                <span className="text-slate-400">Lines</span>
                <span className="font-semibold text-slate-100">{stats.lines.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
                <span className="text-slate-400">Avg. Word / Sentence</span>
                <span className="font-semibold text-slate-100">
                  {stats.avgWordLength} ch · {stats.avgSentenceLength} w
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Flesch Readability
                </span>
                <span className="font-semibold text-emerald-300">
                  {stats.readabilityScore !== null
                    ? `${stats.readabilityScore}/100 (${stats.readabilityLabel})`
                    : stats.readabilityLabel}
                </span>
              </div>
            </div>
          </div>

          {/* Keyword Density */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                <BarChart3 className="h-4 w-4 text-emerald-400" />
                Keyword Density
              </h3>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={excludeStopWords}
                  onChange={(e) => setExcludeStopWords(e.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                <span>Hide Stop Words</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
              {([1, 2, 3] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setNgramTab(n)}
                  className={`rounded-lg py-1 text-[11px] font-medium ${
                    ngramTab === n
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {n}× {n === 1 ? 'Word' : 'Words'}
                </button>
              ))}
            </div>

            {activeKeywords.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Enter more text to see keyword frequency.
              </p>
            ) : (
              <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {activeKeywords.map((kw) => (
                  <div
                    key={kw.phrase}
                    className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/70 px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate font-medium text-slate-200">{kw.phrase}</span>
                    <span className="ml-2 shrink-0 font-mono text-[11px] text-indigo-300">
                      {kw.count} ({kw.percentage}%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
