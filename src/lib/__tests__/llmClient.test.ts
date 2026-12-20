import { describe, expect, it, vi } from 'vitest';
import { BAND2_TRANSIT_SET } from '@/data/demoSets';
import {
  callLlmChat,
  generateVocabSetWithRepair,
  judgeWordRelationsWithLlm,
  testLlmConnection,
} from '@/lib/llmClient';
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
});
