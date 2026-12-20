import type { ClozeBlank, ClusterContrastItem, VocabSetV2 } from '@/schemas/vocabSet';
import type { AttemptEvent, AttemptOutcome } from '@/storage/db';
import { areCognatesOrSameWord, normalizeWordToken } from '@/lib/lemmatizer';

export type DrillPartKey = 'part1' | 'part2' | 'part3' | 'part4' | 'summary';
export type ClozeInputMode = 'chips' | 'typed';

export interface McqAnswerRecord {
  selectedOptionId: string;
  outcome: 'correct' | 'wrong';
}

export interface ContrastSlotResult {
  selectedWordId: string;
  outcome: 'correct' | 'wrong';
}

export interface ClozeBlankGrade {
  outcome: AttemptOutcome;
  submittedValue: string;
  mode: 'choice' | 'typed';
  inflectionHint?: boolean;
}

export interface ClozeRejectionGrade {
  word: string;
  lemma: string;
  outcome: 'correct' | 'wrong'; // correct = rightly excluded from all blanks; wrong = erroneously placed
  misplacedBlankIndex?: number;
}

export interface DrillSessionState {
  setId: string;
  sessionSeed: number;
  sessionStarted: boolean;
  activePart: DrillPartKey;
  blindMode: boolean;
  clozeMode: ClozeInputMode;

  // Deterministic per-session shuffles (prevent positional bias in Part 1, 2, 3, and 4)
  shuffledOptions: Record<string, string[]>; // Part 1: questionId -> optionId[]
  shuffledPoolIds: Record<string, string[]>; // Part 2/3: itemId -> poolWordId[]
  shuffledSlotIds: Record<string, string[]>; // Part 2/3: itemId -> slotId[]
  shuffledWordBankIds: string[]; // Part 4: 7 bank chip IDs

  // Part 1
  part1Answers: Record<string, McqAnswerRecord>;

  // Part 2 & Part 3 shared-pool multi-slot contrast state
  contrastSelections: Record<string, Record<string, string>>; // itemId -> { [slotId]: wordId }
  activeContrastSlot: Record<string, string | null>; // itemId -> focused slotId
  contrastSubmitted: Record<string, boolean>; // itemId -> submitted
  contrastResults: Record<string, Record<string, ContrastSlotResult>>; // itemId -> { [slotId]: result }

  // Part 4 (4+1 Cloze)
  activeBlankIndex: number | null;
  clozeChipPlacements: Record<number, string>; // blankIndex (1..5) -> wordBankId
  clozeTypedInputs: Record<number, string>; // blankIndex (1..5) -> raw string
  clozeSubmitted: boolean;
  clozeResults: Record<number, ClozeBlankGrade>;
  clozeRejectionResult: ClozeRejectionGrade | null;

  // First-encounter anchoring per target word inside this session
  firstEncounterByWord: Record<string, AttemptOutcome>;
}

export type DrillAction =
  | {
      type: 'RESET_SESSION';
      set: VocabSetV2;
      sessionSeed?: number;
      blindMode?: boolean;
      clozeMode?: ClozeInputMode;
      autoStart?: boolean;
    }
  | { type: 'START_SESSION'; blindMode?: boolean; clozeMode?: ClozeInputMode }
  | { type: 'SET_PART'; part: DrillPartKey }
  | { type: 'TOGGLE_BLIND_MODE'; blindMode?: boolean }
  | { type: 'SET_CLOZE_MODE'; mode: ClozeInputMode }
  | { type: 'ANSWER_PART1'; set: VocabSetV2; questionId: string; optionId: string }
  | { type: 'SELECT_CONTRAST_SLOT'; itemId: string; slotId: string | null }
  | { type: 'SELECT_CONTRAST_WORD'; itemId: string; wordId: string; slotId?: string }
  | { type: 'CLEAR_CONTRAST_SLOT'; itemId: string; slotId: string }
  | { type: 'SUBMIT_CONTRAST_ITEM'; set: VocabSetV2; itemId: string }
  | { type: 'SELECT_ACTIVE_BLANK'; blankIndex: number | null }
  | { type: 'PLACE_CLOZE_CHIP'; blankIndex: number; wordBankId: string }
  | { type: 'ASSIGN_CHIP_AUTO'; wordBankId: string }
  | { type: 'CLEAR_CLOZE_BLANK'; blankIndex: number }
  | { type: 'SET_CLOZE_TYPED'; blankIndex: number; value: string }
  | { type: 'SUBMIT_CLOZE'; set: VocabSetV2 };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringToSeed(input: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  const rand = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function gradeTypedClozeInput(
  rawInput: string,
  blank: ClozeBlank,
): { outcome: AttemptOutcome; inflectionHint?: boolean } {
  const cleaned = rawInput.trim().toLowerCase();
  if (!cleaned) return { outcome: 'wrong' };

  const accepted = blank.acceptedForms.map((f) => f.trim().toLowerCase());
  if (accepted.includes(cleaned)) {
    return { outcome: 'correct' };
  }

  const baseAnswer = blank.answerLemma.trim().toLowerCase();
  if (cleaned === baseAnswer && !accepted.includes(baseAnswer)) {
    return { outcome: 'typo_near', inflectionHint: true };
  }

  if (cleaned.length >= 4) {
    const minDist = Math.min(...accepted.map((form) => levenshteinDistance(cleaned, form)));
    if (minDist === 1) {
      return { outcome: 'typo_near' };
    }
  }

  return { outcome: 'wrong' };
}

function findContrastItem(set: VocabSetV2, itemId: string): ClusterContrastItem | undefined {
  return (
    set.part2_nuance.find((i) => i.id === itemId) ??
    set.part3_collocation.find((i) => i.id === itemId)
  );
}

export function createInitialDrillState(
  set: VocabSetV2,
  options?: {
    sessionSeed?: number;
    blindMode?: boolean;
    clozeMode?: ClozeInputMode;
    autoStart?: boolean;
  },
): DrillSessionState {
  const sessionSeed = options?.sessionSeed ?? Date.now();
  const shuffledOptions: Record<string, string[]> = {};
  const shuffledPoolIds: Record<string, string[]> = {};
  const shuffledSlotIds: Record<string, string[]> = {};
  const activeContrastSlot: Record<string, string | null> = {};

  for (const item of set.part1_synonym) {
    const qSeed = hashStringToSeed(`${set.id}:${item.id}`, sessionSeed);
    shuffledOptions[item.id] = deterministicShuffle(
      item.options.map((o) => o.id),
      qSeed,
    );
  }

  for (const item of [...set.part2_nuance, ...set.part3_collocation]) {
    const poolSeed = hashStringToSeed(`${set.id}:${item.id}:pool`, sessionSeed);
    const slotSeed = hashStringToSeed(`${set.id}:${item.id}:slots`, sessionSeed);
    shuffledPoolIds[item.id] = deterministicShuffle(
      item.pool.map((w) => w.id),
      poolSeed,
    );
    const sIds = deterministicShuffle(
      item.slots.map((s) => s.id),
      slotSeed,
    );
    shuffledSlotIds[item.id] = sIds;
    activeContrastSlot[item.id] = sIds[0] ?? null;
  }

  const bankSeed = hashStringToSeed(`${set.id}:wordBank`, sessionSeed);
  const shuffledWordBankIds = deterministicShuffle(
    set.part4_cloze.wordBank.map((w) => w.id),
    bankSeed,
  );

  return {
    setId: set.id,
    sessionSeed,
    sessionStarted: options?.autoStart ?? false,
    activePart: 'part1',
    blindMode: options?.blindMode ?? true,
    clozeMode: options?.clozeMode ?? 'chips',
    shuffledOptions,
    shuffledPoolIds,
    shuffledSlotIds,
    shuffledWordBankIds,
    part1Answers: {},
    contrastSelections: {},
    activeContrastSlot,
    contrastSubmitted: {},
    contrastResults: {},
    activeBlankIndex: 1,
    clozeChipPlacements: {},
    clozeTypedInputs: {},
    clozeSubmitted: false,
    clozeResults: {},
    clozeRejectionResult: null,
    firstEncounterByWord: {},
  };
}

function recordFirstEncounter(
  existing: Record<string, AttemptOutcome>,
  targetWord: string,
  outcome: AttemptOutcome,
): Record<string, AttemptOutcome> {
  const key = normalizeWordToken(targetWord);
  if (existing[key]) return existing;
  return { ...existing, [key]: outcome };
}

function nextEmptyContrastSlot(
  orderedSlotIds: string[],
  selections: Record<string, string>,
  currentSlotId: string | null,
): string | null {
  const startIdx = currentSlotId ? orderedSlotIds.indexOf(currentSlotId) : -1;
  for (let i = startIdx + 1; i < orderedSlotIds.length; i++) {
    if (!selections[orderedSlotIds[i]]) return orderedSlotIds[i];
  }
  for (const id of orderedSlotIds) {
    if (!selections[id]) return id;
  }
  return null;
}

function nextEmptyBlankIndex(
  placements: Record<number, string>,
  current: number | null,
): number | null {
  if (current !== null) {
    for (let i = current + 1; i <= 5; i++) {
      if (!placements[i]) return i;
    }
  }
  for (let i = 1; i <= 5; i++) {
    if (!placements[i]) return i;
  }
  return null;
}

export function drillReducer(state: DrillSessionState, action: DrillAction): DrillSessionState {
  switch (action.type) {
    case 'RESET_SESSION':
      return createInitialDrillState(action.set, {
        sessionSeed: action.sessionSeed,
        blindMode: action.blindMode ?? state.blindMode,
        clozeMode: action.clozeMode ?? state.clozeMode,
        autoStart: action.autoStart ?? false,
      });

    case 'START_SESSION':
      if (state.sessionStarted) return state;
      return {
        ...state,
        sessionStarted: true,
        blindMode: action.blindMode ?? state.blindMode,
        clozeMode: action.clozeMode ?? state.clozeMode,
      };

    case 'SET_PART':
      if (!state.sessionStarted) return state;
      return { ...state, activePart: action.part };

    case 'TOGGLE_BLIND_MODE':
      // Mode is strictly locked once the session starts
      if (state.sessionStarted) return state;
      return {
        ...state,
        blindMode: action.blindMode !== undefined ? action.blindMode : !state.blindMode,
      };

    case 'SET_CLOZE_MODE':
      // Mode is strictly locked once the session starts
      if (state.sessionStarted || state.clozeSubmitted) return state;
      return { ...state, clozeMode: action.mode };

    case 'ANSWER_PART1': {
      if (!state.sessionStarted || state.part1Answers[action.questionId]) return state;
      const q = action.set.part1_synonym.find((item) => item.id === action.questionId);
      if (!q) return state;
      const outcome: 'correct' | 'wrong' =
        action.optionId === q.correctOptionId ? 'correct' : 'wrong';
      return {
        ...state,
        part1Answers: {
          ...state.part1Answers,
          [action.questionId]: { selectedOptionId: action.optionId, outcome },
        },
        firstEncounterByWord: recordFirstEncounter(
          state.firstEncounterByWord,
          q.targetWord,
          outcome,
        ),
      };
    }

    case 'SELECT_CONTRAST_SLOT': {
      if (!state.sessionStarted || state.contrastSubmitted[action.itemId]) return state;
      return {
        ...state,
        activeContrastSlot: {
          ...state.activeContrastSlot,
          [action.itemId]: action.slotId,
        },
      };
    }

    case 'SELECT_CONTRAST_WORD': {
      if (!state.sessionStarted || state.contrastSubmitted[action.itemId]) return state;
      const orderedSlots = state.shuffledSlotIds[action.itemId] ?? [];
      const currentMap = { ...(state.contrastSelections[action.itemId] ?? {}) };

      // Resolve target slot: explicit slotId > focused slot > first empty slot
      let targetSlot =
        action.slotId ??
        state.activeContrastSlot[action.itemId] ??
        nextEmptyContrastSlot(orderedSlots, currentMap, null);

      // If word is already placed in the targetSlot, toggle it off
      if (targetSlot && currentMap[targetSlot] === action.wordId) {
        delete currentMap[targetSlot];
        return {
          ...state,
          contrastSelections: {
            ...state.contrastSelections,
            [action.itemId]: currentMap,
          },
          activeContrastSlot: {
            ...state.activeContrastSlot,
            [action.itemId]: targetSlot,
          },
        };
      }

      // If no slot was active (all slots full) and user clicked an already-placed word, unplace it
      const existingSlotEntry = Object.entries(currentMap).find(([, wId]) => wId === action.wordId);
      if (!targetSlot) {
        if (existingSlotEntry) {
          delete currentMap[existingSlotEntry[0]];
          return {
            ...state,
            contrastSelections: {
              ...state.contrastSelections,
              [action.itemId]: currentMap,
            },
            activeContrastSlot: {
              ...state.activeContrastSlot,
              [action.itemId]: existingSlotEntry[0],
            },
          };
        }
        targetSlot = orderedSlots[0] ?? null;
      }
      if (!targetSlot) return state;

      // Move word out of any other slot in the same group (1-to-1 matching!)
      if (existingSlotEntry && existingSlotEntry[0] !== targetSlot) {
        delete currentMap[existingSlotEntry[0]];
      }
      currentMap[targetSlot] = action.wordId;

      return {
        ...state,
        contrastSelections: {
          ...state.contrastSelections,
          [action.itemId]: currentMap,
        },
        activeContrastSlot: {
          ...state.activeContrastSlot,
          [action.itemId]: nextEmptyContrastSlot(orderedSlots, currentMap, targetSlot),
        },
      };
    }

    case 'CLEAR_CONTRAST_SLOT': {
      if (!state.sessionStarted || state.contrastSubmitted[action.itemId]) return state;
      const currentMap = { ...(state.contrastSelections[action.itemId] ?? {}) };
      delete currentMap[action.slotId];
      return {
        ...state,
        contrastSelections: {
          ...state.contrastSelections,
          [action.itemId]: currentMap,
        },
        activeContrastSlot: {
          ...state.activeContrastSlot,
          [action.itemId]: action.slotId,
        },
      };
    }

    case 'SUBMIT_CONTRAST_ITEM': {
      if (!state.sessionStarted || state.contrastSubmitted[action.itemId]) return state;
      const item = findContrastItem(action.set, action.itemId);
      if (!item) return state;

      const selections = state.contrastSelections[action.itemId] ?? {};
      // Guard: all slots in this cluster must be filled before grading
      const allFilled = item.slots.every((s) => Boolean(selections[s.id]));
      if (!allFilled) return state;

      const slotResults: Record<string, ContrastSlotResult> = {};
      let allCorrect = true;
      for (const slot of item.slots) {
        const selectedWordId = selections[slot.id];
        const outcome: 'correct' | 'wrong' =
          selectedWordId === slot.correctWordId ? 'correct' : 'wrong';
        if (outcome === 'wrong') allCorrect = false;
        slotResults[slot.id] = { selectedWordId, outcome };
      }

      return {
        ...state,
        contrastSubmitted: {
          ...state.contrastSubmitted,
          [action.itemId]: true,
        },
        contrastResults: {
          ...state.contrastResults,
          [action.itemId]: slotResults,
        },
        activeContrastSlot: {
          ...state.activeContrastSlot,
          [action.itemId]: null,
        },
        firstEncounterByWord: recordFirstEncounter(
          state.firstEncounterByWord,
          item.anchorWord,
          allCorrect ? 'correct' : 'wrong',
        ),
      };
    }

    case 'SELECT_ACTIVE_BLANK':
      if (!state.sessionStarted || state.clozeSubmitted) return state;
      return { ...state, activeBlankIndex: action.blankIndex };

    case 'PLACE_CLOZE_CHIP': {
      if (!state.sessionStarted || state.clozeSubmitted) return state;
      const nextPlacements: Record<number, string> = {};
      for (const [k, v] of Object.entries(state.clozeChipPlacements)) {
        const idx = Number(k);
        if (v !== action.wordBankId) {
          nextPlacements[idx] = v;
        }
      }
      nextPlacements[action.blankIndex] = action.wordBankId;
      return {
        ...state,
        clozeChipPlacements: nextPlacements,
        activeBlankIndex: nextEmptyBlankIndex(nextPlacements, action.blankIndex),
      };
    }

    case 'ASSIGN_CHIP_AUTO': {
      if (!state.sessionStarted || state.clozeSubmitted) return state;
      const existingEntry = Object.entries(state.clozeChipPlacements).find(
        ([, bankId]) => bankId === action.wordBankId,
      );
      if (existingEntry) {
        const removedIdx = Number(existingEntry[0]);
        const nextPlacements = { ...state.clozeChipPlacements };
        delete nextPlacements[removedIdx];
        return {
          ...state,
          clozeChipPlacements: nextPlacements,
          activeBlankIndex: removedIdx,
        };
      }

      const targetBlank =
        state.activeBlankIndex !== null
          ? state.activeBlankIndex
          : nextEmptyBlankIndex(state.clozeChipPlacements, null);

      if (targetBlank === null) return state;

      const nextPlacements = {
        ...state.clozeChipPlacements,
        [targetBlank]: action.wordBankId,
      };
      return {
        ...state,
        clozeChipPlacements: nextPlacements,
        activeBlankIndex: nextEmptyBlankIndex(nextPlacements, targetBlank),
      };
    }

    case 'CLEAR_CLOZE_BLANK': {
      if (!state.sessionStarted || state.clozeSubmitted) return state;
      const nextPlacements = { ...state.clozeChipPlacements };
      delete nextPlacements[action.blankIndex];
      return {
        ...state,
        clozeChipPlacements: nextPlacements,
        activeBlankIndex: action.blankIndex,
      };
    }

    case 'SET_CLOZE_TYPED': {
      if (!state.sessionStarted || state.clozeSubmitted) return state;
      return {
        ...state,
        clozeTypedInputs: {
          ...state.clozeTypedInputs,
          [action.blankIndex]: action.value,
        },
      };
    }

    case 'SUBMIT_CLOZE': {
      if (!state.sessionStarted || state.clozeSubmitted) return state;
      const results: Record<number, ClozeBlankGrade> = {};
      let firstEnc = state.firstEncounterByWord;
      const bankMap = new Map(action.set.part4_cloze.wordBank.map((w) => [w.id, w]));

      for (const blank of action.set.part4_cloze.blanks) {
        if (state.clozeMode === 'chips') {
          const placedId = state.clozeChipPlacements[blank.index];
          const placedChip = placedId ? bankMap.get(placedId) : undefined;
          const outcome: AttemptOutcome =
            placedId === blank.wordBankId ? 'correct' : 'wrong';
          results[blank.index] = {
            outcome,
            submittedValue: placedChip?.word ?? '',
            mode: 'choice',
          };
          firstEnc = recordFirstEncounter(firstEnc, blank.targetWord, outcome);
        } else {
          const raw = state.clozeTypedInputs[blank.index] ?? '';
          const graded = gradeTypedClozeInput(raw, blank);
          results[blank.index] = {
            outcome: graded.outcome,
            submittedValue: raw.trim(),
            mode: 'typed',
            inflectionHint: graded.inflectionHint,
          };
          firstEnc = recordFirstEncounter(firstEnc, blank.targetWord, graded.outcome);
        }
      }

      // Compute 4+1 rejection outcome for the unused target word (e.g. bolster)
      let rejectionResult: ClozeRejectionGrade | null = null;
      const rejectedChip = action.set.part4_cloze.wordBank.find(
        (w) => w.role === 'rejected_target',
      );
      if (rejectedChip) {
        let misplacedBlankIndex: number | undefined;
        if (state.clozeMode === 'chips') {
          const found = Object.entries(state.clozeChipPlacements).find(
            ([, bId]) => bId === rejectedChip.id,
          );
          if (found) misplacedBlankIndex = Number(found[0]);
        } else {
          for (const blank of action.set.part4_cloze.blanks) {
            const raw = (state.clozeTypedInputs[blank.index] ?? '').trim();
            if (raw && areCognatesOrSameWord(raw, rejectedChip.baseLemma)) {
              misplacedBlankIndex = blank.index;
              break;
            }
          }
        }
        const rejOutcome: 'correct' | 'wrong' =
          misplacedBlankIndex === undefined ? 'correct' : 'wrong';
        rejectionResult = {
          word: rejectedChip.word,
          lemma: normalizeWordToken(rejectedChip.baseLemma),
          outcome: rejOutcome,
          misplacedBlankIndex,
        };
        firstEnc = recordFirstEncounter(firstEnc, rejectedChip.baseLemma, rejOutcome);
      }

      return {
        ...state,
        clozeSubmitted: true,
        clozeResults: results,
        clozeRejectionResult: rejectionResult,
        firstEncounterByWord: firstEnc,
      };
    }

    default:
      return state;
  }
}

export function buildAttemptEvent(params: {
  setId: string;
  targetWord: string;
  part: AttemptEvent['part'];
  questionId: string;
  mode: AttemptEvent['mode'];
  outcome: AttemptOutcome;
  submittedValue: string;
  timestamp?: string;
}): AttemptEvent {
  const ts = params.timestamp ?? new Date().toISOString();
  return {
    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    timestamp: ts,
    setId: params.setId,
    targetWord: normalizeWordToken(params.targetWord),
    part: params.part,
    questionId: params.questionId,
    mode: params.mode,
    outcome: params.outcome,
    submittedValue: params.submittedValue,
  };
}

export interface WordSummaryRow {
  word: string;
  lemma: string;
  zhGloss: string;
  part1: AttemptOutcome | null;
  contextPart: 'part2' | 'part3';
  contextCorrectCount: number;
  contextTotalCount: number;
  contextSubmitted: boolean;
  part4Kind: 'blank' | 'rejection';
  part4: AttemptOutcome | null;
  firstEncounter: AttemptOutcome | null;
}

export interface PartAccuracy {
  answered: number;
  total: number;
  points: number;
  accuracy: number;
}

export interface DrillSummary {
  parts: {
    part1: PartAccuracy;
    part2: PartAccuracy;
    part3: PartAccuracy;
    part4: PartAccuracy;
  };
  overallPoints: number;
  overallTotal: number;
  overallAnswered: number;
  overallAccuracy: number;
  completedAll: boolean;
  perWord: WordSummaryRow[];
  clozeRejection: ClozeRejectionGrade | null;
}

function outcomePoints(outcome: AttemptOutcome | undefined | null): number {
  if (outcome === 'correct') return 1;
  if (outcome === 'typo_near') return 0.5;
  return 0;
}

function computeContrastPartAccuracy(
  items: ClusterContrastItem[],
  state: DrillSessionState,
): PartAccuracy {
  let total = 0;
  let answered = 0;
  let points = 0;

  for (const item of items) {
    total += item.slots.length;
    if (state.contrastSubmitted[item.id]) {
      answered += item.slots.length;
      const resMap = state.contrastResults[item.id] ?? {};
      for (const slot of item.slots) {
        points += outcomePoints(resMap[slot.id]?.outcome);
      }
    }
  }

  return {
    answered,
    total,
    points,
    accuracy: total > 0 ? points / total : 0,
  };
}

export function computeDrillSummary(
  set: VocabSetV2,
  state: DrillSessionState,
): DrillSummary {
  const p1Total = set.part1_synonym.length;
  const p1Answered = Object.keys(state.part1Answers).length;
  const p1Points = Object.values(state.part1Answers).reduce(
    (sum, a) => sum + outcomePoints(a.outcome),
    0,
  );

  const p2 = computeContrastPartAccuracy(set.part2_nuance, state);
  const p3 = computeContrastPartAccuracy(set.part3_collocation, state);

  const p4Total = set.part4_cloze.blanks.length;
  const p4Answered = state.clozeSubmitted ? p4Total : 0;
  const p4Points = Object.values(state.clozeResults).reduce(
    (sum, r) => sum + outcomePoints(r.outcome),
    0,
  );

  const overallTotal = p1Total + p2.total + p3.total + p4Total;
  const overallAnswered = p1Answered + p2.answered + p3.answered + p4Answered;
  const overallPoints = p1Points + p2.points + p3.points + p4Points;
  const completedAll = overallAnswered === overallTotal;

  const rejectedChip = set.part4_cloze.wordBank.find((w) => w.role === 'rejected_target');
  const rejectedLemma = rejectedChip ? normalizeWordToken(rejectedChip.baseLemma) : null;

  const perWord: WordSummaryRow[] = set.targetWords.map((entry) => {
    const key = normalizeWordToken(entry.lemma || entry.word);
    const p1Item = set.part1_synonym.find((q) => normalizeWordToken(q.targetWord) === key);
    const p2Item = set.part2_nuance.find((q) => normalizeWordToken(q.anchorWord) === key);
    const p3Item = set.part3_collocation.find((q) => normalizeWordToken(q.anchorWord) === key);

    const p1Out = p1Item ? state.part1Answers[p1Item.id]?.outcome ?? null : null;

    const contextPart: 'part2' | 'part3' = p2Item ? 'part2' : 'part3';
    const contextItem = p2Item ?? p3Item;
    const contextTotalCount = contextItem?.slots.length ?? 0;
    const contextSubmitted = contextItem ? Boolean(state.contrastSubmitted[contextItem.id]) : false;
    const contextCorrectCount =
      contextItem && contextSubmitted
        ? contextItem.slots.filter(
            (s) => state.contrastResults[contextItem.id]?.[s.id]?.outcome === 'correct',
          ).length
        : 0;

    let part4Kind: 'blank' | 'rejection' = 'blank';
    let part4Out: AttemptOutcome | null = null;
    if (rejectedLemma === key) {
      part4Kind = 'rejection';
      part4Out = state.clozeSubmitted ? state.clozeRejectionResult?.outcome ?? null : null;
    } else {
      const directBlank = set.part4_cloze.blanks.find(
        (b) => normalizeWordToken(b.answerLemma) === key,
      );
      part4Out = directBlank ? state.clozeResults[directBlank.index]?.outcome ?? null : null;
    }

    return {
      word: entry.word,
      lemma: key,
      zhGloss: entry.zhGloss,
      part1: p1Out,
      contextPart,
      contextCorrectCount,
      contextTotalCount,
      contextSubmitted,
      part4Kind,
      part4: part4Out,
      firstEncounter: state.firstEncounterByWord[key] ?? null,
    };
  });

  return {
    parts: {
      part1: { answered: p1Answered, total: p1Total, points: p1Points, accuracy: p1Points / p1Total },
      part2: p2,
      part3: p3,
      part4: { answered: p4Answered, total: p4Total, points: p4Points, accuracy: p4Points / p4Total },
    },
    overallPoints,
    overallTotal,
    overallAnswered,
    overallAccuracy: overallTotal > 0 ? overallPoints / overallTotal : 0,
    completedAll,
    perWord,
    clozeRejection: state.clozeRejectionResult,
  };
}
