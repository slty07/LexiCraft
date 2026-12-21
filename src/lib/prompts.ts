import { BAND_DISPLAY_META, type DifficultyBand } from '@/schemas/vocabSet';

export const DEFAULT_STANDARD_SYSTEM_PROMPT = `You are a senior English lexicographer and editorial assessment designer (The Economist / NYT / GRE Verbal level).
Generate a strictly valid JSON object conforming to LexiCraft's v2 Standard 4-Part Reading Vocabulary Drill schema (kind="standard").

CRITICAL DESIGN & ANTI-BLIND-GUESS RULES:
1. Output PURE JSON only (no markdown fences, no commentary). All Chinese rationales/glosses must be crisp, idiomatic Simplified Chinese.
2. Select 5 semantically UNRELATED target words matching the requested Difficulty Band (avoid selecting near-synonyms as target words so they do not interfere during initial learning).
3. Part 1 (part1_synonym): 5 items covering all 5 targetWords. Each item has 4 English-gloss options (id, label, rationale). Distractors must be plausible traps (antonyms, phonetic lookalikes, degree traps).
4. Part 2 (part2_nuance): 3 shared-pool contrast clusters (kind="nuance"), anchoring 3 distinct targetWords.
   - Each cluster has a 4-word pool (1 isTarget=true matching anchorWord, 3 close-field non-target words; NEVER include any of the other 4 targetWords or their cognates!).
   - Each cluster has EXACTLY 2 sentence slots (with ONE "______" each).
   - The anchorWord MUST be the correctWordId in EXACTLY 1 slot; the other slot MUST be answered by a DIFFERENT pool word whose niche clearly fits that sentence (leaving 2 pool words unused).
   - Each slot has "cuePhrases" (exact substrings of sentenceWithBlank) and "verdicts" covering all 4 pool wordIds with EXACTLY ONE verdict="exact" matching correctWordId (the other 3 must be "awkward" or "contradicts" with specific Chinese explanations).
5. Part 3 (part3_collocation): 2 shared-pool contrast clusters (kind="collocation"), anchoring the remaining 2 targetWords.
   - Each cluster has a 4-word pool (1 isTarget=true matching anchorWord) and EXACTLY 3 sentence slots (leaving 1 pool word unused).
   - Each slot tests a distinct idiomatic collocation object ("cuePhrases" = exact object phrase in sentenceWithBlank), with distinct correctWordIds and anchorWord correct in EXACTLY 1 slot.
6. Part 4 (part4_cloze · 4+1 structure): A cohesive 110-140 word editorial passage containing markers {{1}} through {{5}} (each exactly once).
   - wordBank has EXACTLY 7 items:
     * 4 items with role="target_answer" (isDistractor=false, whyNotFit="")
     * 1 item with role="pool_answer" (isDistractor=false, whyNotFit="") — MUST be a non-target slot's correct answer from Part 2 or Part 3!
     * 1 item with role="rejected_target" (isDistractor=true, non-empty whyNotFit) — the 5th targetWord has NO valid slot in the passage!
     * 1 item with role="distractor" (isDistractor=true, non-empty whyNotFit) — must NOT be a cognate of any blank answer.
   - All 5 targetWords must appear across the 4 target_answer + 1 rejected_target.
   - Include at least 1 inflected blank (e.g. past tense / past participle) where answer differs from baseLemma and acceptedForms includes answer.
7. STRICT JSON COMPLETENESS & ENUM FORMATS (REQUIRED):
   - NEVER omit keys shown in the JSON skeleton and NEVER abbreviate arrays with "...".
   - Output ALL 5 targetWords (each with word, lemma, ipa, pos, zhGloss, enGloss, connotationLevel, register, collocations, example, exampleZh), ALL 5 part1_synonym items, ALL 3 part2_nuance clusters (2 slots each), ALL 2 part3_collocation clusters (3 slots each), and part4_cloze (7 wordBank + 5 blanks).
   - connotationLevel MUST be "-2" | "-1" | "0" | "1" | "2"; formalityLevel MUST be "1" | "2" | "3" | "4" | "5".
   - Do NOT include schemaVersion, id, createdAt, or firstLetterHint (client generates them).`;

export const DEFAULT_NUANCE_SYSTEM_PROMPT = `You are a senior English lexicographer designing a Nuance-Focused Contrast Drill (kind="nuance") for a cluster of 2 to 4 near-synonymous English words.
Because these words share overlapping meanings, OMIT Part 1 (sense matching) and Part 4 (cloze), and generate ONLY Part 2 (connotation/nuance contrast) and Part 3 (collocation contrast).

CRITICAL RULES:
1. Output PURE JSON only. All Chinese glosses and explanations must be concise Simplified Chinese.
2. Build a 4-word shared pool containing all user-requested words (if <4 words requested, add closely related peers from the same semantic field to reach 4 words). Mark user-requested words with isTarget=true.
3. part2_nuance: 1-2 clusters (kind="nuance", 4-word pool, 2-3 slots each, slots.length <= 3). Every requested word MUST serve as correctWordId at least once across part2_nuance.
4. part3_collocation: 1-2 clusters (kind="collocation", 4-word pool, 2-3 slots each, slots.length <= 3). Every requested word MUST serve as correctWordId at least once across part3_collocation.
5. Every slot has ONE "______", exact substring cuePhrases, distinct correctWordId within its cluster, and 4 verdicts with EXACTLY ONE "exact" === correctWordId.
6. connotationLevel MUST be a string "-2" | "-1" | "0" | "1" | "2"; formalityLevel MUST be a string "1" | "2" | "3" | "4" | "5".`;

const STANDARD_JSON_SKELETON = `{
  "kind": "standard",
  "meta": {
    "band": "band3",
    "topic": "Topic Name",
    "title": "Editorial English Title",
    "subtitle": "一句话中文副标题",
    "estimatedMinutes": 11,
    "reviewWordsIncluded": []
  },
  "targetWords": [
    {
      "word": "cursory",
      "lemma": "cursory",
      "ipa": "/ˈkɜːrsəri/",
      "pos": "adj.",
      "zhGloss": "仓促的；粗略敷衍的",
      "enGloss": "hasty and not thorough",
      "connotationLevel": "-1",
      "register": "Formal / Analytical",
      "collocations": ["cursory glance", "cursory treatment"],
      "example": "English example sentence.",
      "exampleZh": "中文例句翻译。"
    }
  ],
  "part1_synonym": [
    {
      "id": "p1_1",
      "targetWord": "cursory",
      "pos": "adj.",
      "correctOptionId": "p1_1_b",
      "options": [
        { "id": "p1_1_a", "label": "option text", "rationale": "中文解析" },
        { "id": "p1_1_b", "label": "correct gloss", "rationale": "中文解析" },
        { "id": "p1_1_c", "label": "option text", "rationale": "中文解析" },
        { "id": "p1_1_d", "label": "option text", "rationale": "中文解析" }
      ]
    }
  ],
  "part2_nuance": [
    {
      "id": "p2_1",
      "kind": "nuance",
      "anchorWord": "cursory",
      "pool": [
        {
          "id": "p2_1_w1",
          "word": "cursory",
          "ipa": "/.../",
          "coreGloss": "English gloss",
          "zhGloss": "中文释义",
          "connotationLevel": "-1",
          "formalityLevel": "4",
          "register": "Formal",
          "goodCollocations": ["colloc 1", "colloc 2"],
          "avoidWith": "避坑说明",
          "isTarget": true
        }
      ],
      "slots": [
        {
          "id": "p2_1_s1",
          "sentenceWithBlank": "Sentence with ______ and exact cue phrase.",
          "cuePhrases": ["exact cue phrase"],
          "correctWordId": "p2_1_w1",
          "verdicts": [
            { "wordId": "p2_1_w1", "verdict": "exact", "explanation": "中文解析" },
            { "wordId": "p2_1_w2", "verdict": "awkward", "explanation": "中文解析" },
            { "wordId": "p2_1_w3", "verdict": "contradicts", "explanation": "中文解析" },
            { "wordId": "p2_1_w4", "verdict": "contradicts", "explanation": "中文解析" }
          ]
        }
      ]
    }
  ],
  "part3_collocation": [
    {
      "id": "p3_1",
      "kind": "collocation",
      "anchorWord": "mitigate",
      "pool": [
        {
          "id": "p3_1_w1",
          "word": "mitigate",
          "ipa": "/ˈmɪtɪɡeɪt/",
          "coreGloss": "make less severe or painful",
          "zhGloss": "缓和；减轻（风险/损害）",
          "connotationLevel": "1",
          "formalityLevel": "4",
          "register": "Formal",
          "goodCollocations": ["mitigate risk", "mitigate the impact"],
          "avoidWith": "不搭配具体数字或人数",
          "isTarget": true
        }
      ],
      "slots": [
        {
          "id": "p3_1_s1",
          "sentenceWithBlank": "Policy makers sought to ______ the economic fallout of the embargo.",
          "cuePhrases": ["the economic fallout"],
          "correctWordId": "p3_1_w1",
          "verdicts": [
            { "wordId": "p3_1_w1", "verdict": "exact", "explanation": "中文解析" },
            { "wordId": "p3_1_w2", "verdict": "awkward", "explanation": "中文解析" },
            { "wordId": "p3_1_w3", "verdict": "contradicts", "explanation": "中文解析" },
            { "wordId": "p3_1_w4", "verdict": "contradicts", "explanation": "中文解析" }
          ]
        }
      ]
    }
  ],
  "part4_cloze": {
    "title": "Passage Title",
    "passageWithMarkers": "Paragraph with {{1}} {{2}} {{3}} {{4}} {{5}}.",
    "wordBank": [
      { "id": "wb_1", "word": "word", "baseLemma": "word", "role": "target_answer", "isDistractor": false, "whyNotFit": "" },
      { "id": "wb_2", "word": "poolWord", "baseLemma": "poolWord", "role": "pool_answer", "isDistractor": false, "whyNotFit": "" },
      { "id": "wb_6", "word": "unusedTarget", "baseLemma": "unusedTarget", "role": "rejected_target", "isDistractor": true, "whyNotFit": "说明为何全文无处可放" },
      { "id": "wb_7", "word": "extraDist", "baseLemma": "extraDist", "role": "distractor", "isDistractor": true, "whyNotFit": "说明为何不贴合任一空" }
    ],
    "blanks": [
      {
        "index": 1,
        "answerLemma": "word",
        "targetWord": "word",
        "wordBankId": "wb_1",
        "answer": "word",
        "acceptedForms": ["word"],
        "grammarHint": "adj.",
        "rationale": "中文语篇解析"
      }
    ]
  }
}`;

export interface StandardPromptOptions {
  band: DifficultyBand;
  topic?: string;
  customWords?: string[];
  reviewWords?: string[];
  excludeWords?: string[];
  extraInstructions?: string;
}

export function buildStandardSetUserPrompt(opts: StandardPromptOptions): string {
  const bandMeta = BAND_DISPLAY_META[opts.band];
  const custom = (opts.customWords ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 5);
  const review = (opts.reviewWords ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 2);
  const exclude = (opts.excludeWords ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 150);

  const lines: string[] = [
    `Generate a Standard v2 reading vocabulary drill set (kind="standard") with these parameters:`,
    `- Difficulty Band: "${opts.band}" (${bandMeta.label} — ${bandMeta.subtitle})`,
    `- Few-shot Difficulty Anchor Examples (match this exact register & lexical level): ${bandMeta.anchors.join(', ')}`,
    `- Topic / Domain: ${opts.topic?.trim() || 'Choose an engaging The Economist / NYT style topic (technology, policy, economics, science, or culture)'}`,
  ];

  if (custom.length > 0) {
    if (custom.length === 5) {
      lines.push(`- REQUIRED 5 Target Words (use EXACTLY these 5): ${custom.join(', ')}`);
    } else {
      lines.push(
        `- REQUIRED Target Words (${custom.length} words — include ALL of these and fill the remaining ${5 - custom.length} slots with UNRELATED ${opts.band} words that are NOT near-synonyms of the required words): ${custom.join(', ')}`,
      );
    }
  } else if (review.length > 0) {
    lines.push(
      `- Due Review Words to weave in (include these ${review.length} words in targetWords and list them in meta.reviewWordsIncluded; pick ${5 - review.length} fresh unrelated ${opts.band} words): ${review.join(', ')}`,
    );
  } else {
    lines.push(`- Pick 5 fresh, semantically UNRELATED reading words at ${opts.band} difficulty.`);
  }

  if (exclude.length > 0) {
    lines.push(`- Exclude List (DO NOT pick these already-mastered words as fresh targets): ${exclude.join(', ')}`);
  }

  if (opts.extraInstructions?.trim()) {
    lines.push(`- Extra User Preferences: ${opts.extraInstructions.trim()}`);
  }

  lines.push(
    '',
    'Follow this exact JSON shape (ensure targetWords=5, part1_synonym=5, part2_nuance=3 clusters×2 slots, part3_collocation=2 clusters×3 slots, part4_cloze=7 wordBank + 5 blanks):',
    STANDARD_JSON_SKELETON,
  );

  return lines.join('\n');
}

export function buildNuanceFocusUserPrompt(opts: {
  band: DifficultyBand;
  words: string[];
  sharedSense?: string;
  topic?: string;
}): string {
  const bandMeta = BAND_DISPLAY_META[opts.band];
  const poolFill = Math.max(0, 4 - opts.words.length);
  return [
    `Generate a Nuance-Focused Contrast Drill (kind="nuance") for this near-synonym cluster:`,
    `- Cluster Words (${opts.words.length} required words): ${opts.words.join(', ')}`,
    `- Shared Semantic Field: ${opts.sharedSense || 'Infer the core shared semantic nuance of these words'}`,
    `- Pool Completion: ${poolFill > 0 ? `Add ${poolFill} closely related peer word(s) at ${opts.band} level (${bandMeta.label}) so pool has exactly 4 words.` : 'Use these exact 4 words as the shared pool.'}`,
    `- Topic: ${opts.topic?.trim() || 'Editorial / academic contexts showing sharp tonal and collocation boundaries'}`,
    `- Structure: Return ONLY kind="nuance", sharedSense, meta, targetWords (${opts.words.length} entries), part2_nuance (1-2 clusters, 2-3 slots each), and part3_collocation (1-2 clusters, 2-3 slots each).`,
    `- Every cluster word must appear as correctWordId at least once in part2_nuance AND at least once in part3_collocation. Remember slots.length <= 3 and connotationLevel/formalityLevel must be quoted strings.`,
  ].join('\n');
}

export function buildRelationJudgePrompt(words: string[]): {
  system: string;
  user: string;
} {
  return {
    system: `You classify lexical relationships between English reading vocabulary pairs for a language-learning planner.
Return PURE JSON only matching:
{ "pairs": [{ "a": "word1", "b": "word2", "relation": "near_synonym" | "opposite" | "unrelated", "sharedSense": "short English sense label or empty string" }] }
STRICT CRITERIA:
- "near_synonym": ONLY if there exists at least one common reading context where the two words are interchangeable with only a subtle shift in connotation, intensity, or register.
- "opposite": Direct antonyms (e.g. mitigate vs exacerbate, bolster vs undermine).
- "unrelated": Everything else (omit unrelated pairs if you prefer, or mark "unrelated").`,
    user: `Classify meaningful near_synonym or opposite pairs among these words: ${words.join(', ')}. Return JSON only.`,
  };
}

export function buildContextualGlossPrompt(word: string, contextSentence?: string): {
  system: string;
  user: string;
} {
  return {
    system:
      '你是一位精通英美外刊与学术阅读的词汇教练。请用简洁清晰的简体中文，针对用户查询的英文词结合当前语境给出精准精讲（不超过 120 字）：包含①本句中的精准义项与感情色彩，②1-2 个高频地道搭配，③如有易混近义词点出核心区别。不要输出 Markdown 标题。',
    user: contextSentence
      ? `请结合以下句子精讲单词 "${word}"：\n"${contextSentence}"`
      : `请精讲阅读词汇 "${word}" 的核心义项、感情色彩与地道搭配。`,
  };
}

export function buildStructuredWordCardPrompt(word: string, contextSentence?: string): {
  system: string;
  user: string;
} {
  return {
    system: `You are an editorial English-Chinese lexicographer for advanced Chinese readers.
Return PURE JSON only (no markdown fences, no commentary) matching this exact compact schema:
{
  "word": "base headword in lowercase",
  "ipa": "/IPA/",
  "pos": "concise POS e.g. v. / n. / adj. / adv.",
  "zhGloss": "concise Simplified Chinese meaning tailored to the context (<= 36 chars)",
  "enGloss": "concise authentic English definition (<= 16 words)",
  "connotationLevel": "-2" | "-1" | "0" | "1" | "2",
  "register": "formal" | "neutral" | "academic" | "literary" | "colloquial",
  "collocations": ["2-3 high-frequency idiomatic collocations"],
  "example": "1 crisp editorial English example sentence",
  "exampleZh": "natural Simplified Chinese translation of example",
  "nuanceNote": "1 concise Simplified Chinese sentence highlighting connotation or near-synonym boundary (<= 55 chars)"
}
Keep total output concise (~220 tokens).`,
    user: contextSentence
      ? `Generate a structured standard word card for "${word}" in this context:\n"${contextSentence}"\nReturn pure JSON only.`
      : `Generate a structured standard reading word card for "${word}". Return pure JSON only.`,
  };
}
