import { z } from 'zod';

export const DifficultyBandSchema = z.enum(['band1', 'band2', 'band3', 'band4']);
export type DifficultyBand = z.infer<typeof DifficultyBandSchema>;

export interface BandDisplayMeta {
  band: DifficultyBand;
  label: string;
  shortLabel: string;
  subtitle: string;
  anchors: string[];
}

export const BAND_DISPLAY_META: Record<DifficultyBand, BandDisplayMeta> = {
  band1: {
    band: 'band1',
    label: 'Band 1 · B1 核心阅读',
    shortLabel: 'Band 1 · B1',
    subtitle: '基础外刊与叙事阅读核心词',
    anchors: ['adapt', 'barrier', 'decline', 'emerge', 'maintain', 'reveal', 'shift', 'sustain'],
  },
  band2: {
    band: 'band2',
    label: 'Band 2 · B2 进阶阅读',
    shortLabel: 'Band 2 · B2',
    subtitle: '六级 / 雅思 6.5 水平通用书面语',
    anchors: ['allocate', 'coherent', 'diminish', 'foster', 'incentive', 'subtle', 'undermine', 'viable'],
  },
  band3: {
    band: 'band3',
    label: 'Band 3 · C1 深度社论',
    shortLabel: 'Band 3 · C1',
    subtitle: 'The Economist / 雅思 7.5+ / 托福深度议论文',
    anchors: ['cursory', 'tenuous', 'bolster', 'mitigate', 'pervasive', 'pragmatic', 'exacerbate', 'corroborate'],
  },
  band4: {
    band: 'band4',
    label: 'Band 4 · C2 / GRE 学术高阶',
    shortLabel: 'Band 4 · C2/GRE',
    subtitle: '学术评论、高阶文学与 GRE Verbal 精度词',
    anchors: ['equivocal', 'obsequious', 'perfunctory', 'recalcitrant', 'trenchant', 'disingenuous', 'laconic', 'mercurial'],
  },
};

export const ConnotationLevelSchema = z.union([
  z.literal(-2),
  z.literal(-1),
  z.literal(0),
  z.literal(1),
  z.literal(2),
]);
export type ConnotationLevel = z.infer<typeof ConnotationLevelSchema>;

export const FormalityLevelSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);
export type FormalityLevel = z.infer<typeof FormalityLevelSchema>;

/**
 * LLM-facing flexible enum coercers: accept BOTH quoted strings ("-1", "4") and numbers (-1, 4),
 * clamping safely to valid discrete scales so fast/flash models never fail on string-vs-number formatting.
 */
function coerceConnotation(raw: unknown): ConnotationLevel {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  if (n <= -2) return -2;
  if (n === -1) return -1;
  if (n === 1) return 1;
  if (n >= 2) return 2;
  return 0;
}

function coerceFormality(raw: unknown): FormalityLevel {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 3;
  if (n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n === 4) return 4;
  return 5;
}

export const LlmConnotationLevelSchema = z
  .union([z.enum(['-2', '-1', '0', '1', '2']), z.number()])
  .optional()
  .default('0')
  .transform(coerceConnotation);

export const LlmFormalityLevelSchema = z
  .union([z.enum(['1', '2', '3', '4', '5']), z.number()])
  .optional()
  .default('3')
  .transform(coerceFormality);

export const SwapVerdictSchema = z.enum(['exact', 'awkward', 'contradicts']);
export type SwapVerdict = z.infer<typeof SwapVerdictSchema>;

export const OptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  rationale: z.string().min(1),
});
export type QuizOption = z.infer<typeof OptionSchema>;

export const WordEntrySchema = z.object({
  word: z.string().min(1),
  lemma: z.string().min(1),
  ipa: z.string(),
  pos: z.string().min(1),
  zhGloss: z.string().min(1),
  enGloss: z.string().min(1),
  connotationLevel: ConnotationLevelSchema,
  register: z.string(),
  collocations: z.array(z.string().min(1)).max(6),
  example: z.string(),
  exampleZh: z.string(),
});
export type WordEntry = z.infer<typeof WordEntrySchema>;

const LlmWordEntrySchema = z.object({
  word: z.string().min(1),
  lemma: z.string().optional(),
  ipa: z.string().optional().default(''),
  pos: z.string().optional().default('word'),
  zhGloss: z.string().min(1),
  enGloss: z.string().min(1),
  connotationLevel: LlmConnotationLevelSchema,
  register: z.string().optional().default('Formal'),
  collocations: z.array(z.string().min(1)).optional().default([]),
  example: z.string().optional().default(''),
  exampleZh: z.string().optional().default(''),
});

export const Part1SynonymItemSchema = z.object({
  id: z.string().min(1),
  targetWord: z.string().min(1),
  pos: z.string().min(1),
  options: z.array(OptionSchema).length(4),
  correctOptionId: z.string().min(1),
});
export type Part1SynonymItem = z.infer<typeof Part1SynonymItemSchema>;

// --- v2 Shared-Pool Multi-Slot Contrast Model (Part 2 & Part 3 + Nuance Focus Template) ---

export const ContrastWordSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  ipa: z.string(),
  coreGloss: z.string().min(1),
  zhGloss: z.string().min(1),
  connotationLevel: ConnotationLevelSchema,
  formalityLevel: FormalityLevelSchema,
  register: z.string(),
  goodCollocations: z.array(z.string().min(1)).max(6),
  avoidWith: z.string(),
  isTarget: z.boolean(),
});
export type ContrastWord = z.infer<typeof ContrastWordSchema>;

const LlmContrastWordSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  ipa: z.string().optional().default(''),
  coreGloss: z.string().min(1),
  zhGloss: z.string().min(1),
  connotationLevel: LlmConnotationLevelSchema,
  formalityLevel: LlmFormalityLevelSchema,
  register: z.string().optional().default('Formal'),
  goodCollocations: z.array(z.string().min(1)).optional().default([]),
  avoidWith: z.string().optional().default('注意语境与搭配边界'),
  isTarget: z.boolean(),
});

export const SlotVerdictSchema = z.object({
  wordId: z.string().min(1),
  verdict: SwapVerdictSchema,
  explanation: z.string().min(1),
});
export type SlotVerdict = z.infer<typeof SlotVerdictSchema>;

export const ContrastSlotSchema = z.object({
  id: z.string().min(1),
  sentenceWithBlank: z.string().min(1),
  cuePhrases: z.array(z.string().min(1)).min(1),
  correctWordId: z.string().min(1),
  verdicts: z.array(SlotVerdictSchema).length(4),
});
export type ContrastSlot = z.infer<typeof ContrastSlotSchema>;

export const ClusterContrastItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['nuance', 'collocation']),
  anchorWord: z.string().min(1),
  pool: z.array(ContrastWordSchema).length(4),
  slots: z.array(ContrastSlotSchema).min(2).max(3),
});
export type ClusterContrastItem = z.infer<typeof ClusterContrastItemSchema>;

const LlmClusterContrastItemSchema = ClusterContrastItemSchema.extend({
  pool: z.array(LlmContrastWordSchema).length(4),
});

// --- v2 4+1 Cloze Model ---

export const ClozeBankRoleSchema = z.enum([
  'target_answer',
  'pool_answer',
  'rejected_target',
  'distractor',
]);
export type ClozeBankRole = z.infer<typeof ClozeBankRoleSchema>;

export const ClozeWordBankItemSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  baseLemma: z.string().min(1),
  role: ClozeBankRoleSchema,
  isDistractor: z.boolean(), // true for both rejected_target and distractor
  whyNotFit: z.string(), // Required non-empty string when isDistractor === true; "" otherwise
});
export type ClozeWordBankItem = z.infer<typeof ClozeWordBankItemSchema>;

const LlmClozeWordBankItemSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  baseLemma: z.string().optional(),
  role: ClozeBankRoleSchema,
  isDistractor: z.boolean(),
  whyNotFit: z.string().optional().default(''),
});

export const ClozeBlankSchema = z.object({
  index: z.number().int().min(1).max(5),
  answerLemma: z.string().min(1), // Base lemma of the blank's actual answer (target OR pool carryover)
  targetWord: z.string().min(1), // Target word attributed for mastery/FSRS tracking
  wordBankId: z.string().min(1),
  answer: z.string().min(1), // Exact surface form in context (e.g. "mitigated")
  acceptedForms: z.array(z.string().min(1)).min(1),
  grammarHint: z.string(),
  firstLetterHint: z.string().min(1),
  rationale: z.string().min(1),
});
export type ClozeBlank = z.infer<typeof ClozeBlankSchema>;

const LlmClozeBlankSchema = z.object({
  index: z.coerce.number().int().min(1).max(5),
  answerLemma: z.string().optional(),
  targetWord: z.string().optional(),
  wordBankId: z.string().min(1),
  answer: z.string().min(1),
  acceptedForms: z.array(z.string().min(1)).optional(),
  grammarHint: z.string().optional().default(''),
  rationale: z.string().min(1),
});

export const Part4ClozeSchema = z.object({
  title: z.string().min(1),
  passageWithMarkers: z.string().min(1),
  wordBank: z.array(ClozeWordBankItemSchema).length(7),
  blanks: z.array(ClozeBlankSchema).length(5),
});
export type Part4Cloze = z.infer<typeof Part4ClozeSchema>;

const LlmPart4ClozeSchema = z.object({
  title: z.string().min(1),
  passageWithMarkers: z.string().min(1),
  wordBank: z.array(LlmClozeWordBankItemSchema).length(7),
  blanks: z.array(LlmClozeBlankSchema).length(5),
});

export const VocabSetMetaSchema = z.object({
  band: DifficultyBandSchema,
  topic: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string(),
  estimatedMinutes: z.number().int().min(3).max(30),
  reviewWordsIncluded: z.array(z.string()),
});
export type VocabSetMeta = z.infer<typeof VocabSetMetaSchema>;

const LlmVocabSetMetaSchema = z.object({
  band: DifficultyBandSchema,
  topic: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().optional().default(''),
  estimatedMinutes: z.coerce.number().int().min(3).max(30).optional().default(11),
  reviewWordsIncluded: z.array(z.string()).optional().default([]),
});

// --- Template 1: Standard 4-Part Set (v2) ---

export const LlmStandardSetPayloadSchema = z.object({
  kind: z.literal('standard'),
  meta: LlmVocabSetMetaSchema,
  targetWords: z.array(LlmWordEntrySchema).length(5),
  part1_synonym: z.array(Part1SynonymItemSchema).length(5),
  part2_nuance: z.array(LlmClusterContrastItemSchema).length(3),
  part3_collocation: z.array(LlmClusterContrastItemSchema).length(2),
  part4_cloze: LlmPart4ClozeSchema,
});
export type LlmStandardSetPayload = z.infer<typeof LlmStandardSetPayloadSchema>;

export const VocabSetV2Schema = z.object({
  schemaVersion: z.literal(2),
  kind: z.literal('standard'),
  id: z.string().min(1),
  createdAt: z.string().datetime(),
  source: z.enum(['builtin', 'byok', 'imported']),
  meta: VocabSetMetaSchema,
  targetWords: z.array(WordEntrySchema).length(5),
  part1_synonym: z.array(Part1SynonymItemSchema).length(5),
  part2_nuance: z.array(ClusterContrastItemSchema).length(3),
  part3_collocation: z.array(ClusterContrastItemSchema).length(2),
  part4_cloze: Part4ClozeSchema,
});
export type VocabSetV2 = z.infer<typeof VocabSetV2Schema>;

// --- Template 2: Nuance-Focused Drill Set (Part 2 + Part 3 only, for near-synonym clusters) ---

export const LlmNuanceFocusSetPayloadSchema = z.object({
  kind: z.literal('nuance'),
  sharedSense: z.string().min(1),
  meta: LlmVocabSetMetaSchema,
  targetWords: z.array(LlmWordEntrySchema).min(2).max(4),
  part2_nuance: z.array(LlmClusterContrastItemSchema).min(1).max(2),
  part3_collocation: z.array(LlmClusterContrastItemSchema).min(1).max(2),
});
export type LlmNuanceFocusSetPayload = z.infer<typeof LlmNuanceFocusSetPayloadSchema>;

export const NuanceFocusSetV2Schema = z.object({
  schemaVersion: z.literal(2),
  kind: z.literal('nuance'),
  sharedSense: z.string().min(1),
  id: z.string().min(1),
  createdAt: z.string().datetime(),
  source: z.enum(['builtin', 'byok', 'imported']),
  meta: VocabSetMetaSchema,
  targetWords: z.array(WordEntrySchema).min(2).max(4),
  part2_nuance: z.array(ClusterContrastItemSchema).min(1).max(2),
  part3_collocation: z.array(ClusterContrastItemSchema).min(1).max(2),
});
export type NuanceFocusSetV2 = z.infer<typeof NuanceFocusSetV2Schema>;

export type AnyVocabSetV2 = VocabSetV2 | NuanceFocusSetV2;

/**
 * Deterministic client-side generator for first-letter hints in Part 4 hand-typed mode.
 */
export function generateFirstLetterHint(answer: string): string {
  return answer
    .trim()
    .split(/(\s+|-)/)
    .map((segment) => {
      if (!segment || /^\s+$/.test(segment) || segment === '-') {
        return segment;
      }
      const chars = Array.from(segment);
      return chars
        .map((ch, idx) => {
          if (idx === 0 || !/[a-zA-Z]/.test(ch)) return ch;
          return '_';
        })
        .join(' ');
    })
    .join('');
}

function hydrateWordEntry(entry: z.infer<typeof LlmWordEntrySchema>): WordEntry {
  const cleanWord = entry.word.trim();
  return {
    word: cleanWord,
    lemma: (entry.lemma ?? '').trim() || cleanWord.toLowerCase(),
    ipa: entry.ipa ?? '',
    pos: entry.pos || 'word',
    zhGloss: entry.zhGloss,
    enGloss: entry.enGloss,
    connotationLevel: entry.connotationLevel,
    register: entry.register || 'Formal',
    collocations: (entry.collocations ?? []).slice(0, 6),
    example: entry.example ?? '',
    exampleZh: entry.exampleZh ?? '',
  };
}

function hydrateContrastItem(
  item: z.infer<typeof LlmClusterContrastItemSchema>,
): ClusterContrastItem {
  return {
    ...item,
    pool: item.pool.map((w) => ({
      ...w,
      ipa: w.ipa ?? '',
      register: w.register || 'Formal',
      goodCollocations: (w.goodCollocations ?? []).slice(0, 6),
      avoidWith: w.avoidWith || '注意语境与搭配边界',
      connotationLevel: w.connotationLevel,
      formalityLevel: w.formalityLevel,
    })),
  };
}

export function hydrateStandardPayloadToV2(
  payload: LlmStandardSetPayload,
  options: { id: string; createdAt: string; source: 'builtin' | 'byok' | 'imported' },
): VocabSetV2 {
  const hydratedBank: ClozeWordBankItem[] = payload.part4_cloze.wordBank.map((wb) => ({
    ...wb,
    baseLemma: (wb.baseLemma ?? '').trim() || wb.word.trim().toLowerCase(),
    whyNotFit: wb.whyNotFit ?? '',
  }));
  const bankById = new Map(hydratedBank.map((b) => [b.id, b]));

  return {
    schemaVersion: 2,
    kind: 'standard',
    id: options.id,
    createdAt: options.createdAt,
    source: options.source,
    meta: payload.meta,
    targetWords: payload.targetWords.map(hydrateWordEntry),
    part1_synonym: payload.part1_synonym,
    part2_nuance: payload.part2_nuance.map(hydrateContrastItem),
    part3_collocation: payload.part3_collocation.map(hydrateContrastItem),
    part4_cloze: {
      title: payload.part4_cloze.title,
      passageWithMarkers: payload.part4_cloze.passageWithMarkers,
      wordBank: hydratedBank,
      blanks: payload.part4_cloze.blanks.map((blank) => {
        const wb = bankById.get(blank.wordBankId);
        const fallbackLemma = wb?.baseLemma || blank.answer.trim().toLowerCase();
        const answerLemma = (blank.answerLemma ?? '').trim() || fallbackLemma;
        const targetWord = (blank.targetWord ?? '').trim() || answerLemma;
        const accepted =
          blank.acceptedForms && blank.acceptedForms.length > 0
            ? blank.acceptedForms
            : [blank.answer];
        return {
          index: blank.index,
          answerLemma,
          targetWord,
          wordBankId: blank.wordBankId,
          answer: blank.answer,
          acceptedForms: accepted,
          grammarHint: blank.grammarHint ?? '',
          firstLetterHint: generateFirstLetterHint(blank.answer),
          rationale: blank.rationale,
        };
      }),
    },
  };
}

export function hydrateNuancePayloadToV2(
  payload: LlmNuanceFocusSetPayload,
  options: { id: string; createdAt: string; source: 'builtin' | 'byok' | 'imported' },
): NuanceFocusSetV2 {
  return {
    schemaVersion: 2,
    kind: 'nuance',
    sharedSense: payload.sharedSense,
    id: options.id,
    createdAt: options.createdAt,
    source: options.source,
    meta: payload.meta,
    targetWords: payload.targetWords.map(hydrateWordEntry),
    part2_nuance: payload.part2_nuance.map(hydrateContrastItem),
    part3_collocation: payload.part3_collocation.map(hydrateContrastItem),
  };
}
