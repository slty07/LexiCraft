import { describe, expect, it } from 'vitest';
import { tokenizeEditorialText } from '@/lib/tokenizer';

describe('tokenizeEditorialText', () => {
  it('preserves hyphenated compounds and curly possessives as single word tokens', () => {
    const text = 'The committee’s short-form report relied on long-term data.';
    const tokens = tokenizeEditorialText(text);
    const words = tokens.filter((t) => t.type === 'word');

    expect(words.map((w) => w.text)).toEqual([
      'The',
      'committee’s',
      'short-form',
      'report',
      'relied',
      'on',
      'long-term',
      'data',
    ]);
    expect(words[1].lookupKey).toBe('committee');
    expect(words[2].lookupKey).toBe('short-form');
  });

  it('parses cloze numbered markers {{1}}..{{5}} without splitting surrounding punctuation', () => {
    const text = 'Tools became {{1}}, yet audits were {{3}}.';
    const tokens = tokenizeEditorialText(text);
    const blanks = tokens.filter((t) => t.type === 'blank');

    expect(blanks).toEqual([
      { type: 'blank', blankIndex: 1, raw: '{{1}}' },
      { type: 'blank', blankIndex: 3, raw: '{{3}}' },
    ]);
  });

  it('wraps multi-word cuePhrases and collocation highlights with clickable child words', () => {
    const text =
      'Though the report was clear, its ______ treatment left key structural flaws unexamined.';
    const tokens = tokenizeEditorialText(text, {
      highlightPhrases: [
        { text: 'Though', kind: 'cue' },
        { text: 'left key structural flaws unexamined', kind: 'cue' },
      ],
    });

    const phrases = tokens.filter((t) => t.type === 'phrase');
    const inlineBlanks = tokens.filter((t) => t.type === 'inline_blank');

    expect(inlineBlanks).toHaveLength(1);
    expect(phrases).toHaveLength(2);
    expect(phrases[0].text).toBe('Though');
    expect(phrases[1].text).toBe('left key structural flaws unexamined');
    expect(phrases[1].children.filter((c) => c.type === 'word').map((c) => c.text)).toEqual([
      'left',
      'key',
      'structural',
      'flaws',
      'unexamined',
    ]);
  });

  it('respects word boundaries when matching highlight phrases', () => {
    const text = 'Although this thought occurred, Though it mattered.';
    const tokens = tokenizeEditorialText(text, {
      highlightPhrases: [{ text: 'Though', kind: 'cue' }],
    });
    const phrases = tokens.filter((t) => t.type === 'phrase');
    // Should match standalone "Though", NOT the substring inside "Although" or "thought"
    expect(phrases).toHaveLength(1);
    expect(phrases[0].text).toBe('Though');
  });
});
