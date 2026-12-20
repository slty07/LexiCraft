import { normalizeWordToken } from '@/lib/lemmatizer';

export type InlineWordToken =
  | { type: 'word'; text: string; lookupKey: string }
  | { type: 'separator'; text: string };

export type EditorialToken =
  | { type: 'word'; text: string; lookupKey: string }
  | { type: 'separator'; text: string }
  | { type: 'blank'; blankIndex: number; raw: string }
  | { type: 'inline_blank'; raw: string }
  | {
      type: 'phrase';
      text: string;
      kind: 'cue' | 'collocation';
      children: InlineWordToken[];
    };

export interface HighlightPhraseSpec {
  text: string;
  kind: 'cue' | 'collocation';
}

/**
 * Tokenizes plain text (without blanks/phrases) into clickable words and separators.
 * Preserves hyphenated compounds (short-form, long-term) and contractions/possessives
 * (committee’s, don't) as coherent word tokens.
 */
export function tokenizeInlineWords(text: string): InlineWordToken[] {
  const tokens: InlineWordToken[] = [];
  // Matches English words with optional internal hyphens or apostrophes/curly apostrophes
  const wordRegex = /[A-Za-z]+(?:[-'’][A-Za-z]+)*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = wordRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: 'separator',
        text: text.slice(lastIndex, match.index),
      });
    }
    const rawWord = match[0];
    tokens.push({
      type: 'word',
      text: rawWord,
      lookupKey: normalizeWordToken(rawWord),
    });
    lastIndex = match.index + rawWord.length;
  }

  if (lastIndex < text.length) {
    tokens.push({
      type: 'separator',
      text: text.slice(lastIndex),
    });
  }

  return tokens;
}

interface RangeMatch {
  start: number;
  end: number;
  token: EditorialToken;
}

function findStructuralRanges(
  text: string,
  highlightPhrases: HighlightPhraseSpec[],
): RangeMatch[] {
  const candidates: (RangeMatch & { priority: number })[] = [];

  // 1. Cloze numbered markers: {{1}}..{{5}}
  const clozeRegex = /\{\{(\d+)\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = clozeRegex.exec(text)) !== null) {
    candidates.push({
      start: m.index,
      end: m.index + m[0].length,
      priority: 3,
      token: {
        type: 'blank',
        blankIndex: Number(m[1]),
        raw: m[0],
      },
    });
  }

  // 2. Inline blank underscores: ______ (3+ underscores)
  const inlineBlankRegex = /_{3,}/g;
  while ((m = inlineBlankRegex.exec(text)) !== null) {
    candidates.push({
      start: m.index,
      end: m.index + m[0].length,
      priority: 3,
      token: {
        type: 'inline_blank',
        raw: m[0],
      },
    });
  }

  // 3. Highlight phrases (exact case-insensitive substring matching, longest first)
  const lowerText = text.toLowerCase();
  const sortedPhrases = [...highlightPhrases]
    .filter((p) => p.text.trim().length > 0)
    .sort((a, b) => b.text.length - a.text.length);

  for (const phrase of sortedPhrases) {
    const needle = phrase.text.toLowerCase();
    let searchFrom = 0;
    while (searchFrom < lowerText.length) {
      const idx = lowerText.indexOf(needle, searchFrom);
      if (idx === -1) break;
      const end = idx + needle.length;
      // Ensure word boundaries if phrase begins/ends with ASCII letters
      const prevChar = idx > 0 ? text[idx - 1] : '';
      const nextChar = end < text.length ? text[end] : '';
      const startsWithLetter = /[A-Za-z]/.test(needle[0]);
      const endsWithLetter = /[A-Za-z]/.test(needle[needle.length - 1]);
      const leftOk = !startsWithLetter || !/[A-Za-z]/.test(prevChar);
      const rightOk = !endsWithLetter || !/[A-Za-z]/.test(nextChar);

      if (leftOk && rightOk) {
        const matchedText = text.slice(idx, end);
        candidates.push({
          start: idx,
          end,
          priority: 2,
          token: {
            type: 'phrase',
            text: matchedText,
            kind: phrase.kind,
            children: tokenizeInlineWords(matchedText),
          },
        });
      }
      searchFrom = idx + needle.length;
    }
  }

  // Resolve overlaps greedily: higher priority first, then longer span, then earlier index
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted: RangeMatch[] = [];
  for (const cand of candidates) {
    const overlaps = accepted.some((r) => cand.start < r.end && cand.end > r.start);
    if (!overlaps) {
      accepted.push({ start: cand.start, end: cand.end, token: cand.token });
    }
  }

  accepted.sort((a, b) => a.start - b.start);
  return accepted;
}

/**
 * Full editorial tokenizer supporting cloze markers ({{1}}), inline blanks (______),
 * highlighted cue/collocation phrases (with clickable inner words), hyphenated words,
 * contractions, possessives, and punctuation.
 */
export function tokenizeEditorialText(
  text: string,
  options?: { highlightPhrases?: HighlightPhraseSpec[] },
): EditorialToken[] {
  if (!text) return [];
  const ranges = findStructuralRanges(text, options?.highlightPhrases ?? []);
  const result: EditorialToken[] = [];
  let cursor = 0;

  for (const range of ranges) {
    if (range.start > cursor) {
      result.push(...tokenizeInlineWords(text.slice(cursor, range.start)));
    }
    result.push(range.token);
    cursor = range.end;
  }

  if (cursor < text.length) {
    result.push(...tokenizeInlineWords(text.slice(cursor)));
  }

  return result;
}
