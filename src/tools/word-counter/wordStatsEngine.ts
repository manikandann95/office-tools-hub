export interface KeywordEntry {
  phrase: string;
  count: number;
  percentage: number;
}

export interface WordAnalysisResult {
  words: number;
  charsWithSpaces: number;
  charsNoSpaces: number;
  sentences: number;
  paragraphs: number;
  lines: number;
  uniqueWords: number;
  avgWordLength: number;
  avgSentenceLength: number;
  readingTimeLabel: string;
  speakingTimeLabel: string;
  readabilityScore: number | null;
  readabilityLabel: string;
  top1Words: KeywordEntry[];
  top2Words: KeywordEntry[];
  top3Words: KeywordEntry[];
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for', 'from',
  'in', 'into', 'of', 'on', 'to', 'with', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'should', 'could', 'can', 'may',
  'might', 'must', 'this', 'that', 'these', 'those', 'it', 'its', 'he', 'she', 'they', 'we', 'you',
  'i', 'my', 'your', 'our', 'their', 'his', 'her', 'not', 'no', 'so', 'up', 'out', 'about', 'over',
  'after', 'before', 'between', 'under', 'above', 'such', 'there', 'here', 'all', 'any', 'each',
  'more', 'most', 'other', 'some', 'only', 'also', 'than', 'too', 'very', 'just', 'which', 'who',
]);

function formatDuration(minutesFloat: number): string {
  if (minutesFloat <= 0) return '0 sec';
  const totalSec = Math.max(1, Math.round(minutesFloat * 60));
  if (totalSec < 60) return `${totalSec} sec`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins} min ${secs} sec` : `${mins} min`;
}

function estimateSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function getFleschLabel(score: number): string {
  if (score >= 90) return 'Very Easy';
  if (score >= 80) return 'Easy';
  if (score >= 70) return 'Fairly Easy';
  if (score >= 60) return 'Standard';
  if (score >= 50) return 'Fairly Difficult';
  if (score >= 30) return 'Difficult';
  return 'Very Difficult';
}

function buildNGrams(
  tokens: string[],
  n: number,
  excludeStopWords: boolean
): KeywordEntry[] {
  if (tokens.length < n) return [];
  const counts = new Map<string, number>();
  let totalNGrams = 0;

  for (let i = 0; i <= tokens.length - n; i++) {
    const slice = tokens.slice(i, i + n);
    if (excludeStopWords && slice.every((w) => STOP_WORDS.has(w))) continue;
    if (n === 1 && excludeStopWords && STOP_WORDS.has(slice[0])) continue;

    const phrase = slice.join(' ');
    counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
    totalNGrams++;
  }

  if (totalNGrams === 0) return [];
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([phrase, count]) => ({
      phrase,
      count,
      percentage: Number(((count / Math.max(1, tokens.length)) * 100).toFixed(1)),
    }));
}

export function analyzeWordStats(
  text: string,
  excludeStopWords: boolean
): WordAnalysisResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      words: 0,
      charsWithSpaces: 0,
      charsNoSpaces: 0,
      sentences: 0,
      paragraphs: 0,
      lines: 0,
      uniqueWords: 0,
      avgWordLength: 0,
      avgSentenceLength: 0,
      readingTimeLabel: '0 sec',
      speakingTimeLabel: '0 sec',
      readabilityScore: null,
      readabilityLabel: '—',
      top1Words: [],
      top2Words: [],
      top3Words: [],
    };
  }

  const rawWords = trimmed.split(/\s+/).filter(Boolean);
  const words = rawWords.length;
  const charsWithSpaces = text.length;
  const charsNoSpaces = text.replace(/\s/g, '').length;
  const lines = text.split(/\r?\n/).length;
  const paragraphs = trimmed.split(/\n\s*\n/).filter((p) => p.trim().length > 0).length;

  const sentenceMatches = trimmed.match(/[^.!?।]+(?:[.!?।]+|$)/g) ?? [];
  const sentences = Math.max(
    1,
    sentenceMatches.filter((s) => s.trim().length > 0).length
  );

  const normalizedTokens = (trimmed.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter(
    (t) => t.length > 0
  );
  const uniqueWords = new Set(normalizedTokens).size;

  const totalWordChars = normalizedTokens.reduce((acc, t) => acc + t.length, 0);
  const avgWordLength =
    normalizedTokens.length > 0
      ? Number((totalWordChars / normalizedTokens.length).toFixed(1))
      : 0;
  const avgSentenceLength = Number((words / sentences).toFixed(1));

  // Reading (~200 WPM) & Speaking (~130 WPM)
  const readingTimeLabel = formatDuration(words / 200);
  const speakingTimeLabel = formatDuration(words / 130);

  // Flesch Reading Ease (meaningful when >= 10 English words)
  const asciiWords = trimmed.match(/[A-Za-z]+/g) ?? [];
  let readabilityScore: number | null = null;
  let readabilityLabel = 'Need 10+ words';
  if (asciiWords.length >= 10) {
    const syllables = asciiWords.reduce((sum, w) => sum + estimateSyllables(w), 0);
    const rawScore =
      206.835 - 1.015 * (asciiWords.length / sentences) - 84.6 * (syllables / asciiWords.length);
    readabilityScore = Math.max(0, Math.min(100, Math.round(rawScore)));
    readabilityLabel = getFleschLabel(readabilityScore);
  }

  return {
    words,
    charsWithSpaces,
    charsNoSpaces,
    sentences,
    paragraphs,
    lines,
    uniqueWords,
    avgWordLength,
    avgSentenceLength,
    readingTimeLabel,
    speakingTimeLabel,
    readabilityScore,
    readabilityLabel,
    top1Words: buildNGrams(normalizedTokens, 1, excludeStopWords),
    top2Words: buildNGrams(normalizedTokens, 2, excludeStopWords),
    top3Words: buildNGrams(normalizedTokens, 3, excludeStopWords),
  };
}

export function transformTextCase(
  text: string,
  mode: 'upper' | 'lower' | 'title' | 'sentence' | 'clean-spaces'
): string {
  if (mode === 'upper') return text.toUpperCase();
  if (mode === 'lower') return text.toLowerCase();
  if (mode === 'title') {
    return text.replace(/\b\w+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
  }
  if (mode === 'sentence') {
    return text
      .toLowerCase()
      .replace(/(^\s*|[.!?]\s+)([a-z])/g, (_, pre: string, ch: string) => pre + ch.toUpperCase());
  }
  // clean-spaces
  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim();
}
