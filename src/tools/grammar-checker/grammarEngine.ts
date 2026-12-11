import nspell, { type NSpellInstance } from 'nspell';
import {
  CONSONANT_SOUND_VOWEL_PREFIXES,
  EN_IN_VALID_WORDS,
  SILENT_H_WORDS,
  US_TO_IN_SPELLINGS,
} from './enInLexicon';

export type IssueCategory = 'grammar' | 'spelling' | 'punctuation' | 'clarity' | 'en-in-style';

export interface GrammarIssue {
  id: string;
  ruleId: string;
  category: IssueCategory;
  start: number;
  end: number;
  original: string;
  message: string;
  suggestions: string[];
}

export interface GrammarCheckOptions {
  enforceInUkSpelling: boolean;
  checkClarity: boolean;
  customDictionary: Set<string>;
}

let spellPromise: Promise<NSpellInstance> | null = null;

async function getIndianEnglishSpellchecker(): Promise<NSpellInstance> {
  if (!spellPromise) {
    spellPromise = (async () => {
      const [affRes, dicRes] = await Promise.all([
        fetch('./dictionaries/en/index.aff'),
        fetch('./dictionaries/en/index.dic'),
      ]);
      if (!affRes.ok || !dicRes.ok) {
        throw new Error('Could not load offline English dictionary.');
      }
      const [affText, dicText] = await Promise.all([affRes.text(), dicRes.text()]);
      const spell = nspell(affText, dicText);
      for (const word of EN_IN_VALID_WORDS) {
        spell.add(word);
      }
      return spell;
    })();
  }
  return spellPromise;
}

function preserveCasing(template: string, replacement: string): string {
  if (!template || !replacement) return replacement;
  if (template === template.toUpperCase() && template.length > 1) {
    return replacement.toUpperCase();
  }
  if (template[0] === template[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

interface PatternRule {
  ruleId: string;
  category: IssueCategory;
  regex: RegExp;
  message: string | ((m: RegExpExecArray) => string);
  suggest: (m: RegExpExecArray) => string[];
  condition?: (m: RegExpExecArray) => boolean;
}

const GRAMMAR_RULES: PatternRule[] = [
  // --- Classic Indian English (en-IN) redundancies & phrasing ---
  {
    ruleId: 'en-in-revert-back',
    category: 'grammar',
    regex: /\b(revert|reply|return)\s+back\b/gi,
    message: (m) =>
      `"${m[0]}" is redundant because "${m[1]}" already implies going or responding back.`,
    suggest: (m) => [m[1], m[1].toLowerCase() === 'revert' ? preserveCasing(m[1], 'reply') : m[1]],
  },
  {
    ruleId: 'en-in-repeat-again',
    category: 'grammar',
    regex: /\b(repeat)\s+again\b/gi,
    message: '"Repeat again" is redundant. Use "repeat" on its own.',
    suggest: (m) => [m[1]],
  },
  {
    ruleId: 'en-in-discuss-about',
    category: 'grammar',
    regex: /\b(discuss|discussed|discussing|emphasise|emphasize|emphasised|emphasized)\s+about\b/gi,
    message: (m) => `"${m[1]}" does not take the preposition "about".`,
    suggest: (m) => [m[1]],
  },
  {
    ruleId: 'en-in-cope-up',
    category: 'grammar',
    regex: /\b(cope|coped|coping)\s+up\s+with\b/gi,
    message: 'Standard usage is "cope with" (without "up").',
    suggest: (m) => [`${m[1]} with`],
  },
  {
    ruleId: 'en-in-comprise-of',
    category: 'grammar',
    regex: /\b(comprise|comprises|comprised)\s+of\b/gi,
    message: '"Comprise" already means "consist of"; omit "of" or use "consist of".',
    suggest: (m) => [
      m[1],
      m[1].toLowerCase() === 'comprises'
        ? preserveCasing(m[1], 'consists of')
        : preserveCasing(m[1], 'consist of'),
    ],
  },
  {
    ruleId: 'en-in-myself-intro',
    category: 'grammar',
    regex: /(?:^|[.!?]\s+|\n)(Myself)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/g,
    message: 'Avoid starting an introduction with "Myself [Name]". Use "I am" or "My name is".',
    suggest: (m) => [`I am ${m[2]}`, `My name is ${m[2]}`],
  },
  {
    ruleId: 'en-in-cousin-gender',
    category: 'grammar',
    regex: /\b(cousin)\s+(brother|sister)\b/gi,
    message: 'In standard English, "cousin" is used without "brother" or "sister".',
    suggest: (m) => [m[1]],
  },
  {
    ruleId: 'en-in-years-back',
    category: 'clarity',
    regex: /\b(\d+|few|many|several|two|three|four|five|ten)\s+(years?|months?|weeks?|days?)\s+back\b/gi,
    message: 'In formal writing, prefer "ago" instead of "back" for past time expressions.',
    suggest: (m) => [`${m[1]} ${m[2]} ago`],
  },
  {
    ruleId: 'en-in-do-the-needful',
    category: 'clarity',
    regex: /\b(do|doing)\s+the\s+needful\b/gi,
    message:
      '"Do the needful" is dated Indian office jargon; clearer modern alternatives are recommended.',
    suggest: (m) => [
      m[1].toLowerCase() === 'doing'
        ? preserveCasing(m[1], 'taking the necessary action')
        : preserveCasing(m[1], 'take the necessary action'),
      m[1].toLowerCase() === 'doing'
        ? preserveCasing(m[1], 'handling this')
        : preserveCasing(m[1], 'handle this'),
    ],
  },
  {
    ruleId: 'en-in-passed-out',
    category: 'clarity',
    regex: /\b(passed\s+out)\s+(from|of)\s+([A-Z][A-Za-z\s&]+?(?:University|College|Institute|School))/g,
    message:
      '"Passed out" means fainted in international English. Use "graduated from" for academic completion.',
    suggest: (m) => [`graduated from ${m[3]}`],
  },
  {
    ruleId: 'en-in-out-of-station',
    category: 'clarity',
    regex: /\bout\s+of\s+station\b/gi,
    message: '"Out of station" is regional idiom; consider "out of town" or "away" for broader clarity.',
    suggest: (m) => [preserveCasing(m[0], 'out of town'), preserveCasing(m[0], 'travelling')],
  },
  {
    ruleId: 'en-in-explain-me',
    category: 'grammar',
    regex: /\b(explain|explained|explaining|suggest|suggested|recommend|recommended)\s+(me|us|him|her|them)\b/gi,
    message: (m) => `"${m[1]}" requires "to" before the indirect object ("${m[1]} to ${m[2]}").`,
    suggest: (m) => [`${m[1]} to ${m[2]}`],
  },
  {
    ruleId: 'en-in-prepone-clarity',
    category: 'clarity',
    regex: /\b(prepone|preponed|preponing)\b/gi,
    message:
      '"Prepone" is valid Indian English. If writing for international readers, you can also use "move earlier" or "bring forward".',
    suggest: (m) => {
      const lower = m[1].toLowerCase();
      if (lower === 'preponed') return [preserveCasing(m[1], 'brought forward')];
      if (lower === 'preponing') return [preserveCasing(m[1], 'bringing forward')];
      return [preserveCasing(m[1], 'bring forward'), preserveCasing(m[1], 'move earlier')];
    },
  },

  // --- Double Comparatives & Auxiliary Verb Mistakes ---
  {
    ruleId: 'double-comparative',
    category: 'grammar',
    regex: /\b(more|most)\s+(better|worse|easier|faster|higher|lower|smaller|bigger|larger|cheaper|simpler|stronger|best|worst|easiest|fastest)\b/gi,
    message: (m) => `Avoid double comparison ("${m[0]}"). Use "${m[2]}" alone.`,
    suggest: (m) => [preserveCasing(m[1], m[2])],
  },
  {
    ruleId: 'did-not-past-tense',
    category: 'grammar',
    regex: /\b(did\s+not|didn't)\s+(went|came|saw|knew|took|gave|made|received|understood|told|spoke|wrote|bought|got|had)\b/gi,
    message: (m) =>
      `After "${m[1]}", use the base verb form rather than past tense "${m[2]}".`,
    suggest: (m) => {
      const baseMap: Record<string, string> = {
        went: 'go',
        came: 'come',
        saw: 'see',
        knew: 'know',
        took: 'take',
        gave: 'give',
        made: 'make',
        received: 'receive',
        understood: 'understand',
        told: 'tell',
        spoke: 'speak',
        wrote: 'write',
        bought: 'buy',
        got: 'get',
        had: 'have',
      };
      const base = baseMap[m[2].toLowerCase()] ?? m[2];
      return [`${m[1]} ${base}`];
    },
  },

  // --- Core Confused Words & Phrases ---
  {
    ruleId: 'should-of',
    category: 'grammar',
    regex: /\b(should|could|would|must|might)\s+of\b/gi,
    message: (m) => `Use "${m[1]} have" instead of "${m[1]} of".`,
    suggest: (m) => [`${m[1]} have`],
  },
  {
    ruleId: 'your-youre',
    category: 'grammar',
    regex: /\b(your)\s+(welcome|right|wrong|amazing|awesome|invited|ready|late|early|sure)\b/gi,
    message: (m) => `Did you mean the contraction "you're" ("you are ${m[2]}")?`,
    suggest: (m) => [`${preserveCasing(m[1], "you're")} ${m[2]}`],
  },
  {
    ruleId: 'its-vs-its',
    category: 'grammar',
    regex: /\b(its)\s+(a|an|the|not|been|very|really|important|clear|possible|time)\b/gi,
    message: 'Use "it\'s" (short for "it is" or "it has") here instead of possessive "its".',
    suggest: (m) => [`${preserveCasing(m[1], "it's")} ${m[2]}`],
  },
  {
    ruleId: 'there-their',
    category: 'grammar',
    regex: /\b(their)\s+(is|are|was|were|will\s+be|has\s+been)\b/gi,
    message: 'Use "there" (location/existence) rather than possessive "their".',
    suggest: (m) => [`${preserveCasing(m[1], 'there')} ${m[2]}`],
  },
  {
    ruleId: 'comparative-then',
    category: 'grammar',
    regex: /\b(better|worse|more|less|higher|lower|faster|slower|greater|smaller|larger|rather|other)\s+then\b/gi,
    message: 'Use "than" for comparisons instead of "then".',
    suggest: (m) => [`${m[1]} than`],
  },
  {
    ruleId: 'alot-typo',
    category: 'spelling',
    regex: /\balot\b/gi,
    message: '"Alot" is written as two words: "a lot".',
    suggest: (m) => [preserveCasing(m[0], 'a lot')],
  },
  {
    ruleId: 'loose-lose',
    category: 'grammar',
    regex: /\b(loose)\s+(weight|money|time|data|focus|hope|track|sight|control|the\s+match|a\s+client)\b/gi,
    message: 'Did you mean the verb "lose" instead of adjective "loose"?',
    suggest: (m) => [`${preserveCasing(m[1], 'lose')} ${m[2]}`],
  },
  {
    ruleId: 'each-and-every',
    category: 'clarity',
    regex: /\beach\s+and\s+every\b/gi,
    message: '"Each and every" is wordy. Usually "every" or "each" alone is stronger.',
    suggest: (m) => [preserveCasing(m[0], 'every'), preserveCasing(m[0], 'each')],
  },

  // --- Article a / an checks ---
  {
    ruleId: 'article-a-an',
    category: 'grammar',
    regex: /\b(a|an)\s+([a-zA-Z]{2,})\b/gi,
    condition: (m) => {
      const art = m[1].toLowerCase();
      const next = m[2].toLowerCase();
      const startsWithVowelLetter = /^[aeiou]/.test(next);
      const needsAn =
        (startsWithVowelLetter && !CONSONANT_SOUND_VOWEL_PREFIXES.includes(next)) ||
        SILENT_H_WORDS.has(next);
      // Skip ALL-CAPS acronyms like "a URL" / "an HR" where pronunciation varies by letter
      if (m[2] === m[2].toUpperCase()) return false;
      return (art === 'a' && needsAn) || (art === 'an' && !needsAn);
    },
    message: (m) => {
      const art = m[1].toLowerCase();
      const expected = art === 'a' ? 'an' : 'a';
      return `Use "${expected}" before "${m[2]}".`;
    },
    suggest: (m) => {
      const expected = m[1].toLowerCase() === 'a' ? 'an' : 'a';
      return [`${preserveCasing(m[1], expected)} ${m[2]}`];
    },
  },

  // --- Repeated duplicate words ---
  {
    ruleId: 'repeated-word',
    category: 'grammar',
    regex: /\b([a-zA-Z]+)\s+\1\b/gi,
    message: (m) => `Repeated word "${m[1]}".`,
    suggest: (m) => [m[1]],
  },

  // --- Punctuation & Capitalization ---
  {
    ruleId: 'lowercase-pronoun-i',
    category: 'punctuation',
    regex: /\b(i)(?:'(m|ve|ll|d))?\b/g,
    message: 'Capitalize the personal pronoun "I".',
    suggest: (m) => [m[2] ? `I'${m[2]}` : 'I'],
  },
  {
    ruleId: 'space-before-punctuation',
    category: 'punctuation',
    regex: /([a-zA-Z0-9])\s+([,.;:!?])/g,
    message: (m) => `Remove extra space before "${m[2]}".`,
    suggest: (m) => [`${m[1]}${m[2]}`],
  },
  {
    ruleId: 'double-spaces',
    category: 'punctuation',
    regex: /([^\n ]) {2,}([^\n ])/g,
    message: 'Multiple consecutive spaces found.',
    suggest: (m) => [`${m[1]} ${m[2]}`],
  },
  {
    ruleId: 'sentence-capitalization',
    category: 'punctuation',
    regex: /(?:^|[.!?]\s+)([a-z][a-zA-Z]*)/g,
    condition: (m) => {
      const word = m[1];
      // Don't flag file extensions or common lowercase identifiers after dots like "example.com"
      const full = m[0];
      if (!/\s/.test(full) && m.index > 0) return false;
      return !['e.g', 'i.e', 'etc'].includes(word.toLowerCase());
    },
    message: 'Capitalize the first word of a sentence.',
    suggest: (m) => {
      const full = m[0];
      const prefix = full.slice(0, full.length - m[1].length);
      return [`${prefix}${m[1][0].toUpperCase()}${m[1].slice(1)}`];
    },
  },
];

export async function checkEnglishIndiaGrammar(
  text: string,
  options: GrammarCheckOptions
): Promise<GrammarIssue[]> {
  if (!text.trim()) return [];

  const spell = await getIndianEnglishSpellchecker();
  const issues: GrammarIssue[] = [];

  // 1. Run Grammar, Usage, Clarity, and Punctuation rules
  for (const rule of GRAMMAR_RULES) {
    if (!options.checkClarity && rule.category === 'clarity') continue;
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(text)) !== null) {
      if (rule.condition && !rule.condition(m)) continue;
      const original = m[0];
      issues.push({
        id: `${rule.ruleId}-${m.index}`,
        ruleId: rule.ruleId,
        category: rule.category,
        start: m.index,
        end: m.index + original.length,
        original,
        message: typeof rule.message === 'function' ? rule.message(m) : rule.message,
        suggestions: rule.suggest(m),
      });
    }
  }

  // 2. Run Spellcheck + Indian/UK Spelling Preference check
  const wordRegex = /\b[a-zA-Z]{2,}\b/g;
  let wm: RegExpExecArray | null;
  while ((wm = wordRegex.exec(text)) !== null) {
    const word = wm[0];
    const start = wm.index;
    const end = start + word.length;
    const lower = word.toLowerCase();

    // Skip URLs/emails
    const beforeChar = start > 0 ? text[start - 1] : '';
    const afterChar = end < text.length ? text[end] : '';
    if (beforeChar === '@' || beforeChar === '/' || afterChar === '@') continue;
    if (beforeChar === "'" || afterChar === "'") continue;

    // Skip ALL-CAPS acronyms and user custom dictionary
    if (word === word.toUpperCase() && word.length <= 6) continue;
    if (options.customDictionary.has(lower)) continue;

    // Skip if already covered by an overlapping grammar/spelling rule (e.g. "alot", "i")
    const overlapsExisting = issues.some((it) => start < it.end && end > it.start);
    if (overlapsExisting) continue;

    // Check US vs Indian/UK spelling preference first
    const inEquivalent = US_TO_IN_SPELLINGS[lower];
    if (options.enforceInUkSpelling && inEquivalent) {
      issues.push({
        id: `en-in-spelling-${start}`,
        ruleId: 'en-in-spelling',
        category: 'en-in-style',
        start,
        end,
        original: word,
        message: `US spelling "${word}". In Indian/British English, "${preserveCasing(
          word,
          inEquivalent
        )}" is preferred.`,
        suggestions: [preserveCasing(word, inEquivalent)],
      });
      continue;
    }

    // Standard offline Hunspell + en-IN dictionary check
    if (!spell.correct(word) && !spell.correct(lower)) {
      // Be cautious with mid-sentence capitalized proper nouns
      const isCapitalized =
        word[0] === word[0].toUpperCase() && word.slice(1) === word.slice(1).toLowerCase();
      const suggestions = spell
        .suggest(lower)
        .slice(0, 4)
        .map((s) => preserveCasing(word, s));

      if (isCapitalized && suggestions.length === 0) continue;

      issues.push({
        id: `spelling-${start}`,
        ruleId: 'spelling',
        category: 'spelling',
        start,
        end,
        original: word,
        message:
          suggestions.length > 0
            ? `Possible spelling mistake: "${word}".`
            : `Unrecognized word: "${word}". Add to dictionary if it is a proper name.`,
        suggestions,
      });
    }
  }

  // Sort by position & remove overlapping duplicates (prefer grammar/spelling over clarity)
  const priority: Record<IssueCategory, number> = {
    spelling: 4,
    grammar: 3,
    'en-in-style': 2,
    punctuation: 2,
    clarity: 1,
  };

  issues.sort((a, b) => a.start - b.start || priority[b.category] - priority[a.category]);
  const deduped: GrammarIssue[] = [];
  for (const item of issues) {
    const prev = deduped[deduped.length - 1];
    if (!prev || item.start >= prev.end) {
      deduped.push(item);
    }
  }

  return deduped;
}

export function applyIssueSuggestion(
  text: string,
  issue: GrammarIssue,
  replacement: string
): string {
  return text.slice(0, issue.start) + replacement + text.slice(issue.end);
}

export function applyAllFixableIssues(text: string, issues: GrammarIssue[]): string {
  if (issues.length === 0) return text;
  // Apply right-to-left so character offsets stay exact
  const sorted = [...issues]
    .filter((it) => it.suggestions.length > 0)
    .sort((a, b) => b.start - a.start);

  let updated = text;
  for (const it of sorted) {
    updated = updated.slice(0, it.start) + it.suggestions[0] + updated.slice(it.end);
  }
  return updated;
}
