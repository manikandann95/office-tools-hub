import React, { useEffect, useMemo, useState } from 'react';
import {
  BookPlus,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  Cpu,
  Edit3,
  Eye,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_LOCAL_AI_MODEL,
  generateWithLocalAi,
  type LocalAiProgress,
} from '../../lib/localAiClient';
import {
  applyAllFixableIssues,
  applyIssueSuggestion,
  checkEnglishIndiaGrammar,
  type GrammarIssue,
  type IssueCategory,
} from './grammarEngine';

const SAMPLE_EN_IN_TEXT = `Myself Rahul Sharma. i am writing to inform you that we didn't went to the client office yesterday due to heavy rain, and we had to prepone the meeting by a hour.

Please revert back with the updated organization color scheme and let us discuss about the budget of 5 lakhs rupees. Kindly do the needful as soon as possible , we appreciate your support alot.`;

const CATEGORY_META: Record<
  IssueCategory,
  { label: string; badgeClass: string; underlineClass: string }
> = {
  grammar: {
    label: 'Grammar',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    underlineClass: 'bg-amber-500/20 border-b-2 border-amber-400 text-amber-100',
  },
  spelling: {
    label: 'Spelling',
    badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
    underlineClass: 'bg-rose-500/20 border-b-2 border-rose-400 text-rose-100',
  },
  'en-in-style': {
    label: 'IN/UK Spelling',
    badgeClass: 'border-violet-500/40 bg-violet-500/15 text-violet-200',
    underlineClass: 'bg-violet-500/20 border-b-2 border-violet-400 text-violet-100',
  },
  punctuation: {
    label: 'Punctuation',
    badgeClass: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
    underlineClass: 'bg-sky-500/20 border-b-2 border-sky-400 text-sky-100',
  },
  clarity: {
    label: 'Clarity (en-IN)',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
    underlineClass: 'bg-emerald-500/20 border-b-2 border-emerald-400 text-emerald-100',
  },
};

export const GrammarChecker: React.FC = () => {
  const [text, setText] = useState(SAMPLE_EN_IN_TEXT);
  const [enforceInUkSpelling, setEnforceInUkSpelling] = useState(true);
  const [checkClarity, setCheckClarity] = useState(true);
  const [customDict, setCustomDict] = useState<Set<string>>(() => new Set());
  const [ignoredIds, setIgnoredIds] = useState<Set<string>>(() => new Set());

  const [issues, setIssues] = useState<GrammarIssue[]>([]);
  const [checking, setChecking] = useState(false);
  const [filterCat, setFilterCat] = useState<IssueCategory | 'all'>('all');
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'split' | 'edit'>('split');
  const [copied, setCopied] = useState(false);

  // Optional Browser AI polish
  const [aiLoading, setAiLoading] = useState(false);
  const [aiProgress, setAiProgress] = useState<LocalAiProgress | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setChecking(true);
      void checkEnglishIndiaGrammar(text, {
        enforceInUkSpelling,
        checkClarity,
        customDictionary: customDict,
      })
        .then((found) => {
          if (!cancelled) {
            setIssues(found);
          }
        })
        .finally(() => {
          if (!cancelled) setChecking(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [checkClarity, customDict, enforceInUkSpelling, text]);

  const activeIssues = useMemo(
    () => issues.filter((it) => !ignoredIds.has(it.id)),
    [ignoredIds, issues]
  );

  const visibleIssues = useMemo(
    () =>
      filterCat === 'all'
        ? activeIssues
        : activeIssues.filter((it) => it.category === filterCat),
    [activeIssues, filterCat]
  );

  const countsByCategory = useMemo(() => {
    const map: Record<IssueCategory, number> = {
      grammar: 0,
      spelling: 0,
      'en-in-style': 0,
      punctuation: 0,
      clarity: 0,
    };
    for (const it of activeIssues) map[it.category]++;
    return map;
  }, [activeIssues]);

  const wordCount = useMemo(() => {
    const t = text.trim();
    return t ? t.split(/\s+/).length : 0;
  }, [text]);

  const handleApplyFix = (issue: GrammarIssue, replacement: string) => {
    setText((prev) => applyIssueSuggestion(prev, issue, replacement));
    setSelectedIssueId(null);
  };

  const handleFixAll = () => {
    const fixable = activeIssues.filter((it) => it.suggestions.length > 0);
    if (fixable.length === 0) return;
    setText((prev) => applyAllFixableIssues(prev, fixable));
    setSelectedIssueId(null);
  };

  const handleIgnoreIssue = (id: string) => {
    setIgnoredIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const handleAddToDictionary = (word: string) => {
    setCustomDict((prev) => {
      const next = new Set(prev);
      next.add(word.toLowerCase());
      return next;
    });
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleAiProofread = async () => {
    if (!text.trim()) return;
    setAiError(null);
    setAiLoading(true);
    setAiProgress({ status: 'Preparing local AI model...', progress: 0 });

    try {
      const { text: polished } = await generateWithLocalAi({
        modelId: DEFAULT_LOCAL_AI_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'You are an English (India) copy editor. Fix grammar, spelling (use Indian/British spelling like colour, organisation), and clarity while keeping the exact meaning and any names/numbers intact. Output ONLY the corrected text.',
          },
          {
            role: 'user',
            content: text.trim(),
          },
        ],
        maxNewTokens: Math.min(512, Math.max(140, Math.round(wordCount * 2))),
        temperature: 0.25,
        onProgress: (info) => setAiProgress(info),
      });

      if (polished.trim()) {
        setText(polished.trim());
        setIgnoredIds(new Set());
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI proofread failed.');
    } finally {
      setAiLoading(false);
      setAiProgress(null);
    }
  };

  // Build inline annotated preview segments
  const annotatedSegments = useMemo(() => {
    const sorted = [...activeIssues].sort((a, b) => a.start - b.start);
    const parts: Array<{ text: string; issue?: GrammarIssue }> = [];
    let cursor = 0;

    for (const issue of sorted) {
      if (issue.start < cursor) continue;
      if (issue.start > cursor) {
        parts.push({ text: text.slice(cursor, issue.start) });
      }
      parts.push({ text: text.slice(issue.start, issue.end), issue });
      cursor = issue.end;
    }
    if (cursor < text.length) {
      parts.push({ text: text.slice(cursor) });
    }
    return parts;
  }, [activeIssues, text]);

  const fixableCount = activeIssues.filter((it) => it.suggestions.length > 0).length;

  return (
    <div className="space-y-5">
      {/* Top Options & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <span className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-xs font-semibold text-indigo-200">
            Locale: English (India · en-IN)
          </span>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={enforceInUkSpelling}
              onChange={(e) => setEnforceInUkSpelling(e.target.checked)}
              className="h-4 w-4 accent-indigo-500"
            />
            <span>Prefer Indian/UK Spelling (colour, organisation)</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={checkClarity}
              onChange={(e) => setCheckClarity(e.target.checked)}
              className="h-4 w-4 accent-indigo-500"
            />
            <span>Clarity &amp; Phrasing Tips</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={fixableCount === 0 || aiLoading}
            onClick={handleFixAll}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Fix All ({fixableCount})
          </button>

          <button
            type="button"
            disabled={!text.trim() || aiLoading}
            onClick={() => void handleAiProofread()}
            title="Optional: Run local SmolLM2-360M AI proofreader in Web Worker"
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40"
          >
            <Cpu className="h-3.5 w-3.5" />
            {aiLoading ? 'AI Proofreading...' : 'AI Polish'}
          </button>

          <button
            type="button"
            disabled={!text}
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      {aiError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">
          {aiError}
        </div>
      )}

      {aiLoading && aiProgress && (
        <div className="space-y-1.5 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-3.5">
          <div className="flex items-center justify-between text-xs text-indigo-200">
            <span>{aiProgress.file ? `Loading ${aiProgress.file}` : aiProgress.status}</span>
            {typeof aiProgress.progress === 'number' && (
              <span>{Math.round(aiProgress.progress)}%</span>
            )}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
            <div
              className="h-full bg-indigo-500 transition-all"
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

      {/* Main Split Workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Editor + Annotated View */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ${
                    viewMode === 'split'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Editor + Highlighted View
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('edit')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ${
                    viewMode === 'edit'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Editor Only
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setText(SAMPLE_EN_IN_TEXT);
                    setIgnoredIds(new Set());
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
                >
                  Load en-IN Sample
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setText('');
                    setIgnoredIds(new Set());
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-950 p-1 text-slate-400 hover:text-rose-300"
                  title="Clear text"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setIgnoredIds(new Set());
              }}
              rows={viewMode === 'split' ? 7 : 14}
              placeholder="Write or paste your email, report, or essay in English (India)..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />

            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
              <span>
                {wordCount} words · {text.length} chars ·{' '}
                {checking ? 'Checking...' : `${activeIssues.length} suggestions`}
              </span>
              <span>Valid Indian terms (lakhs, crores, prepone, Aadhaar) accepted</span>
            </div>
          </div>

          {viewMode === 'split' && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                  Inline Issue Highlights (click any underlined word)
                </span>
              </div>
              <div className="min-h-[140px] rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-slate-200">
                {text ? (
                  annotatedSegments.map((seg, idx) =>
                    seg.issue ? (
                      <button
                        key={seg.issue.id}
                        type="button"
                        onClick={() => setSelectedIssueId(seg.issue!.id)}
                        title={seg.issue.message}
                        className={`rounded px-0.5 transition ${
                          CATEGORY_META[seg.issue.category].underlineClass
                        } ${selectedIssueId === seg.issue.id ? 'ring-2 ring-white/60' : ''}`}
                      >
                        {seg.text}
                      </button>
                    ) : (
                      <React.Fragment key={idx}>{seg.text}</React.Fragment>
                    )
                  )
                ) : (
                  <span className="text-slate-600">Annotated highlights will appear here...</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Issue Cards Sidebar */}
        <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-5">
          <div className="border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-white">
              Suggestions ({activeIssues.length})
            </h3>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFilterCat('all')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  filterCat === 'all'
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}
              >
                All ({activeIssues.length})
              </button>
              {(Object.keys(CATEGORY_META) as IssueCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCat(cat)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                    filterCat === cat
                      ? CATEGORY_META[cat].badgeClass
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  {CATEGORY_META[cat].label} ({countsByCategory[cat]})
                </button>
              ))}
            </div>
          </div>

          {visibleIssues.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-400" />
              <p className="text-sm font-medium text-slate-200">Looks clean!</p>
              <p className="mt-1 text-xs text-slate-400">
                No issues found for the active filters.
              </p>
            </div>
          ) : (
            <div className="mt-3 max-h-[540px] flex-1 space-y-2.5 overflow-y-auto pr-1">
              {visibleIssues.map((issue) => {
                const meta = CATEGORY_META[issue.category];
                const isSelected = selectedIssueId === issue.id;
                return (
                  <div
                    key={issue.id}
                    onClick={() => setSelectedIssueId(issue.id)}
                    className={`rounded-xl border p-3 text-xs transition ${
                      isSelected
                        ? 'border-indigo-400 bg-slate-950 ring-1 ring-indigo-400/50'
                        : 'border-slate-800 bg-slate-950/75 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {issue.category === 'spelling' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddToDictionary(issue.original);
                            }}
                            title="Add word to custom dictionary"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-slate-800 hover:text-indigo-300"
                          >
                            <BookPlus className="h-3 w-3" />
                            Add
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleIgnoreIssue(issue.id);
                          }}
                          className="rounded px-1.5 py-0.5 text-[10px] text-slate-500 hover:bg-slate-800 hover:text-slate-300"
                        >
                          Ignore
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 font-mono text-[11px] text-rose-300 line-through">
                      {issue.original}
                    </div>
                    <p className="mt-1 text-slate-300">{issue.message}</p>

                    {issue.suggestions.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {issue.suggestions.map((sug, sIdx) => (
                          <button
                            key={sIdx}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleApplyFix(issue, sug);
                            }}
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/30"
                          >
                            {sug}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
