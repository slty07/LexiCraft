import { describe, expect, it, vi } from 'vitest';
import { BAND2_TRANSIT_SET } from '@/data/demoSets';
import {
  callLlmChat,
  generateVocabSetWithRepair,
  judgeWordRelationsWithLlm,
  testLlmConnection,
} from '@/lib/llmClient';
import { generateStandardSetStitched } from '@/lib/stitchedGenerator';
import type { LlmConfigSnapshot } from '@/store/useSecretStore';

function buildValidLlmPayloadFromBand2() {
  const clone = structuredClone(BAND2_TRANSIT_SET);
  return {
    kind: 'standard' as const,
    meta: clone.meta,
    targetWords: clone.targetWords.map((w) => ({
      ...w,
      connotationLevel: String(w.connotationLevel),
    })),
    part1_synonym: clone.part1_synonym,
    part2_nuance: clone.part2_nuance.map((grp) => ({
      ...grp,
      pool: grp.pool.map((w) => ({
        ...w,
        connotationLevel: String(w.connotationLevel),
        formalityLevel: String(w.formalityLevel),
      })),
    })),
    part3_collocation: clone.part3_collocation.map((grp) => ({
      ...grp,
      pool: grp.pool.map((w) => ({
        ...w,
        connotationLevel: String(w.connotationLevel),
        formalityLevel: String(w.formalityLevel),
      })),
    })),
    part4_cloze: {
      ...clone.part4_cloze,
      blanks: clone.part4_cloze.blanks.map(({ firstLetterHint: _omit, ...rest }) => rest),
    },
  };
}

describe('multi-provider BYOK llmClient & repair pipeline', () => {
  it('adapts request shapes per provider (OpenAI reasoning max_completion_tokens, Gemini native, Ollama, local proxy)', async () => {
    // 1. OpenAI Reasoning -> max_completion_tokens + proxy headers
    const mockOpenAi = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
        { status: 200 },
      ),
    );
    const oConfig: LlmConfigSnapshot = {
      providerId: 'openai_reasoning',
      baseUrl: 'https://api.openai.com/v1',
      model: 'o4-mini',
      apiKey: 'sk-test',
      isReasoningModel: true,
      maxOutputTokens: 16384,
      timeoutSeconds: 180,
      useLocalProxy: true,
      jsonMode: 'auto',
    };
    await callLlmChat({
      config: oConfig,
      systemPrompt: 'sys',
      userPrompt: 'usr',
      fetchImpl: mockOpenAi,
    });
    const [url1, init1] = mockOpenAi.mock.calls[0];
    expect(url1).toBe('/__llm_proxy');
    expect((init1.headers as Record<string, string>)['X-LexiCraft-Proxy']).toBe('1');
    expect((init1.headers as Record<string, string>)['X-Target-URL']).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    const body1 = JSON.parse(init1.body as string);
    expect(body1.max_completion_tokens).toBe(16384);
    expect(body1.max_tokens).toBeUndefined();

    // 2. Gemini native -> x-goog-api-key + responseMimeType
    const mockGemini = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }),
        { status: 200 },
      ),
    );
    const gConfig: LlmConfigSnapshot = {
      providerId: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash',
      apiKey: 'AIza-test',
      isReasoningModel: true,
      maxOutputTokens: 16384,
      timeoutSeconds: 180,
      useLocalProxy: false,
      jsonMode: 'auto',
    };
    await callLlmChat({
      config: gConfig,
      systemPrompt: 'sys',
      userPrompt: 'usr',
      fetchImpl: mockGemini,
    });
    const [url2, init2] = mockGemini.mock.calls[0];
    expect(url2).toContain('/models/gemini-2.5-flash:generateContent');
    expect((init2.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-test');
    const body2 = JSON.parse(init2.body as string);
    expect(body2.generationConfig.responseMimeType).toBe('application/json');
  });

  it('diagnoses CORS / Failed to fetch cleanly in testLlmConnection', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const cfg: LlmConfigSnapshot = {
      providerId: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      apiKey: 'sk-test',
      isReasoningModel: false,
      maxOutputTokens: 8192,
      timeoutSeconds: 90,
      useLocalProxy: false,
      jsonMode: 'json_object',
    };

    const res = await testLlmConnection(cfg, mockFetch);
    expect(res.ok).toBe(false);
    expect(res.isCorsLikely).toBe(true);
  });

  it('auto-repairs once when first LLM output fails semantic validation', async () => {
    const brokenPayload = buildValidLlmPayloadFromBand2();
    brokenPayload.part4_cloze.wordBank[5].whyNotFit = ''; // breaks semantic invariant!
    const fixedPayload = buildValidLlmPayloadFromBand2();

    let callCount = 0;
    const mockFetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify(brokenPayload) } }] }),
          { status: 200 },
        );
      }
      // Second call must receive exact validation error message about whyNotFit
      const reqBody = JSON.parse(init.body as string);
      const userMsg = reqBody.messages[1].content as string;
      expect(userMsg).toContain('whyNotFit');
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(fixedPayload) } }] }),
        { status: 200 },
      );
    });

    const cfg: LlmConfigSnapshot = {
      providerId: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'google/gemini-2.5-flash',
      apiKey: 'sk-or-test',
      isReasoningModel: false,
      maxOutputTokens: 8192,
      timeoutSeconds: 90,
      useLocalProxy: false,
      jsonMode: 'auto',
    };

    const stages: string[] = [];
    const res = await generateVocabSetWithRepair({
      config: cfg,
      systemPrompt: 'sys',
      userPrompt: 'usr',
      onProgress: (p) => stages.push(p.stage),
      fetchImpl: mockFetch,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.repaired).toBe(true);
      expect(res.data.schemaVersion).toBe(2);
    }
    expect(stages).toEqual(['requesting', 'validating', 'repairing', 'done']);
    expect(callCount).toBe(2);
  });

  it('parses Stage 1c LLM word relation edges cleanly', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  pairs: [
                    { a: 'cursory', b: 'perfunctory', relation: 'near_synonym', sharedSense: 'hasty & superficial' },
                    { a: 'mitigate', b: 'exacerbate', relation: 'opposite', sharedSense: '' },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const cfg: LlmConfigSnapshot = {
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1-mini',
      apiKey: 'sk-test',
      isReasoningModel: false,
      maxOutputTokens: 8192,
      timeoutSeconds: 60,
      useLocalProxy: false,
      jsonMode: 'auto',
    };

    const edges = await judgeWordRelationsWithLlm(cfg, ['cursory', 'perfunctory', 'mitigate', 'exacerbate'], mockFetch);
    expect(edges).toHaveLength(2);
    expect(edges[0]).toMatchObject({ a: 'cursory', b: 'perfunctory', relation: 'near_synonym', source: 'llm' });
    expect(edges[1]).toMatchObject({ a: 'mitigate', b: 'exacerbate', relation: 'opposite', source: 'llm' });
  });

  it('stitches a complete Standard v2 set across 4 focused requests (Stage 2+3 parallel) and repairs only failing stage', async () => {
    const full = buildValidLlmPayloadFromBand2();
    const stage1Json = JSON.stringify({
      meta: full.meta,
      targetWords: full.targetWords,
      part1_synonym: full.part1_synonym,
    });
    const stage2Json = JSON.stringify({ part2_nuance: full.part2_nuance });
    const stage3Json = JSON.stringify({ part3_collocation: full.part3_collocation });

    const brokenCloze = structuredClone(full.part4_cloze);
    brokenCloze.wordBank[5].whyNotFit = ''; // breaks Stage 4 semantic rule
    const brokenStage4Json = JSON.stringify({ part4_cloze: brokenCloze });
    const fixedStage4Json = JSON.stringify({ part4_cloze: full.part4_cloze });

    let stage4Attempts = 0;
    const mockFetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      const sys = String(body.messages[0].content);
      if (sys.includes('part1_synonym')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: stage1Json } }] }),
          { status: 200 },
        );
      }
      if (sys.includes('part2_nuance')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: stage2Json } }] }),
          { status: 200 },
        );
      }
      if (sys.includes('part3_collocation')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: stage3Json } }] }),
          { status: 200 },
        );
      }
      // Stage 4 (Cloze): fail first time, succeed on isolated Stage 4 repair (with out-of-order markers {{3}}..{{1}} to test auto-renumbering)
      stage4Attempts++;
      if (stage4Attempts === 1) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: brokenStage4Json } }] }),
          { status: 200 },
        );
      }
      const scrambled = JSON.parse(fixedStage4Json);
      // Swap {{1}} and {{3}} in passage + blanks to verify deterministic reading-order renumbering
      scrambled.part4_cloze.passageWithMarkers = scrambled.part4_cloze.passageWithMarkers
        .replace('{{1}}', '__TMP1__')
        .replace('{{3}}', '{{1}}')
        .replace('__TMP1__', '{{3}}');
      for (const b of scrambled.part4_cloze.blanks) {
        if (b.index === 1) b.index = 3;
        else if (b.index === 3) b.index = 1;
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(scrambled) } }],
        }),
        { status: 200 },
      );
    });

    const cfg: LlmConfigSnapshot = {
      providerId: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-v4.1-flash',
      apiKey: 'sk-test',
      isReasoningModel: false,
      maxOutputTokens: 8192,
      timeoutSeconds: 60,
      useLocalProxy: false,
      jsonMode: 'json_object',
    };

    const messages: string[] = [];
    const res = await generateStandardSetStitched({
      config: cfg,
      promptOptions: { band: 'band2', topic: 'Urban Transit' },
      onProgress: (p) => messages.push(p.message),
      fetchImpl: mockFetch,
    });

    expect(res.ok, !res.ok ? `${res.error}: ${(res.details ?? []).join('; ')}` : '').toBe(true);
    if (res.ok) {
      expect(res.repaired).toBe(true);
      expect(res.data.schemaVersion).toBe(2);
      expect(res.data.kind).toBe('standard');
      if (res.data.kind === 'standard') {
        const markerOrder = Array.from(
          res.data.part4_cloze.passageWithMarkers.matchAll(/\{\{(\d+)\}\}/g),
        ).map((m) => Number(m[1]));
        expect(markerOrder).toEqual([1, 2, 3, 4, 5]);
      }
    }
    // 1 (Stage 1) + 1 (Stage 2) + 1 (Stage 3) + 2 (Stage 4 initial + isolated repair) = 5 calls total
    expect(mockFetch).toHaveBeenCalledTimes(5);
    expect(stage4Attempts).toBe(2);
    // Ensure stitched stages do not choke max_tokens below 8192
    const stage1Body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(stage1Body.max_tokens).toBeGreaterThanOrEqual(8192);
    expect(messages.some((m) => m.includes('1/4'))).toBe(true);
    expect(messages.some((m) => m.includes('2/4'))).toBe(true);
    expect(messages.some((m) => m.includes('3/4'))).toBe(true);
  });

  it('throws an explicit truncation error when finish_reason is length on JSON calls', async () => {
    const mockTruncated = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: { content: '{"meta":{"band":"band3","topic":"Tech"' },
              finish_reason: 'length',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const cfg: LlmConfigSnapshot = {
      providerId: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'sk-test',
      isReasoningModel: false,
      maxOutputTokens: 8192,
      timeoutSeconds: 60,
      useLocalProxy: false,
      jsonMode: 'json_object',
    };

    await expect(
      callLlmChat({
        config: cfg,
        systemPrompt: 'sys',
        userPrompt: 'usr',
        expectJson: true,
        fetchImpl: mockTruncated,
      }),
    ).rejects.toThrow(/截断/);
  });
});
