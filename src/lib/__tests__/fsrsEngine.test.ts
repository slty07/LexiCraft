import { describe, expect, it } from 'vitest';
import { Rating, State } from 'ts-fsrs';
import { BUILTIN_DEMO_SETS } from '@/data/demoSets';
import {
  computeDynamicBandAdvice,
  getDueReviewRecords,
  getMasteredExcludeWords,
  pickAutoDueWordsForPrompt,
  rebuildFsrsCardsFromLog,
} from '@/lib/fsrsEngine';
import { buildQuickReviewDeck, gradeQuickReviewTyped } from '@/lib/quickReview';
import type { AttemptEvent } from '@/storage/db';

function makeEvent(overrides: Partial<AttemptEvent>): AttemptEvent {
  return {
    id: `ev_${Math.random().toString(36).slice(2, 9)}`,
    timestamp: '2026-12-10T10:00:00.000Z',
    setId: 'builtin_band3_algorithmic_oversight_v2',
    targetWord: 'cursory',
    part: 'part1',
    questionId: 'p1_cursory',
    mode: 'choice',
    outcome: 'correct',
    submittedValue: 'cursory',
    ...overrides,
  };
}

describe('FSRS engine & offline Quick Review deck', () => {
  it('caps first-encounter new words at Good (never Easy) even with 100% typed accuracy', () => {
    const log: AttemptEvent[] = [
      makeEvent({ part: 'part1', outcome: 'correct', timestamp: '2026-12-10T10:00:00.000Z' }),
      makeEvent({ part: 'part2', outcome: 'correct', timestamp: '2026-12-10T10:01:00.000Z' }),
      makeEvent({ part: 'part4', mode: 'typed', outcome: 'correct', timestamp: '2026-12-10T10:02:00.000Z' }),
    ];

    const records = rebuildFsrsCardsFromLog(log);
    expect(records['cursory'].totalReviews).toBe(1);
    expect(records['cursory'].lastRating).toBe(Rating.Good);
  });

  it('anchors on first encounter inside a set (subsequent parts can only downgrade, never upgrade)', () => {
    // First attempt wrong, later parts right -> stays Again!
    const failFirst = rebuildFsrsCardsFromLog([
      makeEvent({ targetWord: 'tenuous', part: 'part1', outcome: 'wrong', timestamp: '2026-12-10T10:00:00.000Z' }),
      makeEvent({ targetWord: 'tenuous', part: 'part2', outcome: 'correct', timestamp: '2026-12-10T10:01:00.000Z' }),
      makeEvent({ targetWord: 'tenuous', part: 'part4', outcome: 'correct', timestamp: '2026-12-10T10:02:00.000Z' }),
    ]);
    expect(failFirst['tenuous'].lastRating).toBe(Rating.Again);

    // First attempt right, later part4 wrong -> downgrades from Good to Hard!
    const laterSlip = rebuildFsrsCardsFromLog([
      makeEvent({ targetWord: 'bolster', part: 'part1', outcome: 'correct', timestamp: '2026-12-10T10:00:00.000Z' }),
      makeEvent({ targetWord: 'bolster', part: 'part3', outcome: 'correct', timestamp: '2026-12-10T10:01:00.000Z' }),
      makeEvent({ targetWord: 'bolster', part: 'part4', outcome: 'wrong', timestamp: '2026-12-10T10:02:00.000Z' }),
    ]);
    expect(laterSlip['bolster'].lastRating).toBe(Rating.Hard);
  });

  it('deduplicates same-day (word, calendarDate) reviews across Quick Review + Drill Set', () => {
    const log: AttemptEvent[] = [
      // Morning quick review (choice correct -> Hard)
      makeEvent({
        id: 'qr_1',
        part: 'quick_review',
        mode: 'choice',
        outcome: 'correct',
        timestamp: '2026-12-10T08:00:00.000Z',
      }),
      // Afternoon drill set on the SAME day -> must be ignored for FSRS stability!
      makeEvent({
        id: 'dr_1',
        part: 'part1',
        mode: 'choice',
        outcome: 'correct',
        timestamp: '2026-12-10T16:00:00.000Z',
      }),
      // Next day typed quick review -> counts as 2nd review (typed exact -> Good)
      makeEvent({
        id: 'qr_2',
        part: 'quick_review',
        mode: 'typed',
        outcome: 'correct',
        timestamp: '2026-12-12T09:00:00.000Z',
      }),
    ];

    const records = rebuildFsrsCardsFromLog(log);
    expect(records['cursory'].totalReviews).toBe(2);
    expect(records['cursory'].lastRating).toBe(Rating.Good);
  });

  it('selects due words accurately and caps mastered exclusion list at 150 words', () => {
    const records = rebuildFsrsCardsFromLog([
      makeEvent({ targetWord: 'cursory', outcome: 'wrong', timestamp: '2026-12-01T10:00:00.000Z' }),
    ]);

    const dueNow = getDueReviewRecords(records, new Date('2026-12-20T00:00:00.000Z'));
    expect(dueNow).toHaveLength(1);
    expect(pickAutoDueWordsForPrompt(records, new Date('2026-12-20T00:00:00.000Z'), 2)).toEqual([
      'cursory',
    ]);

    // Synthesize 170 mastered records (stability > 21 & State.Review) -> must cap at 150!
    const fakeMastered: Record<string, (typeof records)[string]> = {};
    for (let i = 0; i < 170; i++) {
      const w = `word_${String(i).padStart(3, '0')}`;
      fakeMastered[w] = {
        word: w,
        card: {
          ...records['cursory'].card,
          state: State.Review,
          stability: 45,
        },
        totalReviews: 5,
        lastRating: Rating.Good,
        lastReviewedAt: `2026-12-${String((i % 20) + 1).padStart(2, '0')}T10:00:00.000Z`,
        lastSource: 'drill',
      };
    }
    const excluded = getMasteredExcludeWords(fakeMastered, 150);
    expect(excluded).toHaveLength(150);
  });

  it('computes rolling 2-3 set moving average dynamic band adjustment (>85% up, <55% down)', () => {
    const buildSetEvents = (setId: string, day: string, correctCount: number) =>
      Array.from({ length: 12 }, (_, idx) =>
        makeEvent({
          id: `${setId}_${day}_${idx}`,
          setId,
          targetWord: `w_${idx % 5}`,
          timestamp: `${day}T10:${String(idx).padStart(2, '0')}:00.000Z`,
          outcome: idx < correctCount ? 'correct' : 'wrong',
        }),
      );

    // Only 1 set -> insufficient_data (no premature yo-yoing!)
    const oneSet = computeDynamicBandAdvice(buildSetEvents('s1', '2026-12-10', 12), 'band2');
    expect(oneSet.action).toBe('insufficient_data');

    // 2 high-scoring sets (>85%) -> level_up band2 -> band3
    const highTwo = computeDynamicBandAdvice(
      [
        ...buildSetEvents('s1', '2026-12-10', 11),
        ...buildSetEvents('s2', '2026-12-12', 11),
      ],
      'band2',
    );
    expect(highTwo.action).toBe('level_up');
    expect(highTwo.suggestedBand).toBe('band3');

    // 2 low-scoring sets (<55%) -> level_down band3 -> band2
    const lowTwo = computeDynamicBandAdvice(
      [
        ...buildSetEvents('s1', '2026-12-10', 5),
        ...buildSetEvents('s2', '2026-12-12', 6),
      ],
      'band3',
    );
    expect(lowTwo.action).toBe('level_down');
    expect(lowTwo.suggestedBand).toBe('band2');
  });

  it('builds offline Quick Review cards across sets and rotates source sentences on repeat reviews', () => {
    const firstDeck = buildQuickReviewDeck({
      targetLemmas: ['cursory', 'equivocal'],
      allSets: BUILTIN_DEMO_SETS,
      attemptLog: [],
      seed: 42,
    });
    expect(firstDeck).toHaveLength(2);
    expect(firstDeck[0].choices).toHaveLength(4);
    expect(firstDeck[0].sentenceWithBlank).toContain('______');

    // Simulate 1 prior quick review for "cursory" -> must rotate to a DIFFERENT sentence!
    const secondDeck = buildQuickReviewDeck({
      targetLemmas: ['cursory'],
      allSets: BUILTIN_DEMO_SETS,
      attemptLog: [
        makeEvent({ part: 'quick_review', targetWord: 'cursory', timestamp: '2026-12-15T10:00:00.000Z' }),
      ],
      seed: 42,
    });
    expect(secondDeck[0].sentenceWithBlank).not.toBe(firstDeck[0].sentenceWithBlank);

    // Typed quick review tolerance check
    expect(gradeQuickReviewTyped('cursery', firstDeck[0])).toBe('typo_near');
    expect(gradeQuickReviewTyped('cursory', firstDeck[0])).toBe('correct');
  });
});
