export type ParaphraseTone = 'standard' | 'formal' | 'concise' | 'fluency' | 'creative';

export interface DiffSegment {
  text: string;
  changed: boolean;
}

export interface InstantParaphraseResult {
  output: string;
  segments: DiffSegment[];
  changesCount: number;
}

// Phrase-level rewrites applied before word-level synonym variation.
const PHRASE_RULES: Record<ParaphraseTone, Array<[RegExp, string]>> = {
  standard: [
    [/\bin order to\b/gi, 'to'],
    [/\bdue to the fact that\b/gi, 'because'],
    [/\bat this point in time\b/gi, 'currently'],
    [/\ba lot of\b/gi, 'many'],
    [/\bin the event that\b/gi, 'if'],
    [/\bfor the purpose of\b/gi, 'for'],
    [/\bwith regard to\b/gi, 'regarding'],
    [/\bmake sure\b/gi, 'ensure'],
    [/\bfind out\b/gi, 'discover'],
    [/\bput off\b/gi, 'postpone'],
    [/\bget rid of\b/gi, 'remove'],
    [/\btake a look at\b/gi, 'review'],
  ],
  formal: [
    [/\bcan't\b/gi, 'cannot'],
    [/\bwon't\b/gi, 'will not'],
    [/\bdon't\b/gi, 'do not'],
    [/\bdoesn't\b/gi, 'does not'],
    [/\bdidn't\b/gi, 'did not'],
    [/\bisn't\b/gi, 'is not'],
    [/\baren't\b/gi, 'are not'],
    [/\bit's\b/gi, 'it is'],
    [/\bwe're\b/gi, 'we are'],
    [/\bthey're\b/gi, 'they are'],
    [/\ba lot of\b/gi, 'a substantial number of'],
    [/\bkind of\b/gi, 'somewhat'],
    [/\bsort of\b/gi, 'somewhat'],
    [/\bmake sure\b/gi, 'ensure'],
    [/\bfind out\b/gi, 'ascertain'],
    [/\bset up\b/gi, 'establish'],
    [/\btalk about\b/gi, 'discuss'],
    [/\blook into\b/gi, 'investigate'],
    [/\bhelp out\b/gi, 'assist'],
    [/\bbut\b/gi, 'however'],
    [/\bso\b/gi, 'therefore'],
    [/\bplus\b/gi, 'additionally'],
  ],
  concise: [
    [/\bin order to\b/gi, 'to'],
    [/\bdue to the fact that\b/gi, 'because'],
    [/\bowing to the fact that\b/gi, 'since'],
    [/\bat this point in time\b/gi, 'now'],
    [/\bat the present time\b/gi, 'now'],
    [/\bin the near future\b/gi, 'soon'],
    [/\bfor the purpose of\b/gi, 'for'],
    [/\bin the event that\b/gi, 'if'],
    [/\bwith the exception of\b/gi, 'except'],
    [/\bprior to\b/gi, 'before'],
    [/\bsubsequent to\b/gi, 'after'],
    [/\buntil such time as\b/gi, 'until'],
    [/\bis able to\b/gi, 'can'],
    [/\bare able to\b/gi, 'can'],
    [/\bhas the ability to\b/gi, 'can'],
    [/\bmake a decision\b/gi, 'decide'],
    [/\bconduct an investigation\b/gi, 'investigate'],
    [/\bgive an indication of\b/gi, 'indicate'],
    [/\bvery important\b/gi, 'crucial'],
    [/\bvery big\b/gi, 'huge'],
    [/\bvery small\b/gi, 'tiny'],
    [/\breally good\b/gi, 'excellent'],
    [/\bcompletely eliminate\b/gi, 'eliminate'],
    [/\bbasically\s+/gi, ''],
    [/\bactually\s+/gi, ''],
  ],
  fluency: [
    [/\bin order to\b/gi, 'so as to'],
    [/\bdue to the fact that\b/gi, 'since'],
    [/\bat this point in time\b/gi, 'right now'],
    [/\bas a matter of fact\b/gi, 'in reality'],
    [/\bmake sure\b/gi, 'make certain'],
    [/\ba lot of\b/gi, 'numerous'],
    [/\bin addition to\b/gi, 'alongside'],
    [/\bon the other hand\b/gi, 'conversely'],
  ],
  creative: [
    [/\bvery good\b/gi, 'remarkable'],
    [/\bvery bad\b/gi, 'dreadful'],
    [/\bvery fast\b/gi, 'blazingly quick'],
    [/\bvery important\b/gi, 'pivotal'],
    [/\ba lot of\b/gi, 'a wealth of'],
    [/\bin order to\b/gi, 'with the aim of'],
    [/\bstart\b/gi, 'embark on'],
    [/\bfinish\b/gi, 'bring to a close'],
    [/\bshow\b/gi, 'illustrate'],
    [/\bthink about\b/gi, 'reflect on'],
  ],
};

// Tone-aware single-word synonym map (kept carefully grammatical so swaps preserve part of speech).
const SYNONYMS_BY_TONE: Record<ParaphraseTone, Record<string, string[]>> = {
  standard: {
    improve: ['enhance', 'strengthen', 'refine'],
    help: ['assist', 'support', 'aid'],
    use: ['utilize', 'apply', 'employ'],
    make: ['create', 'produce', 'build'],
    important: ['key', 'essential', 'significant'],
    fast: ['quick', 'swift', 'rapid'],
    big: ['large', 'substantial', 'major'],
    small: ['compact', 'modest', 'minor'],
    good: ['effective', 'solid', 'strong'],
    bad: ['poor', 'weak', 'subpar'],
    need: ['require', 'call for'],
    give: ['provide', 'offer', 'deliver'],
    get: ['obtain', 'acquire', 'receive'],
    show: ['demonstrate', 'highlight', 'display'],
    change: ['modify', 'adjust', 'update'],
    check: ['verify', 'inspect', 'review'],
    fix: ['resolve', 'repair', 'correct'],
    problem: ['issue', 'challenge', 'obstacle'],
    plan: ['strategy', 'roadmap', 'approach'],
    team: ['group', 'crew', 'squad'],
    work: ['operate', 'function', 'perform'],
    simple: ['straightforward', 'clear', 'uncomplicated'],
    complex: ['intricate', 'detailed', 'multifaceted'],
    clear: ['evident', 'transparent', 'lucid'],
    start: ['begin', 'initiate', 'launch'],
    end: ['conclude', 'complete', 'finalize'],
  },
  formal: {
    improve: ['enhance', 'elevate', 'optimize'],
    help: ['assist', 'facilitate', 'support'],
    use: ['utilize', 'employ', 'leverage'],
    make: ['produce', 'construct', 'formulate'],
    important: ['paramount', 'vital', 'critical'],
    fast: ['expeditious', 'prompt', 'rapid'],
    big: ['considerable', 'substantial', 'extensive'],
    small: ['minimal', 'modest', 'nominal'],
    good: ['commendable', 'exemplary', 'satisfactory'],
    bad: ['deficient', 'inadequate', 'unsatisfactory'],
    need: ['require', 'necessitate'],
    give: ['furnish', 'provide', 'submit'],
    get: ['acquire', 'obtain', 'procure'],
    show: ['demonstrate', 'illustrate', 'indicate'],
    change: ['amend', 'modify', 'revise'],
    check: ['examine', 'verify', 'audit'],
    fix: ['rectify', 'remediate', 'resolve'],
    problem: ['discrepancy', 'issue', 'impediment'],
    plan: ['proposal', 'initiative', 'framework'],
    ask: ['request', 'inquire'],
    tell: ['inform', 'notify', 'advise'],
    buy: ['purchase', 'procure'],
    send: ['transmit', 'dispatch', 'forward'],
    keep: ['retain', 'preserve', 'maintain'],
    start: ['commence', 'initiate'],
    end: ['conclude', 'terminate'],
  },
  concise: {
    utilize: ['use'],
    demonstrate: ['show'],
    facilitate: ['aid', 'help'],
    approximately: ['about'],
    consequently: ['so'],
    additionally: ['also'],
    however: ['but'],
    therefore: ['so'],
    sufficient: ['enough'],
    requirements: ['needs'],
    assistance: ['help'],
    modification: ['change'],
    information: ['details'],
    immediately: ['now'],
    currently: ['now'],
    endeavor: ['try'],
    purchase: ['buy'],
    obtain: ['get'],
    provide: ['give'],
    commence: ['start'],
    terminate: ['end'],
  },
  fluency: {
    improve: ['polish', 'strengthen', 'refine'],
    help: ['guide', 'support', 'assist'],
    use: ['apply', 'adopt', 'work with'],
    make: ['craft', 'build', 'create'],
    important: ['meaningful', 'vital', 'noteworthy'],
    fast: ['smooth', 'prompt', 'swift'],
    good: ['well-crafted', 'effective', 'capable'],
    bad: ['flawed', 'unhelpful', 'weak'],
    show: ['reveal', 'convey', 'illustrate'],
    change: ['adjust', 'adapt', 'reshape'],
    check: ['review', 'confirm', 'look over'],
    fix: ['clear up', 'resolve', 'mend'],
    problem: ['concern', 'hurdle', 'issue'],
    clear: ['easy to follow', 'plain', 'lucid'],
    start: ['kick off', 'begin', 'open'],
    end: ['wrap up', 'close', 'conclude'],
  },
  creative: {
    improve: ['elevate', 'transform', 'revitalize'],
    help: ['empower', 'champion', 'bolster'],
    use: ['harness', 'tap into', 'wield'],
    make: ['forge', 'sculpt', 'craft'],
    important: ['pivotal', 'defining', 'indispensable'],
    fast: ['brisk', 'energetic', 'nimble'],
    big: ['expansive', 'monumental', 'sweeping'],
    small: ['subtle', 'delicate', 'compact'],
    good: ['outstanding', 'inspired', 'brilliant'],
    bad: ['dismal', 'lackluster', 'bleak'],
    show: ['illuminate', 'unveil', 'showcase'],
    change: ['reinvent', 'reshape', 'reimagine'],
    problem: ['puzzle', 'bottleneck', 'hurdle'],
    plan: ['blueprint', 'vision', 'game plan'],
    idea: ['concept', 'spark', 'insight'],
    start: ['spark', 'ignite', 'launch'],
    end: ['culminate', 'wrap up', 'seal'],
  },
};

function matchCasing(template: string, replacement: string): string {
  if (!template) return replacement;
  if (template === template.toUpperCase() && template.length > 1) {
    return replacement.toUpperCase();
  }
  if (template[0] === template[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function computeWordDiff(original: string, rewritten: string): {
  segments: DiffSegment[];
  changesCount: number;
} {
  const origWords = original.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const origCounts = new Map<string, number>();
  for (const w of origWords) {
    origCounts.set(w, (origCounts.get(w) ?? 0) + 1);
  }

  const tokens = rewritten.match(/([a-zA-Z0-9']+|[^a-zA-Z0-9']+)/g) ?? [rewritten];
  const segments: DiffSegment[] = [];
  let changesCount = 0;

  for (const tok of tokens) {
    if (/^[a-zA-Z0-9']+$/.test(tok)) {
      const lower = tok.toLowerCase();
      const remaining = origCounts.get(lower) ?? 0;
      if (remaining > 0) {
        origCounts.set(lower, remaining - 1);
        segments.push({ text: tok, changed: false });
      } else {
        changesCount++;
        segments.push({ text: tok, changed: true });
      }
    } else {
      segments.push({ text: tok, changed: false });
    }
  }

  return { segments, changesCount };
}

/**
 * Performs fast, deterministic, zero-download client-side paraphrasing using
 * phrase rules and tone-aware synonym selection.
 */
export function instantParaphrase(
  input: string,
  tone: ParaphraseTone,
  intensity = 0.7, // 0.25 .. 1.0
  variationSeed = 0,
  keepWords: string[] = []
): InstantParaphraseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { output: '', segments: [], changesCount: 0 };
  }

  const keepSet = new Set(keepWords.map((w) => w.trim().toLowerCase()).filter(Boolean));
  let working = input;

  // 1. Apply phrase-level rewrites unless protected words are inside the match
  for (const [pattern, replacement] of PHRASE_RULES[tone]) {
    working = working.replace(pattern, (match) => {
      const matchWords = match.toLowerCase().split(/\s+/);
      if (matchWords.some((w) => keepSet.has(w))) return match;
      return matchCasing(match, replacement);
    });
  }

  // 2. Clean extra whitespace created by removals (like concise mode removing filler words)
  working = working.replace(/ {2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1');

  // 3. Apply tone-matched synonym substitutions respecting protected words & intensity
  const dict = SYNONYMS_BY_TONE[tone];
  const parts = working.match(/([a-zA-Z]+|[^a-zA-Z]+)/g) ?? [working];
  let wordCounter = 0;

  const rewrittenParts = parts.map((token, idx) => {
    if (!/^[a-zA-Z]+$/.test(token)) return token;
    const lower = token.toLowerCase();
    if (keepSet.has(lower)) return token;

    // Skip URLs/emails/apostrophe fragments
    const prev = parts[idx - 1] ?? '';
    const next = parts[idx + 1] ?? '';
    if (prev.endsWith('@') || prev.endsWith("'") || next.startsWith("'")) return token;

    const candidates = dict[lower];
    if (!candidates || candidates.length === 0) return token;

    wordCounter++;
    // Deterministic hash controlled by intensity & variationSeed so "Regenerate" gives fresh variations
    const hash = (wordCounter * 37 + idx * 13 + variationSeed * 19) % 100;
    if (hash / 100 >= intensity) return token;

    const picked = candidates[(wordCounter + variationSeed) % candidates.length];
    return matchCasing(token, picked);
  });

  const output = rewrittenParts.join('').trim();
  const { segments, changesCount } = computeWordDiff(input, output);
  return { output, segments, changesCount };
}

export function buildDiffFromTexts(original: string, rewritten: string): InstantParaphraseResult {
  const { segments, changesCount } = computeWordDiff(original, rewritten);
  return { output: rewritten, segments, changesCount };
}
