import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import {
  BAND_DISPLAY_META,
  LlmStandardSetPayloadSchema,
  type ClusterContrastItem,
  type DifficultyBand,
  type LlmStandardSetPayload,
} from '@/schemas/vocabSet';
import {
  parseAndValidateAnyVocabSet,
  validateContrastItem,
} from '@/lib/validator';
import {
  callLlmChat,
  type GenerateSetProgress,
  type GenerateSetResult,
} from '@/lib/llmClient';
import type { LlmConfigSnapshot } from '@/store/useSecretStore';
import type { StandardPromptOptions } from '@/lib/prompts';
import { normalizeWordToken } from '@/lib/lemmatizer';

const Stage1Schema = LlmStandardSetPayloadSchema.pick({
  meta: true,
  targetWords: true,
  part1_synonym: true,
});

const Stage2Schema = LlmStandardSetPayloadSchema.pick({
  part2_nuance: true,
});

const Stage3Schema = LlmStandardSetPayloadSchema.pick({
  part3_collocation: true,
});

const Stage4Schema = LlmStandardSetPayloadSchema.pick({
  part4_cloze: true,
});

type Stage1Data = z.infer<typeof Stage1Schema>;
type Stage2Data = z.infer<typeof Stage2Schema>;
type Stage3Data = z.infer<typeof Stage3Schema>;

function extractAndRepairJson(raw: string): unknown {
  // Strip <think>...</think> reasoning blocks emitted by hybrid/thinking models before scanning for JSON braces
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
  const fenced = withoutThink.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  let candidate = fenced ? fenced[1].trim() : withoutThink;
  if (!fenced) {
    const first = withoutThink.indexOf('{');
    const last = withoutThink.lastIndexOf('}');
    if (first !== -1 && last > first) {
      candidate = withoutThink.slice(first, last + 1);
    }
  }
  return JSON.parse(jsonrepair(candidate));
}

function formatZodIssues(issues: z.ZodIssue[]): string[] {
  return issues.map((iss) => {
    const p = iss.path.length > 0 ? iss.path.join('.') : '(root)';
    return `${p}: ${iss.message}`;
  });
}

function ensureVerbatimCuePhrases(
  sentence: string,
  cuePhrases: string[],
): string[] {
  const lower = sentence.toLowerCase();
  const valid = cuePhrases
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && lower.includes(c.toLowerCase()));
  if (valid.length > 0) return valid;

  // Deterministic fallback: pick a meaningful 2-3 word non-blank span from the sentence
  const segments = sentence
    .split(/_{3,}/)
    .map((s) => s.replace(/^[\s,.;:!?]+|[\s,.;:!?]+$/g, '').trim())
    .filter((s) => s.length >= 4);
  if (segments.length > 0) {
    const words = segments[0].split(/\s+/).filter(Boolean);
    const span = words.slice(0, Math.min(3, words.length)).join(' ');
    if (span && lower.includes(span.toLowerCase())) {
      return [span];
    }
  }
  return cuePhrases.length > 0 ? cuePhrases : ['context'];
}

function normalizeClozeReadingOrder(rawCloze: unknown): unknown {
  if (!rawCloze || typeof rawCloze !== 'object') return rawCloze;
  const cloze = { ...(rawCloze as Record<string, unknown>) };
  if (typeof cloze.passageWithMarkers !== 'string' || !Array.isArray(cloze.blanks)) {
    return rawCloze;
  }

  // Collect marker indices in exact left-to-right reading order
  const order: number[] = [];
  const seen = new Set<number>();
  for (const m of cloze.passageWithMarkers.matchAll(/\{\{(\d+)\}\}/g)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 5 && !seen.has(n)) {
      seen.add(n);
      order.push(n);
    }
  }
  if (order.length !== 5) return rawCloze;
  const alreadySequential = order.every((n, i) => n === i + 1);
  if (alreadySequential) return rawCloze;

  const oldToNew = new Map<number, number>();
  order.forEach((oldIdx, i) => oldToNew.set(oldIdx, i + 1));

  cloze.passageWithMarkers = cloze.passageWithMarkers.replace(
    /\{\{(\d+)\}\}/g,
    (full, digits) => {
      const mapped = oldToNew.get(Number(digits));
      return mapped ? `{{${mapped}}}` : full;
    },
  );
  cloze.blanks = cloze.blanks
    .map((b) => {
      if (!b || typeof b !== 'object') return b;
      const rec = { ...(b as Record<string, unknown>) };
      const mapped = oldToNew.get(Number(rec.index));
      if (mapped) rec.index = mapped;
      return rec;
    })
    .sort((a, b) => {
      const ai = Number((a as Record<string, unknown>)?.index ?? 0);
      const bi = Number((b as Record<string, unknown>)?.index ?? 0);
      return ai - bi;
    });

  return cloze;
}

function normalizeRawContrastClusters(
  rawClusters: unknown,
  expectedKind: 'nuance' | 'collocation',
  expectedAnchors: string[],
  allTargetLemmas: Set<string>,
): unknown {
  if (!Array.isArray(rawClusters)) return rawClusters;
  return rawClusters.map((rawItem, idx) => {
    if (!rawItem || typeof rawItem !== 'object') return rawItem;
    const item = { ...(rawItem as Record<string, unknown>) };
    const rawAnchor = String(item.anchorWord ?? '').trim();
    const anchor =
      rawAnchor && allTargetLemmas.has(normalizeWordToken(rawAnchor))
        ? rawAnchor
        : (expectedAnchors[idx] ?? rawAnchor);
    item.kind = expectedKind;
    item.anchorWord = anchor;
    if (!item.id || typeof item.id !== 'string') {
      item.id = `${expectedKind === 'nuance' ? 'p2' : 'p3'}_${idx + 1}`;
    }

    const normAnchor = normalizeWordToken(anchor);
    if (Array.isArray(item.pool)) {
      item.pool = item.pool.map((rawW, wIdx) => {
        if (!rawW || typeof rawW !== 'object') return rawW;
        const w = { ...(rawW as Record<string, unknown>) };
        if (!w.id || typeof w.id !== 'string') {
          w.id = `${item.id}_w${wIdx + 1}`;
        }
        const normW = normalizeWordToken(String(w.word ?? ''));
        w.isTarget = normW === normAnchor;
        return w;
      });
    }

    if (Array.isArray(item.slots)) {
      item.slots = item.slots.map((rawS, sIdx) => {
        if (!rawS || typeof rawS !== 'object') return rawS;
        const s = { ...(rawS as Record<string, unknown>) };
        if (!s.id || typeof s.id !== 'string') {
          s.id = `${item.id}_s${sIdx + 1}`;
        }
        if (typeof s.sentenceWithBlank === 'string' && Array.isArray(s.cuePhrases)) {
          s.cuePhrases = ensureVerbatimCuePhrases(
            s.sentenceWithBlank,
            s.cuePhrases.map((c) => String(c ?? '')),
          );
        }
        return s;
      });
    }

    return item;
  });
}

async function runStageWithOneRepair<T>(params: {
  stageName: string;
  config: LlmConfigSnapshot;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  validate: (rawText: string) => { ok: true; data: T } | { ok: false; errors: string[] };
  onRepairing?: (errorCount: number) => void;
}): Promise<
  | { ok: true; data: T; repaired: boolean }
  | { ok: false; error: string; details: string[]; rawText?: string }
> {
  let firstRaw = '';
  try {
    firstRaw = await callLlmChat({
      config: params.config,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      expectJson: true,
      maxTokensOverride: params.maxTokens,
      signal: params.signal,
      fetchImpl: params.fetchImpl,
    });
  } catch (err) {
    return {
      ok: false,
      error: `${params.stageName} 请求失败：${err instanceof Error ? err.message : String(err)}`,
      details: [],
    };
  }

  const firstCheck = params.validate(firstRaw);
  if (firstCheck.ok) {
    return { ok: true, data: firstCheck.data, repaired: false };
  }

  params.onRepairing?.(firstCheck.errors.length);

  const repairPrompt = [
    `Your JSON for ${params.stageName} failed validation with these exact errors:`,
    ...firstCheck.errors.slice(0, 15).map((e, i) => `${i + 1}. ${e}`),
    '',
    'Fix ALL errors and return ONLY the complete, strictly valid JSON object for this stage (no markdown, no explanation).',
    '',
    'Previous output to fix:',
    firstRaw.slice(0, 12000),
  ].join('\n');

  let secondRaw = '';
  try {
    secondRaw = await callLlmChat({
      config: params.config,
      systemPrompt: params.systemPrompt,
      userPrompt: repairPrompt,
      expectJson: true,
      maxTokensOverride: params.maxTokens,
      signal: params.signal,
      fetchImpl: params.fetchImpl,
    });
  } catch (err) {
    return {
      ok: false,
      error: `${params.stageName} 自动修复请求失败：${err instanceof Error ? err.message : String(err)}`,
      details: firstCheck.errors,
    };
  }

  const secondCheck = params.validate(secondRaw);
  if (secondCheck.ok) {
    return { ok: true, data: secondCheck.data, repaired: true };
  }

  return {
    ok: false,
    error: `${params.stageName} 连续两次未通过校验`,
    details: secondCheck.errors,
    rawText: secondRaw || firstRaw,
  };
}

function buildStage1Prompts(opts: StandardPromptOptions): { system: string; user: string } {
  const bandMeta = BAND_DISPLAY_META[opts.band];
  const custom = (opts.customWords ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 5);
  const review = (opts.reviewWords ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 2);
  const exclude = (opts.excludeWords ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 150);

  const system = `You are an editorial English lexicographer (The Economist / NYT / GRE level).
Return PURE JSON only (no markdown fences) containing ONLY "meta", "targetWords" (5 semantically UNRELATED words), and "part1_synonym" (5 items covering all 5 targetWords).
Rules:
- All Chinese glosses and rationales must be crisp Simplified Chinese.
- Never pick near-synonyms as the 5 targetWords.
- Each part1_synonym item has 4 distinct English-gloss options (id, label, rationale) and valid correctOptionId.
- connotationLevel must be "-2" | "-1" | "0" | "1" | "2".`;

  const lines = [
    `Generate Stage 1 (meta + 5 targetWords + part1_synonym) for:`,
    `- Band: "${opts.band}" (${bandMeta.label}, anchors: ${bandMeta.anchors.join(', ')})`,
    `- Topic: ${opts.topic?.trim() || 'Engaging editorial topic (policy, economics, science, tech, or culture)'}`,
  ];
  if (custom.length > 0) {
    lines.push(
      custom.length === 5
        ? `- REQUIRED 5 targetWords: ${custom.join(', ')}`
        : `- REQUIRED targetWords (${custom.length}): ${custom.join(', ')}; fill remaining ${5 - custom.length} with unrelated ${opts.band} words.`,
    );
  } else if (review.length > 0) {
    lines.push(
      `- Include due review words (${review.join(', ')}) in targetWords and meta.reviewWordsIncluded; pick ${5 - review.length} fresh unrelated ${opts.band} words.`,
    );
  } else {
    lines.push(`- Pick 5 fresh, semantically UNRELATED ${opts.band} reading words.`);
  }
  if (exclude.length > 0) {
    lines.push(`- Exclude already-mastered words: ${exclude.join(', ')}`);
  }
  if (opts.extraInstructions?.trim()) {
    lines.push(`- Extra preferences: ${opts.extraInstructions.trim()}`);
  }
  lines.push(
    '',
    'Exact JSON shape:',
    `{
  "meta": { "band": "${opts.band}", "topic": "Topic", "title": "English Title", "subtitle": "中文副标题", "estimatedMinutes": 11, "reviewWordsIncluded": [] },
  "targetWords": [
    { "word": "cursory", "lemma": "cursory", "ipa": "/ˈkɜːrsəri/", "pos": "adj.", "zhGloss": "仓促粗略的", "enGloss": "hasty and not thorough", "connotationLevel": "-1", "register": "Formal", "collocations": ["cursory glance", "cursory review"], "example": "English sentence.", "exampleZh": "中文翻译。" }
  ],
  "part1_synonym": [
    { "id": "p1_1", "targetWord": "cursory", "pos": "adj.", "correctOptionId": "p1_1_b", "options": [
      { "id": "p1_1_a", "label": "distractor gloss", "rationale": "中文解析" },
      { "id": "p1_1_b", "label": "correct gloss", "rationale": "中文解析" },
      { "id": "p1_1_c", "label": "distractor gloss", "rationale": "中文解析" },
      { "id": "p1_1_d", "label": "distractor gloss", "rationale": "中文解析" }
    ] }
  ]
}`,
  );
  return { system, user: lines.join('\n') };
}

function buildContrastStagePrompts(params: {
  kind: 'nuance' | 'collocation';
  topic: string;
  title: string;
  band: DifficultyBand;
  anchors: { word: string; pos: string; zhGloss: string; enGloss: string }[];
  allFiveTargets: string[];
}): { system: string; user: string } {
  const isNuance = params.kind === 'nuance';
  const arrayKey = isNuance ? 'part2_nuance' : 'part3_collocation';
  const slotsPerCluster = isNuance ? 2 : 3;
  const clusterCount = params.anchors.length;

  const system = `You are an editorial English lexicographer designing ${
    isNuance ? 'Part 2 (Connotation & Nuance Contrast)' : 'Part 3 (Collocation Contrast)'
  } clusters.
Return PURE JSON only: { "${arrayKey}": [ ... ${clusterCount} clusters ... ] }.
STRICT RULES:
1. Each cluster has kind="${params.kind}", anchorWord matching the assigned target word, a 4-word "pool" (1 word with isTarget=true matching anchorWord, plus 3 distinct non-target peer words of the SAME part of speech), and EXACTLY ${slotsPerCluster} sentence "slots".
2. NO EASY ANTONYMS: All 4 pool words MUST be genuine near-synonyms or closely related shades of meaning (differing in connotation, intensity, register, scope, or typical collocation). NEVER pad the pool with obvious antonyms (e.g. do NOT pair "hobble" with "accelerate/liberate" or "parochial" with "cosmopolitan").
3. NEVER put ANY of the other 4 set target words (or their cognates) inside a cluster's pool!
4. GRAMMAR FIT WITH BASE FORM: Because users click base-lemma word cards, write every sentenceWithBlank so the base lemma fits grammatically verbatim (for verbs, frame blanks after "to ______", "can ______", "would ______", or a plural present subject—never require an unshown -ed/-s inflection).
5. Every slot has:
   - sentenceWithBlank containing EXACTLY ONE "______"
   - cuePhrases: array of 1-2 EXACT substrings copied verbatim from sentenceWithBlank
   - correctWordId: distinct across slots in the same cluster; the anchorWord MUST be correctWordId in EXACTLY 1 slot (and a non-target near-synonym answers the remaining slot(s)).
   - verdicts: EXACTLY 4 items covering all 4 pool wordIds, with EXACTLY ONE verdict="exact" (matching correctWordId) and 3 "awkward" or "contradicts" with crisp Simplified Chinese explanations.
6. connotationLevel is "-2"|"-1"|"0"|"1"|"2"; formalityLevel is "1"|"2"|"3"|"4"|"5".`;

  const anchorLines = params.anchors.map(
    (a, i) => `${i + 1}. anchorWord="${a.word}" (${a.pos}, ${a.zhGloss}; ${a.enGloss})`,
  );

  const user = [
    `Topic: ${params.topic} — "${params.title}" (Band: ${params.band})`,
    `All 5 target words in this set (DO NOT leak other targets into any pool): ${params.allFiveTargets.join(', ')}`,
    `Build EXACTLY ${clusterCount} clusters under "${arrayKey}" (${slotsPerCluster} slots per cluster):`,
    ...anchorLines,
    '',
    'Exact JSON shape:',
    `{
  "${arrayKey}": [
    {
      "id": "${isNuance ? 'p2_1' : 'p3_1'}",
      "kind": "${params.kind}",
      "anchorWord": "${params.anchors[0]?.word ?? 'word'}",
      "pool": [
        { "id": "w1", "word": "${params.anchors[0]?.word ?? 'word'}", "ipa": "/.../", "coreGloss": "short English gloss", "zhGloss": "简中释义", "connotationLevel": "0", "formalityLevel": "4", "register": "Formal", "goodCollocations": ["colloc 1", "colloc 2"], "avoidWith": "避坑说明", "isTarget": true },
        { "id": "w2", "word": "peer1", "ipa": "/.../", "coreGloss": "short English gloss", "zhGloss": "简中释义", "connotationLevel": "1", "formalityLevel": "4", "register": "Formal", "goodCollocations": ["colloc 1"], "avoidWith": "避坑说明", "isTarget": false },
        { "id": "w3", "word": "peer2", "ipa": "/.../", "coreGloss": "short English gloss", "zhGloss": "简中释义", "connotationLevel": "-1", "formalityLevel": "3", "register": "Neutral", "goodCollocations": ["colloc 1"], "avoidWith": "避坑说明", "isTarget": false },
        { "id": "w4", "word": "peer3", "ipa": "/.../", "coreGloss": "short English gloss", "zhGloss": "简中释义", "connotationLevel": "-2", "formalityLevel": "4", "register": "Formal", "goodCollocations": ["colloc 1"], "avoidWith": "避坑说明", "isTarget": false }
      ],
      "slots": [
        {
          "id": "s1",
          "sentenceWithBlank": "Editorial sentence with ______ and exact cue phrase.",
          "cuePhrases": ["exact cue phrase"],
          "correctWordId": "w1",
          "verdicts": [
            { "wordId": "w1", "verdict": "exact", "explanation": "中文解析" },
            { "wordId": "w2", "verdict": "awkward", "explanation": "中文解析" },
            { "wordId": "w3", "verdict": "contradicts", "explanation": "中文解析" },
            { "wordId": "w4", "verdict": "contradicts", "explanation": "中文解析" }
          ]
        }
      ]
    }
  ]
}`,
  ].join('\n');

  return { system, user };
}

function buildStage4ClozePrompts(params: {
  topic: string;
  title: string;
  band: DifficultyBand;
  activeFourTargets: string[];
  poolCarryoverWord: string;
  poolCarryoverAttributionTarget: string;
  rejectedTargetWord: string;
}): { system: string; user: string } {
  const system = `You are an editorial English writer designing Part 4 (4+1 Discourse Cloze).
Return PURE JSON only: { "part4_cloze": { "title", "passageWithMarkers", "wordBank", "blanks" } }.
STRICT 4+1 RULES:
1. Write ONE cohesive 110-140 word editorial paragraph containing markers {{1}}, {{2}}, {{3}}, {{4}}, {{5}} in strict left-to-right reading order (1 -> 2 -> 3 -> 4 -> 5, each EXACTLY once).
2. wordBank has EXACTLY 7 items:
   - 4 items with role="target_answer" (isDistractor=false, whyNotFit=""): the 4 assigned active target words
   - 1 item with role="pool_answer" (isDistractor=false, whyNotFit=""): the assigned carryover word from Part 2/3 (use it naturally in a collocation where it genuinely belongs)
   - 1 item with role="rejected_target" (isDistractor=true, non-empty Chinese whyNotFit): the assigned 5th target word that has NO valid slot in the passage
   - 1 item with role="distractor" (isDistractor=true, non-empty Chinese whyNotFit): 1 plausible non-cognate distractor sharing the SAME part of speech as at least one blank (so it cannot be eliminated by POS alone), yet failing by connotation/collocation
3. blanks has EXACTLY 5 items (index 1..5 in reading order), mapping 1-to-1 to the 5 non-distractor wordBank items.
4. Include at least 1 inflected blank (e.g. -ed / -ing / -s) where answer differs from baseLemma. List ONLY grammatically valid forms for that specific blank in acceptedForms (e.g. ["extols"] or ["galvanized", "galvanised"], NOT ungrammatical tenses).`;

  const user = [
    `Topic: ${params.topic} — "${params.title}" (Band: ${params.band})`,
    `EXACT Word Bank Assignment:`,
    `- 4 target_answer words: ${params.activeFourTargets.join(', ')}`,
    `- 1 pool_answer word (carryover from Part 2/3): "${params.poolCarryoverWord}" (set blank.targetWord="${params.poolCarryoverAttributionTarget}" and blank.answerLemma="${params.poolCarryoverWord}")`,
    `- 1 rejected_target word (MUST NOT fit any blank; explain why in Chinese whyNotFit): "${params.rejectedTargetWord}"`,
    `- 1 distractor word: pick 1 plausible non-cognate English word that does NOT fit any blank and explain why in Chinese whyNotFit.`,
    '',
    'Exact JSON shape:',
    `{
  "part4_cloze": {
    "title": "Short Passage Title",
    "passageWithMarkers": "Cohesive paragraph with {{1}}, {{2}}, {{3}}, {{4}}, and {{5}}.",
    "wordBank": [
      { "id": "wb_1", "word": "${params.activeFourTargets[0]}", "baseLemma": "${params.activeFourTargets[0]}", "role": "target_answer", "isDistractor": false, "whyNotFit": "" },
      { "id": "wb_2", "word": "${params.activeFourTargets[1]}", "baseLemma": "${params.activeFourTargets[1]}", "role": "target_answer", "isDistractor": false, "whyNotFit": "" },
      { "id": "wb_3", "word": "${params.activeFourTargets[2]}", "baseLemma": "${params.activeFourTargets[2]}", "role": "target_answer", "isDistractor": false, "whyNotFit": "" },
      { "id": "wb_4", "word": "${params.activeFourTargets[3]}", "baseLemma": "${params.activeFourTargets[3]}", "role": "target_answer", "isDistractor": false, "whyNotFit": "" },
      { "id": "wb_5", "word": "${params.poolCarryoverWord}", "baseLemma": "${params.poolCarryoverWord}", "role": "pool_answer", "isDistractor": false, "whyNotFit": "" },
      { "id": "wb_6", "word": "${params.rejectedTargetWord}", "baseLemma": "${params.rejectedTargetWord}", "role": "rejected_target", "isDistractor": true, "whyNotFit": "中文说明为何该目标词在全文无处可填" },
      { "id": "wb_7", "word": "freshDistractor", "baseLemma": "freshDistractor", "role": "distractor", "isDistractor": true, "whyNotFit": "中文说明为何该干扰词不贴合任一空" }
    ],
    "blanks": [
      { "index": 1, "answerLemma": "${params.activeFourTargets[0]}", "targetWord": "${params.activeFourTargets[0]}", "wordBankId": "wb_1", "answer": "${params.activeFourTargets[0]}", "acceptedForms": ["${params.activeFourTargets[0]}"], "grammarHint": "adj.", "rationale": "中文语篇解析" }
    ]
  }
}`,
  ].join('\n');

  return { system, user };
}

/**
 * Multi-request Stitched Pipeline for Standard 4-Part sets:
 * Stage 1 (meta + 5 targets + Part 1) -> Stage 2 & Stage 3 IN PARALLEL (Part 2 + Part 3)
 * -> Stage 4 (Part 4 4+1 Cloze seeded with verified Stage 2/3 carryover) -> Final v2 validation.
 * Dramatically raises first-try pass rate on fast/non-thinking models (e.g. DeepSeek Flash, GPT-4.1-mini).
 */
export async function generateStandardSetStitched(params: {
  config: LlmConfigSnapshot;
  promptOptions: StandardPromptOptions;
  signal?: AbortSignal;
  onProgress?: (p: GenerateSetProgress) => void;
  fetchImpl?: typeof fetch;
}): Promise<GenerateSetResult> {
  const { config, promptOptions, signal, onProgress, fetchImpl } = params;
  let anyRepaired = false;
  // Never choke max_tokens below 8192 (or 16384 for reasoning/hybrid-thinking models):
  // non-thinking models stop at EOS immediately, while models with hidden/inline reasoning need headroom.
  const stageMaxTokens = Math.max(
    config.maxOutputTokens || 8192,
    config.isReasoningModel ? 16384 : 8192,
  );

  // --- STAGE 1: Blueprint + 5 Targets + Part 1 ---
  onProgress?.({
    stage: 'requesting',
    message: `1/4 正在选词并生成 Part 1（${config.model}）…`,
  });
  const s1Prompts = buildStage1Prompts(promptOptions);
  const s1Res = await runStageWithOneRepair<Stage1Data>({
    stageName: '阶段 1（目标词与 Part 1）',
    config,
    systemPrompt: s1Prompts.system,
    userPrompt: s1Prompts.user,
    maxTokens: stageMaxTokens,
    signal,
    fetchImpl,
    onRepairing: (cnt) =>
      onProgress?.({
        stage: 'repairing',
        message: `阶段 1 发现 ${cnt} 处问题，正在自动微调…`,
      }),
    validate: (rawText) => {
      try {
        const parsed = extractAndRepairJson(rawText);
        const zRes = Stage1Schema.safeParse(parsed);
        if (!zRes.success) {
          return { ok: false, errors: formatZodIssues(zRes.error.issues) };
        }
        const data = zRes.data;
        const errors: string[] = [];
        const targetSet = new Set<string>();
        for (const t of data.targetWords) {
          const norm = normalizeWordToken(t.lemma || t.word);
          if (targetSet.has(norm)) errors.push(`重复目标词 "${t.word}"`);
          targetSet.add(norm);
        }
        const covered = new Set<string>();
        data.part1_synonym.forEach((q, idx) => {
          const norm = normalizeWordToken(q.targetWord);
          if (!targetSet.has(norm)) errors.push(`Part 1 第 ${idx + 1} 题 targetWord "${q.targetWord}" 不在目标词中`);
          if (covered.has(norm)) errors.push(`Part 1 重复考察 "${q.targetWord}"`);
          covered.add(norm);
          const optIds = new Set(q.options.map((o) => o.id));
          if (!optIds.has(q.correctOptionId)) {
            errors.push(`Part 1 第 ${idx + 1} 题 correctOptionId 不在 options 中`);
          }
        });
        return errors.length === 0 ? { ok: true, data } : { ok: false, errors };
      } catch (err) {
        return { ok: false, errors: [`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`] };
      }
    },
  });

  if (!s1Res.ok) {
    return { ok: false, error: s1Res.error, details: s1Res.details, rawText: s1Res.rawText };
  }
  if (s1Res.repaired) anyRepaired = true;

  const s1 = s1Res.data;
  const allTargets = s1.targetWords.map((w) => w.word.trim());
  const allTargetLemmas = new Set(s1.targetWords.map((w) => normalizeWordToken(w.lemma || w.word)));

  const p2Anchors = s1.targetWords.slice(0, 3).map((w) => ({
    word: w.word.trim(),
    pos: w.pos || 'word',
    zhGloss: w.zhGloss,
    enGloss: w.enGloss,
  }));
  const p3Anchors = s1.targetWords.slice(3, 5).map((w) => ({
    word: w.word.trim(),
    pos: w.pos || 'word',
    zhGloss: w.zhGloss,
    enGloss: w.enGloss,
  }));

  // --- STAGE 2 & STAGE 3 IN PARALLEL ---
  onProgress?.({
    stage: 'requesting',
    message: '2/4 正在并发生成 Part 2（多空辨析）与 Part 3（搭配对照）…',
  });

  const s2Prompts = buildContrastStagePrompts({
    kind: 'nuance',
    topic: s1.meta.topic,
    title: s1.meta.title,
    band: s1.meta.band,
    anchors: p2Anchors,
    allFiveTargets: allTargets,
  });

  const s3Prompts = buildContrastStagePrompts({
    kind: 'collocation',
    topic: s1.meta.topic,
    title: s1.meta.title,
    band: s1.meta.band,
    anchors: p3Anchors,
    allFiveTargets: allTargets,
  });

  const [s2Res, s3Res] = await Promise.all([
    runStageWithOneRepair<Stage2Data>({
      stageName: '阶段 2（Part 2 多空辨析）',
      config,
      systemPrompt: s2Prompts.system,
      userPrompt: s2Prompts.user,
      maxTokens: stageMaxTokens,
      signal,
      fetchImpl,
      onRepairing: (cnt) =>
        onProgress?.({
          stage: 'repairing',
          message: `Part 2 发现 ${cnt} 处问题，正在自动微调…`,
        }),
      validate: (rawText) => {
        try {
          const parsed = extractAndRepairJson(rawText) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object' && 'part2_nuance' in parsed) {
            parsed.part2_nuance = normalizeRawContrastClusters(
              parsed.part2_nuance,
              'nuance',
              p2Anchors.map((a) => a.word),
              allTargetLemmas,
            );
          }
          const zRes = Stage2Schema.safeParse(parsed);
          if (!zRes.success) {
            return { ok: false, errors: formatZodIssues(zRes.error.issues) };
          }
          const errors: string[] = [];
          zRes.data.part2_nuance.forEach((grp, idx) => {
            validateContrastItem(
              `Part 2 第 ${idx + 1} 组`,
              grp as unknown as ClusterContrastItem,
              { expectedKind: 'nuance', mode: 'standard', allTargetLemmas },
              errors,
            );
          });
          return errors.length === 0 ? { ok: true, data: zRes.data } : { ok: false, errors };
        } catch (err) {
          return { ok: false, errors: [`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`] };
        }
      },
    }),
    runStageWithOneRepair<Stage3Data>({
      stageName: '阶段 3（Part 3 搭配对照）',
      config,
      systemPrompt: s3Prompts.system,
      userPrompt: s3Prompts.user,
      maxTokens: stageMaxTokens,
      signal,
      fetchImpl,
      onRepairing: (cnt) =>
        onProgress?.({
          stage: 'repairing',
          message: `Part 3 发现 ${cnt} 处问题，正在自动微调…`,
        }),
      validate: (rawText) => {
        try {
          const parsed = extractAndRepairJson(rawText) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object' && 'part3_collocation' in parsed) {
            parsed.part3_collocation = normalizeRawContrastClusters(
              parsed.part3_collocation,
              'collocation',
              p3Anchors.map((a) => a.word),
              allTargetLemmas,
            );
          }
          const zRes = Stage3Schema.safeParse(parsed);
          if (!zRes.success) {
            return { ok: false, errors: formatZodIssues(zRes.error.issues) };
          }
          const errors: string[] = [];
          zRes.data.part3_collocation.forEach((grp, idx) => {
            validateContrastItem(
              `Part 3 第 ${idx + 1} 组`,
              grp as unknown as ClusterContrastItem,
              { expectedKind: 'collocation', mode: 'standard', allTargetLemmas },
              errors,
            );
          });
          return errors.length === 0 ? { ok: true, data: zRes.data } : { ok: false, errors };
        } catch (err) {
          return { ok: false, errors: [`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`] };
        }
      },
    }),
  ]);

  if (!s2Res.ok) {
    return { ok: false, error: s2Res.error, details: s2Res.details, rawText: s2Res.rawText };
  }
  if (!s3Res.ok) {
    return { ok: false, error: s3Res.error, details: s3Res.details, rawText: s3Res.rawText };
  }
  if (s2Res.repaired || s3Res.repaired) anyRepaired = true;

  // Deterministically pick 1 verified non-target correct answer from Stage 2 / Stage 3 for Part 4 carryover
  let poolCarryoverWord = '';
  let poolCarryoverAnchor = allTargets[0];
  for (const grp of [...s2Res.data.part2_nuance, ...s3Res.data.part3_collocation]) {
    const poolById = new Map(grp.pool.map((w) => [w.id, w]));
    for (const slot of grp.slots) {
      const cw = poolById.get(slot.correctWordId);
      if (cw && !cw.isTarget) {
        poolCarryoverWord = cw.word.trim();
        poolCarryoverAnchor = grp.anchorWord.trim();
        break;
      }
    }
    if (poolCarryoverWord) break;
  }

  const activeFourTargets = allTargets.slice(0, 4);
  const rejectedTargetWord = allTargets[4];

  // --- STAGE 4: Part 4 Cloze (4+1 Structure) + Final Stitch ---
  onProgress?.({
    stage: 'requesting',
    message: `3/4 正在捏合回流词「${poolCarryoverWord}」并生成 Part 4 完形…`,
  });

  const s4Prompts = buildStage4ClozePrompts({
    topic: s1.meta.topic,
    title: s1.meta.title,
    band: s1.meta.band,
    activeFourTargets,
    poolCarryoverWord,
    poolCarryoverAttributionTarget: poolCarryoverAnchor,
    rejectedTargetWord,
  });

  let lastStitchedJson = '';
  const s4Res = await runStageWithOneRepair<LlmStandardSetPayload>({
    stageName: '阶段 4（Part 4 短文完形）',
    config,
    systemPrompt: s4Prompts.system,
    userPrompt: s4Prompts.user,
    maxTokens: stageMaxTokens,
    signal,
    fetchImpl,
    onRepairing: (cnt) =>
      onProgress?.({
        stage: 'repairing',
        message: `Part 4 发现 ${cnt} 处问题，正在自动微调…`,
      }),
    validate: (rawText) => {
      try {
        const parsed = extractAndRepairJson(rawText) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && 'part4_cloze' in parsed) {
          parsed.part4_cloze = normalizeClozeReadingOrder(parsed.part4_cloze);
        }
        const zRes = Stage4Schema.safeParse(parsed);
        if (!zRes.success) {
          return { ok: false, errors: formatZodIssues(zRes.error.issues) };
        }
        const stitched: LlmStandardSetPayload = {
          kind: 'standard',
          meta: s1.meta,
          targetWords: s1.targetWords,
          part1_synonym: s1.part1_synonym,
          part2_nuance: s2Res.data.part2_nuance,
          part3_collocation: s3Res.data.part3_collocation,
          part4_cloze: zRes.data.part4_cloze,
        };
        lastStitchedJson = JSON.stringify(stitched, null, 2);
        const fullCheck = parseAndValidateAnyVocabSet(stitched, { source: 'byok' });
        if (!fullCheck.ok) {
          return { ok: false, errors: fullCheck.errors };
        }
        return { ok: true, data: stitched };
      } catch (err) {
        return { ok: false, errors: [`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`] };
      }
    },
  });

  if (!s4Res.ok) {
    return {
      ok: false,
      error: `${s4Res.error}（可将已捏合的 JSON 粘入“导入 JSON”微调）`,
      details: s4Res.details,
      rawText: lastStitchedJson || undefined,
    };
  }
  if (s4Res.repaired) anyRepaired = true;

  onProgress?.({ stage: 'validating', message: '4/4 正在执行全套双层终审…' });
  const finalCheck = parseAndValidateAnyVocabSet(s4Res.data, { source: 'byok' });
  if (!finalCheck.ok) {
    return {
      ok: false,
      error: '合拢终审未通过',
      details: finalCheck.errors,
      rawText: lastStitchedJson || undefined,
    };
  }

  onProgress?.({ stage: 'done', message: '分步捏合生成完成，双层校验全通过！' });
  return {
    ok: true,
    data: finalCheck.data,
    warnings: finalCheck.warnings,
    repaired: anyRepaired,
    rawText: lastStitchedJson,
  };
}
