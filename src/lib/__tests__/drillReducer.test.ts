import { describe, expect, it } from 'vitest';
import { BAND3_FLAGSHIP_SET } from '@/data/demoSets';
import {
  computeDrillSummary,
  createInitialDrillState,
  drillReducer,
  gradeTypedClozeInput,
  levenshteinDistance,
} from '@/lib/drillReducer';

describe('v2 drillReducer, contrast anti-blind-guess, and 4+1 cloze', () => {
  it('deterministically shuffles Part 1 options, Part 2/3 pools & slots, and Part 4 wordBank', () => {
    const s1 = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 42 });
    const s2 = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 42 });
    const s3 = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 987654 });

    expect(s1.shuffledOptions).toEqual(s2.shuffledOptions);
    expect(s1.shuffledPoolIds).toEqual(s2.shuffledPoolIds);
    expect(s1.shuffledSlotIds).toEqual(s2.shuffledSlotIds);
    expect(s1.shuffledWordBankIds).toEqual(s2.shuffledWordBankIds);

    const anyDiff =
      JSON.stringify(s1.shuffledPoolIds) !== JSON.stringify(s3.shuffledPoolIds) ||
      JSON.stringify(s1.shuffledSlotIds) !== JSON.stringify(s3.shuffledSlotIds);
    expect(anyDiff).toBe(true);
  });

  it('locks blindMode and clozeMode once START_SESSION fires and blocks answers before start', () => {
    let state = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 11 });
    expect(state.sessionStarted).toBe(false);

    // Pre-start: mode toggles are allowed
    state = drillReducer(state, { type: 'TOGGLE_BLIND_MODE', blindMode: false });
    state = drillReducer(state, { type: 'SET_CLOZE_MODE', mode: 'typed' });
    expect(state.blindMode).toBe(false);
    expect(state.clozeMode).toBe('typed');

    // Pre-start: answering or switching tabs is blocked
    const q1 = BAND3_FLAGSHIP_SET.part1_synonym[0];
    state = drillReducer(state, {
      type: 'ANSWER_PART1',
      set: BAND3_FLAGSHIP_SET,
      questionId: q1.id,
      optionId: q1.correctOptionId,
    });
    expect(state.part1Answers[q1.id]).toBeUndefined();

    // Start session -> modes become immutable!
    state = drillReducer(state, { type: 'START_SESSION' });
    expect(state.sessionStarted).toBe(true);

    state = drillReducer(state, { type: 'TOGGLE_BLIND_MODE', blindMode: true });
    state = drillReducer(state, { type: 'SET_CLOZE_MODE', mode: 'chips' });
    expect(state.blindMode).toBe(false);
    expect(state.clozeMode).toBe('typed');

    // Resetting returns to pre-start gate so user can pick modes cleanly for a fresh run
    state = drillReducer(state, { type: 'RESET_SESSION', set: BAND3_FLAGSHIP_SET, sessionSeed: 12 });
    expect(state.sessionStarted).toBe(false);
  });

  it('supports contrast slot word moving, auto-advance, and blocks submit until all slots are filled', () => {
    let state = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 7, autoStart: true });
    const grp = BAND3_FLAGSHIP_SET.part2_nuance[0]; // p2_grp_cursory, 2 slots
    const [firstSlot, secondSlot] = state.shuffledSlotIds[grp.id];

    // Selecting word fills active (first) slot and auto-advances to second slot
    state = drillReducer(state, {
      type: 'SELECT_CONTRAST_WORD',
      itemId: grp.id,
      wordId: 'p2g1_cursory',
    });
    expect(state.contrastSelections[grp.id]?.[firstSlot]).toBe('p2g1_cursory');
    expect(state.activeContrastSlot[grp.id]).toBe(secondSlot);

    // Attempting submit with only 1 of 2 slots filled must be ignored
    state = drillReducer(state, {
      type: 'SUBMIT_CONTRAST_ITEM',
      set: BAND3_FLAGSHIP_SET,
      itemId: grp.id,
    });
    expect(state.contrastSubmitted[grp.id]).toBeFalsy();

    // Selecting the SAME word for the second slot moves it out of firstSlot (1-to-1)
    state = drillReducer(state, {
      type: 'SELECT_CONTRAST_WORD',
      itemId: grp.id,
      slotId: secondSlot,
      wordId: 'p2g1_cursory',
    });
    expect(state.contrastSelections[grp.id]?.[firstSlot]).toBeUndefined();
    expect(state.contrastSelections[grp.id]?.[secondSlot]).toBe('p2g1_cursory');
  });

  it('anti-blind-guess regression: picking ONLY the target word in a contrast cluster can score at most 1 pt', () => {
    let state = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 19, autoStart: true });
    const grp = BAND3_FLAGSHIP_SET.part3_collocation[0]; // p3_grp_bolster, 3 slots, anchor = bolster

    // Even if a user places target word bolster in its exact slot and guesses randomly for the other 2,
    // bolster itself can only occupy 1 slot (1-to-1) and is ONLY correct in 1 slot!
    const targetWordId = grp.pool.find((w) => w.isTarget)!.id;
    const wrongWords = grp.pool.filter((w) => !w.isTarget);

    // Place bolster in slot 1 (correct), and swap the other 2 slots deliberately wrong
    state = drillReducer(state, {
      type: 'SELECT_CONTRAST_WORD',
      itemId: grp.id,
      slotId: grp.slots[0].id,
      wordId: targetWordId,
    });
    state = drillReducer(state, {
      type: 'SELECT_CONTRAST_WORD',
      itemId: grp.id,
      slotId: grp.slots[1].id,
      wordId: wrongWords[0].id, // inflate -> wrong for trade barriers
    });
    state = drillReducer(state, {
      type: 'SELECT_CONTRAST_WORD',
      itemId: grp.id,
      slotId: grp.slots[2].id,
      wordId: wrongWords[1].id, // erect -> wrong for wealth
    });
    state = drillReducer(state, {
      type: 'SUBMIT_CONTRAST_ITEM',
      set: BAND3_FLAGSHIP_SET,
      itemId: grp.id,
    });

    const results = state.contrastResults[grp.id];
    const correctInCluster = Object.values(results).filter((r) => r.outcome === 'correct').length;
    expect(correctInCluster).toBe(1);
    // Anchor word first encounter requires ALL slots in the cluster to be correct
    expect(state.firstEncounterByWord['bolster']).toBe('wrong');
  });

  it('scores total 22 points and grades Part 4 4+1 rejection accurately', () => {
    let state = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 5, autoStart: true });

    // Confirm overallTotal is 22 (5 + 6 + 6 + 5)
    expect(computeDrillSummary(BAND3_FLAGSHIP_SET, state).overallTotal).toBe(22);

    // Case A: User tries the naive "put all 5 target words into the 5 blanks" strategy -> fails!
    const naivePlacements = ['wb_pervasive', 'wb_bolster', 'wb_cursory', 'wb_tenuous', 'wb_mitigate'];
    naivePlacements.forEach((bankId, idx) => {
      state = drillReducer(state, {
        type: 'PLACE_CLOZE_CHIP',
        blankIndex: idx + 1,
        wordBankId: bankId,
      });
    });
    state = drillReducer(state, { type: 'SUBMIT_CLOZE', set: BAND3_FLAGSHIP_SET });

    const naiveSummary = computeDrillSummary(BAND3_FLAGSHIP_SET, state);
    expect(naiveSummary.parts.part4.points).toBe(4); // Blank 2 (prestigious) failed!
    expect(naiveSummary.clozeRejection?.word).toBe('bolster');
    expect(naiveSummary.clozeRejection?.outcome).toBe('wrong');
    expect(naiveSummary.clozeRejection?.misplacedBlankIndex).toBe(2);

    // Case B: User correctly places prestigious in Blank 2 and leaves bolster unplaced -> 5/5 + rejection correct!
    let cleanState = createInitialDrillState(BAND3_FLAGSHIP_SET, { sessionSeed: 5, autoStart: true });
    for (const blank of BAND3_FLAGSHIP_SET.part4_cloze.blanks) {
      cleanState = drillReducer(cleanState, {
        type: 'PLACE_CLOZE_CHIP',
        blankIndex: blank.index,
        wordBankId: blank.wordBankId,
      });
    }
    cleanState = drillReducer(cleanState, { type: 'SUBMIT_CLOZE', set: BAND3_FLAGSHIP_SET });
    const cleanSummary = computeDrillSummary(BAND3_FLAGSHIP_SET, cleanState);
    expect(cleanSummary.parts.part4.points).toBe(5);
    expect(cleanSummary.clozeRejection?.outcome).toBe('correct');
    const bolsterRow = cleanSummary.perWord.find((r) => r.lemma === 'bolster')!;
    expect(bolsterRow.part4Kind).toBe('rejection');
    expect(bolsterRow.part4).toBe('correct');
  });

  it('handles Levenshtein distance and typed cloze inflection hint on mitigated', () => {
    expect(levenshteinDistance('mitigated', 'mitgated')).toBe(1);
    const mitigateBlank = BAND3_FLAGSHIP_SET.part4_cloze.blanks[4]; // answer: "mitigated"

    expect(gradeTypedClozeInput('  MITIGATED ', mitigateBlank)).toEqual({ outcome: 'correct' });
    expect(gradeTypedClozeInput('mitigate', mitigateBlank)).toEqual({
      outcome: 'typo_near',
      inflectionHint: true,
    });
    expect(gradeTypedClozeInput('mitgated', mitigateBlank)).toEqual({ outcome: 'typo_near' });
    expect(gradeTypedClozeInput('bolstered', mitigateBlank)).toEqual({ outcome: 'wrong' });
  });
});
