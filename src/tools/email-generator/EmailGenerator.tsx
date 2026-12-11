import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_LOCAL_AI_MODEL,
  generateWithLocalAi,
  type LocalAiProgress,
} from '../../lib/localAiClient';
import {
  EMAIL_PURPOSES,
  generateInstantEmail,
  type EmailLength,
  type EmailPurpose,
  type EmailTone,
} from './emailGeneratorEngine';

type EngineMode = 'instant' | 'browser-ai';

const TONES: Array<{ id: EmailTone; label: string }> = [
  { id: 'professional', label: 'Professional' },
  { id: 'friendly', label: 'Friendly' },
  { id: 'concise', label: 'Concise' },
  { id: 'formal', label: 'Formal' },
  { id: 'persuasive', label: 'Persuasive' },
];

const LENGTHS: Array<{ id: EmailLength; label: string }> = [
  { id: 'short', label: 'Short' },
  { id: 'medium', label: 'Medium' },
  { id: 'detailed', label: 'Detailed' },
];

export const EmailGenerator: React.FC = () => {
  const [purpose, setPurpose] = useState<EmailPurpose>('follow-up');
  const [tone, setTone] = useState<EmailTone>('professional');
  const [length, setLength] = useState<EmailLength>('medium');
  const [engineMode, setEngineMode] = useState<EngineMode>('instant');

  const [recipient, setRecipient] = useState('Priya');
  const [sender, setSender] = useState('Manik');
  const [context, setContext] = useState(EMAIL_PURPOSES[0].sampleContext);
  const [callToAction, setCallToAction] = useState(EMAIL_PURPOSES[0].sampleCta);
  const [variationSeed, setVariationSeed] = useState(0);

  const initialDraft = useMemo(
    () =>
      generateInstantEmail({
        purpose: 'follow-up',
        tone: 'professional',
        length: 'medium',
        recipient: 'Priya',
        sender: 'Manik',
        context: EMAIL_PURPOSES[0].sampleContext,
        callToAction: EMAIL_PURPOSES[0].sampleCta,
        variationSeed: 0,
      }),
    []
  );

  const [subjects, setSubjects] = useState<string[]>(initialDraft.subjects);
  const [selectedSubjectIdx, setSelectedSubjectIdx] = useState(0);
  const [bodyText, setBodyText] = useState<string>(initialDraft.body);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiProgress, setAiProgress] = useState<LocalAiProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSubject, setCopiedSubject] = useState(false);
  const [copiedBody, setCopiedBody] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);

  const activeSubject = subjects[selectedSubjectIdx] ?? subjects[0] ?? '';

  const handlePurposeChange = (nextPurpose: EmailPurpose) => {
    setPurpose(nextPurpose);
    const meta = EMAIL_PURPOSES.find((p) => p.id === nextPurpose);
    const nextCtx = meta ? meta.sampleContext : context;
    const nextCta = meta ? meta.sampleCta : callToAction;
    if (meta) {
      setContext(meta.sampleContext);
      setCallToAction(meta.sampleCta);
    }

    if (engineMode === 'instant') {
      const draft = generateInstantEmail({
        purpose: nextPurpose,
        tone,
        length,
        recipient,
        sender,
        context: nextCtx,
        callToAction: nextCta,
        variationSeed,
      });
      setSubjects(draft.subjects);
      setSelectedSubjectIdx(0);
      setBodyText(draft.body);
    }
  };

  const handleGenerate = async (nextSeed = variationSeed) => {
    setErrorMsg(null);

    if (engineMode === 'instant') {
      const draft = generateInstantEmail({
        purpose,
        tone,
        length,
        recipient,
        sender,
        context,
        callToAction,
        variationSeed: nextSeed,
      });
      setSubjects(draft.subjects);
      setSelectedSubjectIdx(0);
      setBodyText(draft.body);
      return;
    }

    // Optional Browser AI Mode
    setAiLoading(true);
    setAiProgress({ status: 'Preparing local AI model...', progress: 0 });
    const purposeLabel = EMAIL_PURPOSES.find((p) => p.id === purpose)?.label ?? purpose;

    try {
      const { text } = await generateWithLocalAi({
        modelId: DEFAULT_LOCAL_AI_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'You write crisp office emails. Output 3 subject lines prefixed with "SUBJECT:" on separate lines, then "---", then the complete email body.',
          },
          {
            role: 'user',
            content: `Purpose: ${purposeLabel}\nTone: ${tone}\nLength: ${length}\nRecipient: ${
              recipient || 'Team'
            }\nSender: ${sender || 'Sender'}\nKey details: ${context}\nCall to action: ${callToAction}`,
          },
        ],
        maxNewTokens: length === 'short' ? 180 : length === 'medium' ? 280 : 380,
        temperature: 0.65,
        onProgress: (info) => setAiProgress(info),
      });

      const lines = text.split(/\r?\n/);
      const parsedSubjects = lines
        .filter((l) => /^subject\s*:/i.test(l))
        .map((l) => l.replace(/^subject\s*:\s*/i, '').trim())
        .filter(Boolean);

      const sepIndex = lines.findIndex((l) => l.trim() === '---');
      const parsedBody =
        sepIndex !== -1
          ? lines.slice(sepIndex + 1).join('\n').trim()
          : lines
              .filter((l) => !/^subject\s*:/i.test(l))
              .join('\n')
              .trim();

      if (parsedSubjects.length > 0) {
        setSubjects(parsedSubjects);
        setSelectedSubjectIdx(0);
      }
      if (parsedBody) {
        setBodyText(parsedBody);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI email generation failed.');
    } finally {
      setAiLoading(false);
      setAiProgress(null);
    }
  };

  const handleCopy = async (what: 'subject' | 'body' | 'all') => {
    if (what === 'subject') {
      await navigator.clipboard.writeText(activeSubject);
      setCopiedSubject(true);
      setTimeout(() => setCopiedSubject(false), 1600);
    } else if (what === 'body') {
      await navigator.clipboard.writeText(bodyText);
      setCopiedBody(true);
      setTimeout(() => setCopiedBody(false), 1600);
    } else {
      await navigator.clipboard.writeText(`Subject: ${activeSubject}\n\n${bodyText}`);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1600);
    }
  };

  const mailtoHref = `mailto:?subject=${encodeURIComponent(activeSubject)}&body=${encodeURIComponent(
    bodyText
  )}`;

  return (
    <div className="space-y-5">
      {/* Top Engine & Purpose Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {EMAIL_PURPOSES.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={aiLoading}
              onClick={() => handlePurposeChange(p.id)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                purpose === p.id
                  ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => setEngineMode('instant')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              engineMode === 'instant'
                ? 'bg-emerald-600 text-white'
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
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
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

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {aiLoading && aiProgress && (
        <div className="space-y-1.5 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-4">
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

      {/* Main Split Grid */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Brief & Controls */}
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-5">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
            <Mail className="h-4 w-4 text-indigo-400" />
            Email Brief &amp; Tone
          </h3>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs text-slate-400">
              <span>Recipient Name</span>
              <input
                type="text"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="e.g. Priya / Hiring Team"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-400">
              <span>Your Name</span>
              <input
                type="text"
                value={sender}
                onChange={(e) => setSender(e.target.value)}
                placeholder="e.g. Manik"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-slate-400">Tone</span>
            <div className="flex flex-wrap gap-1.5">
              {TONES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTone(t.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    tone === t.id
                      ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-slate-400">Length</span>
            <div className="grid grid-cols-3 gap-1.5">
              {LENGTHS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setLength(l.id)}
                  className={`rounded-lg border py-1.5 text-xs font-medium ${
                    length === l.id
                      ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1 text-xs text-slate-400">
            <span>Key Points / Context</span>
            <textarea
              value={context}
              onChange={(e) => setContext(e.target.value)}
              rows={4}
              placeholder="What is this email about? (Separate points with ; or new lines)"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1 text-xs text-slate-400">
            <span>Call to Action / Next Step</span>
            <input
              type="text"
              value={callToAction}
              onChange={(e) => setCallToAction(e.target.value)}
              placeholder="e.g. Please confirm by Friday 4 PM"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </label>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleGenerate(variationSeed)}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-45"
            >
              <Sparkles className="h-4 w-4" />
              {aiLoading ? 'Drafting...' : 'Generate Email'}
            </button>
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => {
                const next = variationSeed + 1;
                setVariationSeed(next);
                void handleGenerate(next);
              }}
              title="Generate another phrasing variation"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-45"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Vary
            </button>
          </div>
        </div>

        {/* Right: Subject Options + Editable Draft */}
        <div className="flex flex-col space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-7">
          {/* Subject Line Suggestions */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Subject Line Options (pick one)
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('subject')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
              >
                {copiedSubject ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedSubject ? 'Copied Subject' : 'Copy Subject'}
              </button>
            </div>

            <div className="space-y-1.5">
              {subjects.map((subj, idx) => (
                <button
                  key={`${idx}-${subj}`}
                  type="button"
                  onClick={() => setSelectedSubjectIdx(idx)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                    selectedSubjectIdx === idx
                      ? 'border-indigo-400 bg-indigo-500/15 font-medium text-indigo-100'
                      : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span className="truncate">{subj}</span>
                  {selectedSubjectIdx === idx && (
                    <span className="shrink-0 rounded-full bg-indigo-500/25 px-2 py-0.5 text-[10px] text-indigo-200">
                      Selected
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Email Body Editor */}
          <div className="flex flex-1 flex-col space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Email Body (editable)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={mailtoHref}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  <Send className="h-3 w-3" />
                  Open Mail App
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopy('body')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  {copiedBody ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedBody ? 'Copied Body' : 'Copy Body'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy('all')}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25"
                >
                  {copiedAll ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedAll ? 'Copied All' : 'Copy Subject + Body'}
                </button>
              </div>
            </div>

            <textarea
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              rows={13}
              className="w-full flex-1 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
