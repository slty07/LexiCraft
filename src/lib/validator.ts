import { jsonrepair } from 'jsonrepair';
import {
  LlmNuanceFocusSetPayloadSchema,
  LlmStandardSetPayloadSchema,
  NuanceFocusSetV2Schema,
  VocabSetV2Schema,
  hydrateNuancePayloadToV2,
  hydrateStandardPayloadToV2,
  type AnyVocabSetV2,
  type ClusterContrastItem,
  type NuanceFocusSetV2,
  type VocabSetV2,
} from '@/schemas/vocabSet';
import { areCognatesOrSameWord, normalizeWordToken } from '@/lib/lemmatizer';

export type ValidationResult<T = VocabSetV2> =
  | {
      ok: true;
      data: T;
      warnings: string[];
    }
  | {
      ok: false;
      stage: 'json' | 'schema' | 'semantic';
      errors: string[];
    };

function stripCodeFences(raw: string): string {
  const trimmed = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function validateQuestionOptions(
  prefix: string,
  options: { id: string; label: string }[],
  correctOptionId: string,
  errors: string[],
): void {
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const opt of options) {
    if (ids.has(opt.id)) {
      errors.push(`${prefix}: 选项 ID "${opt.id}" 重复`);
    }
    ids.add(opt.id);

    const normLabel = opt.label.trim().toLowerCase();
    if (labels.has(normLabel)) {
      errors.push(`${prefix}: 选项文本 "${opt.label}" 重复`);
    }
    labels.add(normLabel);
  }
  if (!ids.has(correctOptionId)) {
    errors.push(`${prefix}: correctOptionId "${correctOptionId}" 不在 options 列表中`);
  }
}

/**
 * Shared validator for ClusterContrastItem used by BOTH standard sets (Part 2 / Part 3)
 * and nuance-focused drill sets.
 */
export function validateContrastItem(
  prefix: string,
  item: ClusterContrastItem,
  options: {
    expectedKind: 'nuance' | 'collocation';
    mode: 'standard' | 'nuance_focus';
    allTargetLemmas: Set<string>;
  },
  errors: string[],
): { nonTargetCorrectLemmas: string[]; poolCorrectLemmas: string[] } {
  const nonTargetCorrectLemmas: string[] = [];
  const poolCorrectLemmas: string[] = [];

  if (item.kind !== options.expectedKind) {
    errors.push(`${prefix}: kind 必须为 "${options.expectedKind}"，当前为 "${item.kind}"`);
  }

  // 1. Pool uniqueness (4 unique IDs and 4 unique words)
  const poolIds = new Set<string>();
  const poolWords = new Set<string>();
  const poolById = new Map(item.pool.map((w) => [w.id, w]));

  for (const w of item.pool) {
    if (poolIds.has(w.id)) {
      errors.push(`${prefix}: 选项池词 ID "${w.id}" 重复`);
    }
    poolIds.add(w.id);

    const normW = normalizeWordToken(w.word);
    if (poolWords.has(normW)) {
      errors.push(`${prefix}: 选项池单词 "${w.word}" 重复`);
    }
    poolWords.add(normW);
  }

  // 2. Slots count must be <= pool.length - 1 (leave at least 1 unused word to prevent elimination)
  if (item.slots.length > item.pool.length - 1) {
    errors.push(
      `${prefix}: 空位数 (${item.slots.length}) 必须严格小于选项池大小 (${item.pool.length})，防止最后一空靠排除法作答`,
    );
  }

  // 3. Standard-mode target isolation & cross-leakage guard
  let anchorPoolWordId: string | null = null;
  if (options.mode === 'standard') {
    const normAnchor = normalizeWordToken(item.anchorWord);
    const targetWordsInPool = item.pool.filter((w) => w.isTarget);
    if (targetWordsInPool.length !== 1) {
      errors.push(
        `${prefix}: 标准题组中每个对照池必须恰好包含 1 个 isTarget=true 的锚点词，当前为 ${targetWordsInPool.length} 个`,
      );
    } else {
      anchorPoolWordId = targetWordsInPool[0].id;
      if (normalizeWordToken(targetWordsInPool[0].word) !== normAnchor) {
        errors.push(
          `${prefix}: 池中 isTarget 词 "${targetWordsInPool[0].word}" 与 anchorWord "${item.anchorWord}" 不一致`,
        );
      }
    }

    // Ensure NO other target word (or cognate) leaks into this pool
    for (const w of item.pool) {
      if (w.isTarget) continue;
      for (const otherTarget of options.allTargetLemmas) {
        if (otherTarget === normAnchor) continue;
        if (areCognatesOrSameWord(w.word, otherTarget)) {
          errors.push(
            `${prefix}: 选项池非锚点词 "${w.word}" 与本组其他目标词 "${otherTarget}" 冲突或同源，会造成跨组泄露`,
          );
        }
      }
    }
  }

  // 4. Per-slot invariants: single blank, cuePhrase substring match, unique exact verdict, distinct slot answers
  const usedCorrectWordIds = new Set<string>();
  let anchorCorrectCount = 0;

  item.slots.forEach((slot, sIdx) => {
    const slotPrefix = `${prefix} 空位 ${sIdx + 1} (${slot.id})`;

    // Exactly one ______ inline blank
    const blankMatches = slot.sentenceWithBlank.match(/_{3,}/g) ?? [];
    if (blankMatches.length !== 1) {
      errors.push(
        `${slotPrefix}: 句干必须恰好包含 1 处下划线空位 (______ )，当前找到 ${blankMatches.length} 处`,
      );
    }

    // Cue phrases exact case-insensitive substring match
    const lowerSentence = slot.sentenceWithBlank.toLowerCase();
    for (const cue of slot.cuePhrases) {
      if (!lowerSentence.includes(cue.toLowerCase())) {
        errors.push(`${slotPrefix}: cuePhrase "${cue}" 未在句干中精确出现`);
      }
    }

    // Correct word must exist in pool and be distinct across slots
    if (!poolById.has(slot.correctWordId)) {
      errors.push(`${slotPrefix}: correctWordId "${slot.correctWordId}" 不在选项池中`);
    } else {
      if (usedCorrectWordIds.has(slot.correctWordId)) {
        errors.push(`${slotPrefix}: 多个空位复用了同一正确答案 "${slot.correctWordId}"`);
      }
      usedCorrectWordIds.add(slot.correctWordId);

      const correctWord = poolById.get(slot.correctWordId)!;
      const correctLemma = normalizeWordToken(correctWord.word);
      poolCorrectLemmas.push(correctLemma);
      if (slot.correctWordId === anchorPoolWordId) {
        anchorCorrectCount++;
      } else {
        nonTargetCorrectLemmas.push(correctLemma);
      }
    }

    // Verdicts must cover all 4 pool words 1-to-1 with EXACTLY ONE 'exact' === correctWordId
    const seenVerdictWordIds = new Set<string>();
    const exactVerdictWordIds: string[] = [];
    for (const v of slot.verdicts) {
      if (!poolById.has(v.wordId)) {
        errors.push(`${slotPrefix}: verdict.wordId "${v.wordId}" 不在选项池中`);
      }
      if (seenVerdictWordIds.has(v.wordId)) {
        errors.push(`${slotPrefix}: verdict.wordId "${v.wordId}" 重复`);
      }
      seenVerdictWordIds.add(v.wordId);
      if (v.verdict === 'exact') {
        exactVerdictWordIds.push(v.wordId);
      }
    }

    if (seenVerdictWordIds.size !== item.pool.length) {
      errors.push(`${slotPrefix}: verdicts 必须覆盖选项池全部 ${item.pool.length} 个词`);
    }
    if (exactVerdictWordIds.length !== 1) {
      errors.push(
        `${slotPrefix}: verdicts 必须有且仅有 1 个 "exact"（保证答案唯一），当前有 ${exactVerdictWordIds.length} 个`,
      );
    } else if (exactVerdictWordIds[0] !== slot.correctWordId) {
      errors.push(
        `${slotPrefix}: 唯一的 "exact" 词 (${exactVerdictWordIds[0]}) 必须等于 correctWordId (${slot.correctWordId})`,
      );
    }
  });

  if (options.mode === 'standard' && anchorPoolWordId !== null) {
    if (anchorCorrectCount !== 1) {
      errors.push(
        `${prefix}: 锚点目标词 "${item.anchorWord}" 在本组中必须恰好充当 1 个空的正确答案（其余空作为陷阱），当前为 ${anchorCorrectCount} 次`,
      );
    }
  }

  return { nonTargetCorrectLemmas, poolCorrectLemmas };
}

export function validateStandardSetSemantics(set: VocabSetV2): {
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. 5 unique target words
  const targetLemmas = new Set<string>();
  for (const entry of set.targetWords) {
    const norm = normalizeWordToken(entry.lemma || entry.word);
    if (targetLemmas.has(norm)) {
      errors.push(`targetWords 中存在重复目标词 "${entry.word}"`);
    }
    targetLemmas.add(norm);
  }
  if (targetLemmas.size !== 5) {
    errors.push(`targetWords 必须包含 5 个不重复目标词，当前为 ${targetLemmas.size} 个`);
  }

  // 2. Part 1 covers all 5 target words
  const p1Targets = new Set<string>();
  set.part1_synonym.forEach((item, idx) => {
    const prefix = `Part 1 第 ${idx + 1} 题 (${item.id})`;
    const normTarget = normalizeWordToken(item.targetWord);
    if (!targetLemmas.has(normTarget)) {
      errors.push(`${prefix}: targetWord "${item.targetWord}" 不在 5 个目标词中`);
    }
    if (p1Targets.has(normTarget)) {
      errors.push(`${prefix}: targetWord "${item.targetWord}" 在 Part 1 中重复考察`);
    }
    p1Targets.add(normTarget);
    validateQuestionOptions(prefix, item.options, item.correctOptionId, errors);
  });

  // 3. Part 2 (3 clusters) + Part 3 (2 clusters) collectively anchor all 5 target words
  const p23Anchors = new Set<string>();
  const nonTargetContrastAnswers = new Set<string>();

  set.part2_nuance.forEach((item, idx) => {
    const prefix = `Part 2 第 ${idx + 1} 组 (${item.id})`;
    const normAnchor = normalizeWordToken(item.anchorWord);
    if (!targetLemmas.has(normAnchor)) {
      errors.push(`${prefix}: anchorWord "${item.anchorWord}" 不在 5 个目标词中`);
    }
    if (p23Anchors.has(normAnchor)) {
      errors.push(`${prefix}: anchorWord "${item.anchorWord}" 在 Part 2/3 中重复`);
    }
    p23Anchors.add(normAnchor);

    const res = validateContrastItem(
      prefix,
      item,
      { expectedKind: 'nuance', mode: 'standard', allTargetLemmas: targetLemmas },
      errors,
    );
    res.nonTargetCorrectLemmas.forEach((w) => nonTargetContrastAnswers.add(w));
  });

  set.part3_collocation.forEach((item, idx) => {
    const prefix = `Part 3 第 ${idx + 1} 组 (${item.id})`;
    const normAnchor = normalizeWordToken(item.anchorWord);
    if (!targetLemmas.has(normAnchor)) {
      errors.push(`${prefix}: anchorWord "${item.anchorWord}" 不在 5 个目标词中`);
    }
    if (p23Anchors.has(normAnchor)) {
      errors.push(`${prefix}: anchorWord "${item.anchorWord}" 在 Part 2/3 中重复`);
    }
    p23Anchors.add(normAnchor);

    const res = validateContrastItem(
      prefix,
      item,
      { expectedKind: 'collocation', mode: 'standard', allTargetLemmas: targetLemmas },
      errors,
    );
    res.nonTargetCorrectLemmas.forEach((w) => nonTargetContrastAnswers.add(w));
  });

  if (p23Anchors.size !== 5) {
    errors.push(`Part 2 与 Part 3 合计必须锚定全部 5 个目标词，当前锚定 ${p23Anchors.size} 个`);
  }

  // 4. Part 4 Cloze (4+1 structure):
  //    wordBank(7) = 4 target_answer + 1 pool_answer + 1 rejected_target + 1 distractor
  const { passageWithMarkers, wordBank, blanks } = set.part4_cloze;
  const bankById = new Map(wordBank.map((b) => [b.id, b]));
  if (bankById.size !== wordBank.length) {
    errors.push('Part 4 wordBank 中存在重复的芯片 ID');
  }

  const targetAnswerChips = wordBank.filter((b) => b.role === 'target_answer');
  const poolAnswerChips = wordBank.filter((b) => b.role === 'pool_answer');
  const rejectedTargetChips = wordBank.filter((b) => b.role === 'rejected_target');
  const distractorChips = wordBank.filter((b) => b.role === 'distractor');

  if (
    targetAnswerChips.length !== 4 ||
    poolAnswerChips.length !== 1 ||
    rejectedTargetChips.length !== 1 ||
    distractorChips.length !== 1
  ) {
    errors.push(
      `Part 4 4+1 结构要求词库为 4 个目标词答案 + 1 个辨析池回流词 + 1 个留空目标词 + 1 个干扰词，当前为 ${targetAnswerChips.length}/${poolAnswerChips.length}/${rejectedTargetChips.length}/${distractorChips.length}`,
    );
  }

  // Ensure role and isDistractor flag stay consistent
  for (const chip of wordBank) {
    const expectedDistractor = chip.role === 'rejected_target' || chip.role === 'distractor';
    if (chip.isDistractor !== expectedDistractor) {
      errors.push(`Part 4 词库 "${chip.word}" 的 isDistractor 与 role "${chip.role}" 不一致`);
    }
  }

  // All 5 targetWords must appear across 4 target_answer + 1 rejected_target
  const bankTargetCoverage = new Set<string>();
  for (const chip of [...targetAnswerChips, ...rejectedTargetChips]) {
    const norm = normalizeWordToken(chip.baseLemma || chip.word);
    if (!targetLemmas.has(norm)) {
      errors.push(`Part 4 词库 "${chip.word}" 声明为目标词角色，但不在 5 个目标词中`);
    }
    bankTargetCoverage.add(norm);
  }
  if (bankTargetCoverage.size !== 5) {
    errors.push(
      `Part 4 的 4 个目标答案与 1 个留空目标词必须覆盖全部 5 个目标词，当前覆盖 ${bankTargetCoverage.size} 个`,
    );
  }

  // The 1 pool_answer must come from a non-target slot's correct answer in Part 2 or Part 3
  for (const pChip of poolAnswerChips) {
    const norm = normalizeWordToken(pChip.baseLemma || pChip.word);
    if (!nonTargetContrastAnswers.has(norm)) {
      errors.push(
        `Part 4 辨析池回流词 "${pChip.word}" 必须源自 Part 2/3 某个对照非锚点空的正确答案`,
      );
    }
  }

  // Validate blanks 1..5
  const seenBlankIndices = new Set<number>();
  const usedBankIds = new Set<string>();
  for (const blank of blanks) {
    if (seenBlankIndices.has(blank.index)) {
      errors.push(`Part 4 存在重复空位编号 ${blank.index}`);
    }
    seenBlankIndices.add(blank.index);

    const marker = `{{${blank.index}}}`;
    const markerCount = passageWithMarkers.split(marker).length - 1;
    if (markerCount !== 1) {
      errors.push(`Part 4 短文中占位符 ${marker} 必须恰好出现 1 次，当前出现 ${markerCount} 次`);
    }

    const chip = bankById.get(blank.wordBankId);
    if (!chip) {
      errors.push(`Part 4 空位 ${blank.index}: wordBankId "${blank.wordBankId}" 不存在`);
    } else {
      if (chip.isDistractor) {
        errors.push(`Part 4 空位 ${blank.index}: wordBankId "${blank.wordBankId}" 指向了干扰/留空芯片`);
      }
      if (usedBankIds.has(chip.id)) {
        errors.push(`Part 4 芯片 "${chip.word}" 被多个空位复用`);
      }
      usedBankIds.add(chip.id);

      const chipLemma = normalizeWordToken(chip.baseLemma || chip.word);
      const blankLemma = normalizeWordToken(blank.answerLemma);
      if (chipLemma !== blankLemma) {
        errors.push(
          `Part 4 空位 ${blank.index}: 芯片 "${chip.word}" 与 answerLemma "${blank.answerLemma}" 不一致`,
        );
      }
    }

    const normTarget = normalizeWordToken(blank.targetWord);
    if (!targetLemmas.has(normTarget)) {
      errors.push(`Part 4 空位 ${blank.index}: targetWord "${blank.targetWord}" 不在 5 个目标词中`);
    }

    const acceptedLower = blank.acceptedForms.map((f) => f.trim().toLowerCase());
    if (!acceptedLower.includes(blank.answer.trim().toLowerCase())) {
      errors.push(`Part 4 空位 ${blank.index}: acceptedForms 必须包含 answer "${blank.answer}"`);
    }
  }

  for (let i = 1; i <= 5; i++) {
    if (!seenBlankIndices.has(i)) {
      errors.push(`Part 4 缺少空位编号 ${i}`);
    }
  }

  // Both rejected_target and distractor MUST have non-empty whyNotFit & pass cognate guard
  const answerSurfaceForms = blanks.flatMap((b) => [b.answerLemma, b.answer, ...b.acceptedForms]);
  for (const unused of [...rejectedTargetChips, ...distractorChips]) {
    if (!unused.whyNotFit.trim()) {
      errors.push(`Part 4 未填入词 "${unused.word}" (${unused.role}) 必须提供非空的 whyNotFit`);
    }
    for (const ans of answerSurfaceForms) {
      if (areCognatesOrSameWord(unused.word, ans) || areCognatesOrSameWord(unused.baseLemma, ans)) {
        errors.push(
          `Part 4 未填入词 "${unused.word}" 与答案 "${ans}" 同词形或为派生同源词，可能破坏答案唯一性`,
        );
        break;
      }
    }
  }

  return { errors, warnings };
}

export function validateNuanceFocusSetSemantics(set: NuanceFocusSetV2): {
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  const targetLemmas = new Set<string>();
  for (const entry of set.targetWords) {
    const norm = normalizeWordToken(entry.lemma || entry.word);
    if (targetLemmas.has(norm)) {
      errors.push(`近义专练 targetWords 中存在重复词 "${entry.word}"`);
    }
    targetLemmas.add(norm);
  }

  const nuanceCorrectCoverage = new Set<string>();
  const collocCorrectCoverage = new Set<string>();

  set.part2_nuance.forEach((item, idx) => {
    const res = validateContrastItem(
      `近义专练 Part 2 第 ${idx + 1} 组 (${item.id})`,
      item,
      { expectedKind: 'nuance', mode: 'nuance_focus', allTargetLemmas: targetLemmas },
      errors,
    );
    res.poolCorrectLemmas.forEach((w) => nuanceCorrectCoverage.add(w));
  });

  set.part3_collocation.forEach((item, idx) => {
    const res = validateContrastItem(
      `近义专练 Part 3 第 ${idx + 1} 组 (${item.id})`,
      item,
      { expectedKind: 'collocation', mode: 'nuance_focus', allTargetLemmas: targetLemmas },
      errors,
    );
    res.poolCorrectLemmas.forEach((w) => collocCorrectCoverage.add(w));
  });

  // Every target word in the nuance cluster must appear as a correct slot answer at least once in nuance & collocation
  for (const target of targetLemmas) {
    if (!nuanceCorrectCoverage.has(target)) {
      errors.push(`近义专练目标词 "${target}" 未在 Part 2 语境辨析中作为正确答案考察`);
    }
    if (!collocCorrectCoverage.has(target)) {
      errors.push(`近义专练目标词 "${target}" 未在 Part 3 搭配题中作为正确答案考察`);
    }
  }

  return { errors, warnings };
}

export function parseAndValidateVocabSet(
  rawInput: string | unknown,
  options?: {
    id?: string;
    createdAt?: string;
    source?: 'builtin' | 'byok' | 'imported';
  },
): ValidationResult<VocabSetV2> {
  const anyRes = parseAndValidateAnyVocabSet(rawInput, options);
  if (!anyRes.ok) return anyRes;
  if (anyRes.data.kind !== 'standard') {
    return {
      ok: false,
      stage: 'schema',
      errors: ['期望标准 4 阶题组 (kind="standard")，但收到近义专练模板 (kind="nuance")'],
    };
  }
  return { ok: true, data: anyRes.data, warnings: anyRes.warnings };
}

export function parseAndValidateAnyVocabSet(
  rawInput: string | unknown,
  options?: {
    id?: string;
    createdAt?: string;
    source?: 'builtin' | 'byok' | 'imported';
  },
): ValidationResult<AnyVocabSetV2> {
  let parsed: unknown = rawInput;

  if (typeof rawInput === 'string') {
    const cleaned = stripCodeFences(rawInput);
    try {
      const repaired = jsonrepair(cleaned);
      parsed = JSON.parse(repaired);
    } catch (err) {
      return {
        ok: false,
        stage: 'json',
        errors: [`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`],
      };
    }
  }

  const metaOpts = {
    id: options?.id ?? `set_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: options?.createdAt ?? new Date().toISOString(),
    source: options?.source ?? 'imported',
  };

  // Detect nuance vs standard template
  const isNuance =
    typeof parsed === 'object' &&
    parsed !== null &&
    (parsed as { kind?: unknown }).kind === 'nuance';

  if (isNuance) {
    let hydrated: NuanceFocusSetV2;
    const full = NuanceFocusSetV2Schema.safeParse(parsed);
    if (full.success) {
      hydrated = full.data;
    } else {
      const payload = LlmNuanceFocusSetPayloadSchema.safeParse(parsed);
      if (!payload.success) {
        return {
          ok: false,
          stage: 'schema',
          errors: payload.error.issues.map(
            (i) => `${i.path.join('.') || '<root>'}: ${i.message}`,
          ),
        };
      }
      hydrated = hydrateNuancePayloadToV2(payload.data, metaOpts);
    }
    const sem = validateNuanceFocusSetSemantics(hydrated);
    if (sem.errors.length > 0) {
      return { ok: false, stage: 'semantic', errors: sem.errors };
    }
    return { ok: true, data: hydrated, warnings: sem.warnings };
  }

  // Standard 4-part set
  let hydrated: VocabSetV2;
  const full = VocabSetV2Schema.safeParse(parsed);
  if (full.success) {
    hydrated = full.data;
  } else {
    const payload = LlmStandardSetPayloadSchema.safeParse(parsed);
    if (!payload.success) {
      return {
        ok: false,
        stage: 'schema',
        errors: payload.error.issues.map(
          (i) => `${i.path.join('.') || '<root>'}: ${i.message}`,
        ),
      };
    }
    hydrated = hydrateStandardPayloadToV2(payload.data, metaOpts);
  }

  const sem = validateStandardSetSemantics(hydrated);
  if (sem.errors.length > 0) {
    return { ok: false, stage: 'semantic', errors: sem.errors };
  }
  return { ok: true, data: hydrated, warnings: sem.warnings };
}
