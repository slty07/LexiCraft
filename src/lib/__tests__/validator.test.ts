import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_DEMO_SETS, BAND3_FLAGSHIP_SET } from '@/data/demoSets';
import { parseAndValidateAnyVocabSet, parseAndValidateVocabSet } from '@/lib/validator';
import { generateFirstLetterHint } from '@/schemas/vocabSet';

function buildValidStandardLlmPayload() {
  return {
    kind: 'standard' as const,
    meta: BAND3_FLAGSHIP_SET.meta,
    targetWords: BAND3_FLAGSHIP_SET.targetWords.map((w) => ({
      ...w,
      connotationLevel: String(w.connotationLevel),
    })),
    part1_synonym: BAND3_FLAGSHIP_SET.part1_synonym,
    part2_nuance: BAND3_FLAGSHIP_SET.part2_nuance.map((grp) => ({
      ...grp,
      pool: grp.pool.map((w) => ({
        ...w,
        connotationLevel: String(w.connotationLevel),
        formalityLevel: String(w.formalityLevel),
      })),
    })),
    part3_collocation: BAND3_FLAGSHIP_SET.part3_collocation.map((grp) => ({
      ...grp,
      pool: grp.pool.map((w) => ({
        ...w,
        connotationLevel: String(w.connotationLevel),
        formalityLevel: String(w.formalityLevel),
      })),
    })),
    part4_cloze: {
      ...BAND3_FLAGSHIP_SET.part4_cloze,
      blanks: BAND3_FLAGSHIP_SET.part4_cloze.blanks.map(({ firstLetterHint: _omit, ...rest }) => rest),
    },
  };
}

describe('v2 validator & built-in demo sets', () => {
  it('validates ALL 6 built-in v2 demo sets covering Band 1–4 with 30 unique targets and zero errors/warnings', () => {
    expect(BUILTIN_DEMO_SETS).toHaveLength(6);
    const coveredBands = new Set(BUILTIN_DEMO_SETS.map((s) => s.meta.band));
    expect(coveredBands).toEqual(new Set(['band1', 'band2', 'band3', 'band4']));

    const allTargetLemmas = new Set<string>();
    for (const demoSet of BUILTIN_DEMO_SETS) {
      const result = parseAndValidateVocabSet(demoSet);
      expect(result.ok, !result.ok ? `[${demoSet.id}] ${result.errors.join('; ')}` : '').toBe(true);
      if (result.ok) {
        expect(result.warnings, `[${demoSet.id}] warnings`).toEqual([]);
      }
      for (const tw of demoSet.targetWords) {
        allTargetLemmas.add(tw.lemma.toLowerCase());
      }
    }
    expect(allTargetLemmas.size).toBe(30);
  });

  it('repairs markdown-fenced JSON with trailing commas and hydrates v2 client fields', () => {
    const payload = buildValidStandardLlmPayload();
    const raw =
      '```json\n' +
      JSON.stringify(payload, null, 2).replace(/"exampleZh": "[^"]+"(\s*)\}/, (m) =>
        m.replace(/\}$/, ',}'),
      ) +
      '\n```';

    const res = parseAndValidateVocabSet(raw, {
      id: 'hydrated_v2_id',
      createdAt: '2026-12-19T00:00:00.000Z',
      source: 'byok',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.schemaVersion).toBe(2);
      expect(res.data.kind).toBe('standard');
      expect(res.data.id).toBe('hydrated_v2_id');
      expect(res.data.part2_nuance[0].pool[0].connotationLevel).toBe(2);
      expect(res.data.part4_cloze.blanks[4].firstLetterHint).toBe(
        generateFirstLetterHint('mitigated'),
      );
    }
  });

  it('rejects a contrast slot with 2 exact verdicts (non-unique answer)', () => {
    const mutated = structuredClone(BAND3_FLAGSHIP_SET);
    mutated.part2_nuance[0].slots[0].verdicts[0].verdict = 'exact'; // concise + cursory both exact

    const res = parseAndValidateVocabSet(mutated);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.stage).toBe('semantic');
      expect(res.errors.some((e) => e.includes('有且仅有 1 个 "exact"'))).toBe(true);
    }
  });

  it('rejects when anchor target word is correct in 2 slots (breaks anti-blind-guess rule)', () => {
    const mutated = structuredClone(BAND3_FLAGSHIP_SET);
    // Make cursory the answer in BOTH slot A and slot B
    mutated.part2_nuance[0].slots[1].correctWordId = 'p2g1_cursory';
    mutated.part2_nuance[0].slots[1].verdicts = mutated.part2_nuance[0].slots[1].verdicts.map((v) => ({
      ...v,
      verdict: v.wordId === 'p2g1_cursory' ? 'exact' : 'awkward',
    }));

    const res = parseAndValidateVocabSet(mutated);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.stage).toBe('semantic');
      expect(res.errors.some((e) => e.includes('复用') || e.includes('恰好充当 1 个空'))).toBe(true);
    }
  });

  it('rejects when another target word (or cognate) leaks into a contrast pool', () => {
    const mutated = structuredClone(BAND3_FLAGSHIP_SET);
    // Replace concise with "mitigation" (cognate of target word mitigate)
    mutated.part2_nuance[0].pool[0].word = 'mitigation';

    const res = parseAndValidateVocabSet(mutated);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.stage).toBe('semantic');
      expect(res.errors.some((e) => e.includes('跨组泄露'))).toBe(true);
    }
  });

  it('rejects Part 4 when pool_answer was NOT a contrast slot answer, or rejected_target lacks whyNotFit', () => {
    const mutated = structuredClone(BAND3_FLAGSHIP_SET);
    // Swap prestigious for a random word not answered in Part 2/3
    mutated.part4_cloze.wordBank[1].word = 'renowned';
    mutated.part4_cloze.wordBank[1].baseLemma = 'renowned';
    mutated.part4_cloze.blanks[1].answerLemma = 'renowned';
    mutated.part4_cloze.blanks[1].answer = 'renowned';
    mutated.part4_cloze.blanks[1].acceptedForms = ['renowned'];
    // Blank out bolster's whyNotFit
    mutated.part4_cloze.wordBank[5].whyNotFit = '   ';

    const res = parseAndValidateVocabSet(mutated);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.stage).toBe('semantic');
      expect(res.errors.some((e) => e.includes('辨析池回流词'))).toBe(true);
      expect(res.errors.some((e) => e.includes('whyNotFit'))).toBe(true);
    }
  });

  it('validates a NuanceFocusSetV2 (Part 2 + Part 3 only) and enforces target word coverage', () => {
    const grp = structuredClone(BAND3_FLAGSHIP_SET.part2_nuance[0]);
    const collocGrp = structuredClone(BAND3_FLAGSHIP_SET.part2_nuance[0]);
    collocGrp.id = 'nf_p3_1';
    collocGrp.kind = 'collocation';

    const validNuanceSet = {
      schemaVersion: 2 as const,
      kind: 'nuance' as const,
      sharedSense: 'briefness & terseness',
      id: 'nuance_test_1',
      createdAt: '2026-12-19T00:00:00.000Z',
      source: 'byok' as const,
      meta: {
        band: 'band3' as const,
        topic: 'Nuance Focus',
        title: 'Cursory vs Laconic',
        subtitle: '近义专练',
        estimatedMinutes: 6,
        reviewWordsIncluded: [],
      },
      targetWords: [
        BAND3_FLAGSHIP_SET.targetWords[0], // cursory
        {
          word: 'laconic',
          lemma: 'laconic',
          ipa: '/ləˈkɒnɪk/',
          pos: 'adj.',
          zhGloss: '简短冷峻的',
          enGloss: 'using very few words',
          connotationLevel: 0 as const,
          register: 'Literary',
          collocations: ['laconic reply', 'laconic wit'],
          example: 'His laconic reply ended the debate.',
          exampleZh: '他简短冷峻的回答结束了争论。',
        },
      ],
      part2_nuance: [grp],
      part3_collocation: [collocGrp],
    };

    const okRes = parseAndValidateAnyVocabSet(validNuanceSet);
    expect(okRes.ok, !okRes.ok ? okRes.errors.join('; ') : '').toBe(true);

    // If a cluster target word ("concise") is never tested as correct answer, validator must reject
    const brokenNuance = structuredClone(validNuanceSet);
    brokenNuance.targetWords.push({
      word: 'concise',
      lemma: 'concise',
      ipa: '/kənˈsaɪs/',
      pos: 'adj.',
      zhGloss: '简明的',
      enGloss: 'brief and clear',
      connotationLevel: 2 as const,
      register: 'Editorial',
      collocations: ['concise summary', 'concise style'],
      example: 'Write a concise summary.',
      exampleZh: '写一份简明摘要。',
    });

    const failRes = parseAndValidateAnyVocabSet(brokenNuance);
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) {
      expect(failRes.errors.some((e) => e.includes('concise'))).toBe(true);
    }
  });

  it('tolerates flash-model numeric enums and omitted cosmetic fields during LLM hydration', () => {
    const raw = JSON.parse(JSON.stringify(BAND3_FLAGSHIP_SET)) as Record<string, unknown>;
    delete raw.schemaVersion;
    delete raw.id;
    delete raw.createdAt;
    delete raw.source;

    // Simulate flash model omitting example/exampleZh/ipa/lemma/avoidWith/acceptedForms and using numeric enums
    const targets = raw.targetWords as Record<string, unknown>[];
    for (const tw of targets) {
      delete tw.example;
      delete tw.exampleZh;
      delete tw.ipa;
      delete tw.lemma;
      tw.connotationLevel = -1; // number instead of "-1"
    }
    const p2 = raw.part2_nuance as { pool: Record<string, unknown>[] }[];
    for (const grp of p2) {
      for (const w of grp.pool) {
        delete w.avoidWith;
        delete w.ipa;
        w.connotationLevel = 1;
        w.formalityLevel = 4;
      }
    }
    const p4 = raw.part4_cloze as {
      wordBank: Record<string, unknown>[];
      blanks: Record<string, unknown>[];
    };
    for (const wb of p4.wordBank) {
      delete wb.baseLemma;
    }
    for (const blk of p4.blanks) {
      delete blk.firstLetterHint;
      delete blk.acceptedForms;
    }

    const res = parseAndValidateAnyVocabSet(raw, { source: 'imported' });
    expect(res.ok, !res.ok ? res.errors.join('; ') : '').toBe(true);
    if (res.ok && res.data.kind === 'standard') {
      expect(res.data.targetWords[0].lemma).toBe(res.data.targetWords[0].word.toLowerCase());
      expect(res.data.targetWords[0].connotationLevel).toBe(-1);
      expect(res.data.part4_cloze.blanks[0].acceptedForms.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('validates every shareable JSON set in sets/ with 0 errors and 0 warnings', () => {
    const setsDir = path.resolve(process.cwd(), 'sets');
    if (!fs.existsSync(setsDir)) return;
    const files = fs.readdirSync(setsDir).filter((f) => f.endsWith('.json')).sort();
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      const raw = fs.readFileSync(path.join(setsDir, file), 'utf8');
      const res = parseAndValidateAnyVocabSet(raw, { source: 'imported' });
      expect(res.ok, `${file}: ${!res.ok ? res.errors.join(' | ') : ''}`).toBe(true);
      if (res.ok) {
        expect(res.warnings, `${file} warnings: ${res.warnings.join(' | ')}`).toEqual([]);
      }
    }
  });
});
