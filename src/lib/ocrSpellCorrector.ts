import nspell, { type NSpellInstance } from 'nspell';

export interface OcrCorrection {
  id: string;
  original: string;
  corrected: string;
  pageNumber?: number;
}

export interface SpellCorrectResult {
  text: string;
  corrections: OcrCorrection[];
}

// Supplementary formal, corporate, and office terms not always present in en_US Hunspell.
const SUPPLEMENTARY_WORDS = [
  'upgradation',
  'upgradations',
  'acknowledgement',
  'intimation',
  'reverification',
  'rectification',
  'disbursement',
  'disbursements',
  'reimbursement',
  'reimbursements',
  'workflow',
  'workflows',
  'deliverable',
  'deliverables',
  'onboarding',
  'offboarding',
  'customizable',
  'scalable',
  'scalability',
  'actionable',
  'streamline',
  'streamlined',
  'timeline',
  'timelines',
  'stakeholder',
  'stakeholders',
  'compliance',
  'reconciliation',
  'authorization',
  'authorisation',
  'authentication',
  'implementation',
  'documentation',
  'configuration',
  'optimization',
  'synchronization',
  'notification',
  'verification',
  'specification',
  'specifications',
  'annexure',
  'corrigendum',
  'memorandum',
  'signatory',
  'sanctioned',
  'sanctioning',
  'provisional',
  'expedite',
  'expedited',
  'facilitate',
  'facilitated',
  'undertaking',
  'jurisdiction',
  'remuneration',
  'emoluments',
  'superannuation',
  'increment',
  'increments',
  'demotion',
  'appraisal',
  'appraisals',
  'milestone',
  'milestones',
  'dashboard',
  'analytics',
  'metadata',
  'username',
  'password',
  'timestamp',
  'hyperlink',
  'spreadsheet',
];

// Tech, cybersecurity, software, and enterprise brand names that must NEVER be "autocorrected".
const PROTECTED_BRAND_WORDS = [
  'fortinet',
  'fortigate',
  'fortimanager',
  'fortianalyzer',
  'forticlient',
  'fortiswitch',
  'fortiap',
  'cisco',
  'paloalto',
  'crowdstrike',
  'sentinelone',
  'splunk',
  'datadog',
  'cloudflare',
  'zscaler',
  'sophos',
  'sonicwall',
  'checkpoint',
  'juniper',
  'aruba',
  'ubiquiti',
  'mikrotik',
  'vmware',
  'citrix',
  'kubernetes',
  'docker',
  'terraform',
  'ansible',
  'jenkins',
  'github',
  'gitlab',
  'bitbucket',
  'microsoft',
  'azure',
  'google',
  'amazon',
  'oracle',
  'salesforce',
  'servicenow',
  'workday',
  'intune',
  'defender',
  'linux',
  'ubuntu',
  'redhat',
  'debian',
  'centos',
  'nginx',
  'apache',
  'postgresql',
  'mongodb',
  'redis',
  'elastic',
  'kibana',
  'grafana',
  'prometheus',
  'wireshark',
  'python',
  'typescript',
  'javascript',
  'nextjs',
  'tailwind',
  'jira',
  'confluence',
  'slack',
  'zoom',
];

// Visual character confusions typical in Tesseract OCR.
const VISUAL_CHAR_GROUPS: string[][] = [
  ['r', 'v'],
  ['c', 'e'],
  ['i', 'l', '1'],
  ['o', '0', 'q'],
  ['n', 'h', 'u'],
  ['a', 'd', 'o'],
  ['b', 'h', '6'],
  ['s', '5', '$'],
  ['g', '9', 'q'],
  ['t', 'f', 'l'],
  ['p', 'b'],
  ['k', 'x'],
  ['w', 'v'],
];

const VISUAL_MULTI_REPLACEMENTS: Array<[RegExp, string]> = [
  [/rn/g, 'm'],
  [/m/g, 'rn'],
  [/vv/g, 'w'],
  [/w/g, 'vv'],
  [/cl/g, 'd'],
  [/ii/g, 'u'],
  [/ri/g, 'n'],
  [/li/g, 'h'],
  [/0/g, 'o'],
  [/1/g, 'l'],
  [/5/g, 's'],
];

interface LoadedSpellContext {
  spell: NSpellInstance;
  wordsByLength: Map<number, string[]>;
  protectedSet: Set<string>;
}

let cachedContextPromise: Promise<LoadedSpellContext> | null = null;

function areVisualConfusions(a: string, b: string): boolean {
  if (a === b) return true;
  for (const group of VISUAL_CHAR_GROUPS) {
    if (group.includes(a) && group.includes(b)) return true;
  }
  return false;
}

async function getSpellContext(): Promise<LoadedSpellContext> {
  if (!cachedContextPromise) {
    cachedContextPromise = (async () => {
      const [affRes, dicRes] = await Promise.all([
        fetch('./dictionaries/en/index.aff'),
        fetch('./dictionaries/en/index.dic'),
      ]);

      if (!affRes.ok || !dicRes.ok) {
        throw new Error('Failed to load offline English spell-check dictionary.');
      }

      const [affText, dicText] = await Promise.all([affRes.text(), dicRes.text()]);
      const spell = nspell(affText, dicText);

      const wordsByLength = new Map<number, string[]>();
      const addToBucket = (rawWord: string) => {
        const clean = rawWord.trim();
        if (!clean || !/^[a-zA-Z]+$/.test(clean) || clean.length < 3) return;
        const lower = clean.toLowerCase();
        const len = lower.length;
        let bucket = wordsByLength.get(len);
        if (!bucket) {
          bucket = [];
          wordsByLength.set(len, bucket);
        }
        bucket.push(lower);
      };

      const lines = dicText.split(/\r?\n/);
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const slashIdx = line.indexOf('/');
        const baseWord = slashIdx === -1 ? line : line.slice(0, slashIdx);
        addToBucket(baseWord);
      }

      for (const extra of SUPPLEMENTARY_WORDS) {
        spell.add(extra);
        addToBucket(extra);
      }

      const protectedSet = new Set(PROTECTED_BRAND_WORDS);
      for (const brand of PROTECTED_BRAND_WORDS) {
        spell.add(brand);
      }

      return { spell, wordsByLength, protectedSet };
    })();
  }

  return cachedContextPromise;
}

/**
 * Computes an OCR-weighted edit distance where visually similar substitutions
 * (like 'v' <-> 'r') cost 0.42 instead of 1.0.
 */
function ocrWeightedDistance(src: string, target: string): number {
  const m = src.length;
  const n = target.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const a = src[i - 1];
      const b = target[j - 1];
      if (a === b) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        const subCost = areVisualConfusions(a, b) ? 0.42 : 1.0;
        const insertCost = 0.85;
        const deleteCost = 0.95;
        dp[i][j] = Math.min(
          dp[i - 1][j - 1] + subCost,
          dp[i][j - 1] + insertCost,
          dp[i - 1][j] + deleteCost
        );
      }
    }
  }

  return dp[m][n];
}

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) i++;
  return i;
}

function commonSuffixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

function isInOrderSubsequence(needle: string, haystack: string): boolean {
  if (needle.length > haystack.length) return false;
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (needle[i] === haystack[j]) i++;
  }
  return i === needle.length;
}

function applyOriginalCase(original: string, replacement: string): string {
  if (original === original.toUpperCase()) {
    return replacement.toUpperCase();
  }
  if (
    original[0] === original[0].toUpperCase() &&
    original.slice(1) === original.slice(1).toLowerCase()
  ) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Checks whether a candidate passes strict, conservative OCR repair criteria
 * so genuine software/brand/proper names (like "Fortinet") are never rewritten.
 */
function isSafeOcrCandidate(
  lower: string,
  cand: string,
  isTitleCased: boolean
): { accepted: boolean; score: number } {
  const dist = ocrWeightedDistance(lower, cand);
  const prefixLen = commonPrefixLength(lower, cand);
  const suffixLen = commonSuffixLength(lower, cand);
  const subseq = isInOrderSubsequence(lower, cand);
  const lenDiff = cand.length - lower.length;

  // Case 1: Strict OCR visual-confusion / single-glyph fix (e.g. "veputation" -> "reputation")
  const isTightVisualFix = dist <= (isTitleCased ? 0.88 : 0.95);

  // Case 2: Strict OCR squash/dropped-letter repair (e.g. "Upgraion" -> "Upgradation")
  // Requires every recognized letter to exist in-order inside the dictionary word,
  // AND strong matching prefix (>= 3) + suffix (>= 2) with bounded length gap.
  const isStrictSquashFix =
    lower.length >= 6 &&
    subseq &&
    prefixLen >= 3 &&
    suffixLen >= 2 &&
    lenDiff >= 1 &&
    lenDiff <= 3;

  if (!isTightVisualFix && !isStrictSquashFix) {
    return { accepted: false, score: Number.POSITIVE_INFINITY };
  }

  const score =
    dist -
    Math.min(5, prefixLen) * 0.14 -
    Math.min(4, suffixLen) * 0.16 -
    (subseq ? 0.35 : 0);

  return { accepted: true, score };
}

function findBestOcrCorrection(
  word: string,
  ctx: LoadedSpellContext,
  customIgnoreSet: Set<string>
): string | null {
  if (word.length < 4) return null;
  if (!/^[a-zA-Z]+$/.test(word)) return null;
  if (word === word.toUpperCase()) return null;

  const lower = word.toLowerCase();

  // Never alter protected brands/software names or user-ignored words
  if (ctx.protectedSet.has(lower) || customIgnoreSet.has(lower)) {
    return null;
  }

  // Already a valid word in original or lowercase form
  if (ctx.spell.correct(word) || ctx.spell.correct(lower)) {
    return null;
  }

  const isTitleCased =
    word[0] === word[0].toUpperCase() &&
    word.slice(1) === word.slice(1).toLowerCase();

  const candidateSet = new Set<string>();

  // 1. Multi-char visual replacements (e.g. rn -> m, cl -> d, vv -> w)
  for (const [pattern, repl] of VISUAL_MULTI_REPLACEMENTS) {
    const mutated = lower.replace(pattern, repl);
    if (mutated !== lower && ctx.spell.correct(mutated)) {
      candidateSet.add(mutated);
    }
  }

  // 2. Single-char visual confusion substitutions
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    for (const group of VISUAL_CHAR_GROUPS) {
      if (!group.includes(ch)) continue;
      for (const alt of group) {
        if (alt === ch || !/^[a-z]$/.test(alt)) continue;
        const mutated = lower.slice(0, i) + alt + lower.slice(i + 1);
        if (ctx.spell.correct(mutated)) {
          candidateSet.add(mutated);
        }
      }
    }
  }

  // 3. Hunspell suggestions (filtered strictly by isSafeOcrCandidate below; only used on lowercase or 1-edit visual)
  for (const s of ctx.spell.suggest(lower)) {
    if (/^[a-z]+$/.test(s)) candidateSet.add(s);
  }

  // 4. Deep OCR-squash search (catches dropped multi-letter sequences like "Upgraion" -> "Upgradation")
  if (lower.length >= 6) {
    const minLen = lower.length + 1;
    const maxLen = lower.length + 3;
    const prefix3 = lower.slice(0, 3);
    const suffix2 = lower.slice(-2);

    for (let len = minLen; len <= maxLen; len++) {
      const bucket = ctx.wordsByLength.get(len);
      if (!bucket) continue;
      for (const dictWord of bucket) {
        if (dictWord.startsWith(prefix3) && dictWord.endsWith(suffix2)) {
          candidateSet.add(dictWord);
        }
      }
    }
  }

  if (candidateSet.size === 0) return null;

  let bestCandidate: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidateSet) {
    const verdict = isSafeOcrCandidate(lower, cand, isTitleCased);
    if (verdict.accepted && verdict.score < bestScore) {
      bestScore = verdict.score;
      bestCandidate = cand;
    }
  }

  if (!bestCandidate) return null;

  const finalWord = applyOriginalCase(word, bestCandidate);
  return finalWord === word ? null : finalWord;
}

/**
 * Post-processes OCR-recognized text to conservatively autocorrect obvious OCR errors
 * (e.g., "veputation" -> "reputation", "Upgraion" -> "Upgradation") while preserving
 * proper nouns, software/brand names (e.g., "Fortinet"), URLs, emails, and acronyms.
 */
export async function autocorrectOcrText(
  text: string,
  pageNumber?: number,
  customIgnoreWords: string[] = []
): Promise<SpellCorrectResult> {
  if (!text.trim()) {
    return { text, corrections: [] };
  }

  const ctx = await getSpellContext();
  const customIgnoreSet = new Set(
    customIgnoreWords.map((w) => w.trim().toLowerCase()).filter(Boolean)
  );
  const corrections: OcrCorrection[] = [];

  const tokenRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|https?:\/\/\S+|[a-zA-Z]+|[^a-zA-Z]+)/g;
  const parts = text.match(tokenRegex);
  if (!parts) return { text, corrections: [] };

  const output = parts.map((token, idx) => {
    if (token.includes('@') || token.startsWith('http')) {
      return token;
    }

    if (!/^[a-zA-Z]+$/.test(token)) {
      return token;
    }

    const prev = parts[idx - 1] ?? '';
    const next = parts[idx + 1] ?? '';
    if (prev.endsWith("'") || prev.endsWith('’') || next.startsWith("'") || next.startsWith('’')) {
      return token;
    }

    const fixed = findBestOcrCorrection(token, ctx, customIgnoreSet);
    if (fixed) {
      corrections.push({
        id: `corr-${pageNumber ?? 0}-${idx}-${token}`,
        original: token,
        corrected: fixed,
        pageNumber,
      });
      return fixed;
    }

    return token;
  });

  return {
    text: output.join(''),
    corrections,
  };
}
