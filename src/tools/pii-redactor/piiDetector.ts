export type PiiCategory =
  | 'email'
  | 'phone'
  | 'card'
  | 'ssn'
  | 'aadhaar'
  | 'pan'
  | 'ipv4'
  | 'token'
  | 'custom';

export interface PiiMatch {
  start: number;
  end: number;
  value: string;
  category: PiiCategory;
  label: string;
}

export const PII_CATEGORY_LABELS: Record<PiiCategory, string> = {
  email: 'Email',
  phone: 'Phone',
  card: 'Card #',
  ssn: 'SSN',
  aadhaar: 'Aadhaar',
  pan: 'PAN ID',
  ipv4: 'IPv4',
  token: 'Secret/Key',
  custom: 'Custom',
};

function passesLuhn(digitsOnly: string): boolean {
  if (digitsOnly.length < 13 || digitsOnly.length > 19) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digitsOnly.length - 1; i >= 0; i--) {
    let n = Number.parseInt(digitsOnly[i], 10);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

const REGEX_RULES: Array<{
  category: PiiCategory;
  regex: RegExp;
  validate?: (match: string) => boolean;
}> = [
  {
    category: 'email',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    category: 'token',
    regex: /\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{16,})\b/g,
  },
  {
    category: 'card',
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    validate: (m) => passesLuhn(m.replace(/\D/g, '')),
  },
  {
    category: 'ssn',
    regex: /\b(?!000|666|9\d{2})\d{3}[- ](?!00)\d{2}[- ](?!0000)\d{4}\b/g,
  },
  {
    category: 'aadhaar',
    regex: /\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b/g,
    validate: (m) => {
      const digits = m.replace(/\D/g, '');
      return digits.length === 12 && !passesLuhn(digits);
    },
  },
  {
    category: 'pan',
    regex: /\b[A-Z]{5}\d{4}[A-Z]\b/g,
  },
  {
    category: 'ipv4',
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
  },
  {
    category: 'phone',
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)\d{3,5}[\s.-]?\d{4}\b/g,
    validate: (m) => {
      const digits = m.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15;
    },
  },
];

export function detectPiiMatches(
  text: string,
  enabledCategories: Set<PiiCategory>,
  customTerms: string[] = []
): PiiMatch[] {
  if (!text) return [];
  const rawMatches: PiiMatch[] = [];

  for (const rule of REGEX_RULES) {
    if (!enabledCategories.has(rule.category)) continue;
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(text)) !== null) {
      const val = m[0];
      if (rule.validate && !rule.validate(val)) continue;
      rawMatches.push({
        start: m.index,
        end: m.index + val.length,
        value: val,
        category: rule.category,
        label: PII_CATEGORY_LABELS[rule.category],
      });
    }
  }

  if (enabledCategories.has('custom')) {
    for (const term of customTerms) {
      const trimmed = term.trim();
      if (trimmed.length < 2) continue;
      const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'gi');
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        rawMatches.push({
          start: m.index,
          end: m.index + m[0].length,
          value: m[0],
          category: 'custom',
          label: 'Custom',
        });
      }
    }
  }

  // Sort by start offset, longer match first; de-duplicate overlaps.
  rawMatches.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: PiiMatch[] = [];
  for (const item of rawMatches) {
    const prev = merged[merged.length - 1];
    if (!prev || item.start >= prev.end) {
      merged.push(item);
    }
  }
  return merged;
}

export function applyTextRedactions(
  text: string,
  matches: PiiMatch[],
  maskStyle: 'label' | 'blocks' | 'stars'
): string {
  if (matches.length === 0) return text;
  const sorted = [...matches].sort((a, b) => a.start - b.start);
  let cursor = 0;
  let out = '';

  for (const m of sorted) {
    if (m.start < cursor) continue;
    out += text.slice(cursor, m.start);
    if (maskStyle === 'label') {
      out += `[REDACTED:${m.label.toUpperCase()}]`;
    } else if (maskStyle === 'blocks') {
      out += '█'.repeat(Math.max(4, Math.min(16, m.value.length)));
    } else {
      out += '*'.repeat(Math.max(4, m.value.length));
    }
    cursor = m.end;
  }
  out += text.slice(cursor);
  return out;
}
