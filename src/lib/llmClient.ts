import { jsonrepair } from 'jsonrepair';
import type { AnyVocabSetV2, ConnotationLevel } from '@/schemas/vocabSet';
import {
  LLM_PROVIDER_PRESETS,
  THINKING_LEVEL_META,
  type LlmConfigSnapshot,
} from '@/store/useSecretStore';
import { parseAndValidateAnyVocabSet } from '@/lib/validator';
import {
  buildContextualGlossPrompt,
  buildRelationJudgePrompt,
  buildStructuredWordCardPrompt,
} from '@/lib/prompts';
import { normalizeWordToken } from '@/lib/lemmatizer';
import type { WordRelationEdge } from '@/lib/practicePlanner';
import type { CachedAiWordCard } from '@/storage/db';

export interface LlmCallOptions {
  config: LlmConfigSnapshot;
  systemPrompt: string;
  userPrompt: string;
  expectJson?: boolean;
  maxTokensOverride?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  hint?: string;
  isCorsLikely?: boolean;
}

export interface GenerateSetProgress {
  stage: 'requesting' | 'validating' | 'repairing' | 'done';
  message: string;
}

export type GenerateSetResult =
  | {
      ok: true;
      data: AnyVocabSetV2;
      warnings: string[];
      repaired: boolean;
      rawText: string;
    }
  | {
      ok: false;
      error: string;
      details?: string[];
      rawText?: string;
    };

function isLocalhostPage(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === 'localhost'
  );
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function buildTransportRequest(
  targetUrl: string,
  headers: Record<string, string>,
  body: unknown,
  useLocalProxy: boolean,
): { url: string; init: RequestInit } {
  if (useLocalProxy) {
    return {
      url: '/__llm_proxy',
      init: {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'X-Target-URL': targetUrl,
          'X-LexiCraft-Proxy': '1',
        },
        body: JSON.stringify(body),
      },
    };
  }
  return {
    url: targetUrl,
    init: {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  };
}

function classifyHttpError(status: number, bodyText: string, config: LlmConfigSnapshot): string {
  const snippet = bodyText.slice(0, 260).replace(/\s+/g, ' ').trim();
  if (status === 401 || status === 403) {
    if (bodyText.includes('Proxy blocked')) {
      return `本地代理拒绝了请求（${snippet}）。请检查 Base URL 是否为合法 HTTPS 或本机地址。`;
    }
    return `鉴权失败 (HTTP ${status})：请检查 API Key 是否填写正确或具备调用权限。${snippet ? ` [${snippet}]` : ''}`;
  }
  if (status === 404) {
    if (config.useLocalProxy && bodyText.includes('<!doctype html>')) {
      return '本地代理 `/__llm_proxy` 不可用（纯静态托管部署无开发代理），请关闭“本地开发代理”并改用支持浏览器直连 CORS 的接口（如 Gemini / OpenRouter）。';
    }
    return `接口或模型未找到 (HTTP 404)：请检查 Base URL 与 Model 名称 "${config.model}" 是否拼写正确。`;
  }
  if (status === 429) {
    return `触发限流或额度不足 (HTTP 429)：请稍后重试或检查账户余额。${snippet ? ` [${snippet}]` : ''}`;
  }
  if (status === 502 && config.useLocalProxy) {
    return `本地代理无法连接目标服务 (HTTP 502)：请确认网络可达或本地 Ollama 服务已启动。${snippet ? ` [${snippet}]` : ''}`;
  }
  return `请求失败 (HTTP ${status})：${snippet || '上游服务返回未知错误'}`;
}

export function diagnoseFetchException(
  err: unknown,
  config: LlmConfigSnapshot,
): { message: string; hint?: string; isCorsLikely?: boolean } {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return {
      message: '请求已取消或超时。',
      hint: `当前超时设置为 ${config.timeoutSeconds}s；推理模型或本地 Ollama 建议调高至 180s。`,
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  const looksLikeCorsOrNetwork =
    err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(msg);

  if (looksLikeCorsOrNetwork) {
    const protocol = config.protocol ?? LLM_PROVIDER_PRESETS[config.providerId]?.protocol ?? 'openai_compat';
    if (!config.useLocalProxy && isLocalhostPage()) {
      return {
        message: '浏览器直连被拦截（大概率为 CORS 跨域限制或目标服务不可达）。',
        hint:
          protocol === 'ollama_native'
            ? '建议开启“本地开发代理”，或在启动 Ollama 前设置 OLLAMA_ORIGINS=*。'
            : '建议在「高级」中开启“本地开发代理”绕开浏览器 CORS 限制。',
        isCorsLikely: true,
      };
    }
    return {
      message: `网络连接失败：${msg}`,
      hint: '请检查 Base URL 是否可访问、是否开启了系统代理，或改用原生支持 CORS 的接口（Gemini / OpenRouter）。',
      isCorsLikely: true,
    };
  }

  return { message: msg };
}

/**
 * Multi-provider unified LLM request runner.
 * Adapts payload per provider:
 * - OpenAI reasoning models -> max_completion_tokens
 * - Gemini native REST -> responseMimeType: "application/json" + systemInstruction
 * - Ollama native /api/chat -> format: "json" + stream: false
 * - OpenAI-compatible -> response_format: { type: "json_object" } when supported
 */
export async function callLlmChat(options: LlmCallOptions): Promise<string> {
  const { config, systemPrompt, userPrompt, expectJson = true } = options;
  const protocol =
    config.protocol ?? LLM_PROVIDER_PRESETS[config.providerId]?.protocol ?? 'openai_compat';
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const maxTokens = options.maxTokensOverride ?? config.maxOutputTokens;

  if (!config.baseUrl) {
    throw new Error('请先填写 API Base URL。');
  }
  if (!config.model) {
    throw new Error('请先填写模型名称（Model）。');
  }
  if (protocol !== 'ollama_native' && !config.apiKey) {
    throw new Error('请先填写 API Key。');
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(15, config.timeoutSeconds) * 1000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const forwardAbort = () => controller.abort();
  options.signal?.addEventListener('abort', forwardAbort, { once: true });

  try {
    let targetUrl: string;
    const headers: Record<string, string> = {};
    let payload: Record<string, unknown>;

    if (protocol === 'gemini_native') {
      const base = stripTrailingSlash(config.baseUrl);
      targetUrl = `${base}/models/${encodeURIComponent(config.model)}:generateContent`;
      headers['x-goog-api-key'] = config.apiKey;
      payload = {
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          maxOutputTokens: maxTokens,
          temperature: expectJson ? 0.45 : 0.6,
          ...(config.thinkingLevel && config.thinkingLevel !== 'off'
            ? {
                thinkingConfig: {
                  thinkingBudget: THINKING_LEVEL_META[config.thinkingLevel].geminiBudget,
                },
              }
            : {}),
          ...(expectJson && config.jsonMode !== 'prompt_only'
            ? { responseMimeType: 'application/json' }
            : {}),
        },
      };
    } else if (protocol === 'anthropic_native') {
      const base = stripTrailingSlash(config.baseUrl);
      targetUrl = base.endsWith('/messages') ? base : `${base}/messages`;
      headers['x-api-key'] = config.apiKey;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      payload = {
        model: config.model,
        max_tokens: maxTokens,
        temperature: expectJson ? 0.45 : 0.6,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      };
    } else if (protocol === 'ollama_native') {
      const base = stripTrailingSlash(config.baseUrl);
      targetUrl = base.endsWith('/api/chat') ? base : `${base}/api/chat`;
      payload = {
        model: config.model,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        options: {
          num_predict: maxTokens,
          temperature: expectJson ? 0.45 : 0.6,
        },
        ...(expectJson && config.jsonMode !== 'prompt_only' ? { format: 'json' } : {}),
      };
    } else {
      // OpenAI-compatible (/chat/completions)
      const base = stripTrailingSlash(config.baseUrl);
      targetUrl = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
      headers['Authorization'] = `Bearer ${config.apiKey}`;
      if (config.providerId === 'openrouter') {
        headers['HTTP-Referer'] =
          typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:5173';
        headers['X-Title'] = 'LexiCraft Reading Studio';
      }

      const looksLikeOpenAiReasoning =
        config.isReasoningModel &&
        (config.providerId === 'openai_reasoning' || /^o[134]/i.test(config.model));

      payload = {
        model: config.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        ...(looksLikeOpenAiReasoning
          ? {
              max_completion_tokens: maxTokens,
              ...(config.thinkingLevel && config.thinkingLevel !== 'off'
                ? { reasoning_effort: config.thinkingLevel }
                : {}),
            }
          : { max_tokens: maxTokens, temperature: expectJson ? 0.45 : 0.6 }),
        ...(expectJson && config.jsonMode !== 'prompt_only'
          ? { response_format: { type: 'json_object' } }
          : {}),
      };
    }

    const reqSpec = buildTransportRequest(targetUrl, headers, payload, config.useLocalProxy);
    const resp = await fetchFn(reqSpec.url, {
      ...reqSpec.init,
      signal: controller.signal,
    });

    const bodyText = await resp.text();
    if (!resp.ok) {
      throw new Error(classifyHttpError(resp.status, bodyText, config));
    }

    const data = JSON.parse(bodyText) as Record<string, unknown>;

    if (protocol === 'gemini_native') {
      const candidates = data.candidates as
        | { content?: { parts?: { text?: string }[] }; finishReason?: string }[]
        | undefined;
      const finishReason = candidates?.[0]?.finishReason;
      const text = candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim();
      if (!text) {
        throw new Error(
          `Gemini 未返回有效文本（finishReason: ${finishReason ?? 'unknown'}）`,
        );
      }
      if (expectJson && finishReason === 'MAX_TOKENS') {
        throw new Error(
          `Gemini 输出达到最大 Token 上限（${maxTokens}）被截断，请在「接口」中调大最大输出 Token（思考模型建议 ≥ 16384）。`,
        );
      }
      return text;
    }

    if (protocol === 'anthropic_native') {
      const blocks = data.content as { type?: string; text?: string }[] | undefined;
      const stopReason = data.stop_reason as string | undefined;
      const text = blocks
        ?.filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join('')
        .trim();
      if (!text) {
        throw new Error('Anthropic 未返回有效文本内容');
      }
      if (expectJson && stopReason === 'max_tokens') {
        throw new Error(
          `Anthropic 输出达到最大 Token 上限（${maxTokens}）被截断，请在「接口」中调大最大输出 Token。`,
        );
      }
      return text;
    }

    if (protocol === 'ollama_native') {
      const message = data.message as { content?: string } | undefined;
      if (!message?.content) {
        throw new Error('Ollama 未返回有效的 message.content');
      }
      return message.content.trim();
    }

    const choices = data.choices as
      | { message?: { content?: string }; finish_reason?: string }[]
      | undefined;
    const finishReason = choices?.[0]?.finish_reason;
    const content = choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error(
        `模型未返回有效文本（finish_reason: ${finishReason ?? 'unknown'}）`,
      );
    }
    if (expectJson && finishReason === 'length') {
      throw new Error(
        `模型输出达到最大 Token 上限（${maxTokens}）被截断，请在「接口」中调大最大输出 Token（含思考过程的模型建议 ≥ 16384）。`,
      );
    }
    return content;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}

export async function testLlmConnection(
  config: LlmConfigSnapshot,
  fetchImpl?: typeof fetch,
): Promise<ConnectionTestResult> {
  const start = Date.now();
  try {
    const reply = await callLlmChat({
      config,
      systemPrompt: 'Respond with a minimal JSON object only.',
      userPrompt: 'Return {"ok":true,"status":"ready"}',
      expectJson: true,
      maxTokensOverride: 256,
      fetchImpl,
    });
    const latencyMs = Date.now() - start;
    return {
      ok: true,
      latencyMs,
      message: `连接成功 (${latencyMs} ms)，模型 "${config.model}" 正常响应。`,
      hint: reply.slice(0, 80),
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const diag = diagnoseFetchException(err, config);
    return {
      ok: false,
      latencyMs,
      message: diag.message,
      hint: diag.hint,
      isCorsLikely: diag.isCorsLikely,
    };
  }
}

/**
 * Generates a v2 standard or nuance-focused vocab set with two-layer validation
 * and 1 automatic repair retry feeding exact Zod/semantic errors back to the LLM.
 */
export async function generateVocabSetWithRepair(params: {
  config: LlmConfigSnapshot;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
  onProgress?: (p: GenerateSetProgress) => void;
  fetchImpl?: typeof fetch;
}): Promise<GenerateSetResult> {
  const { config, systemPrompt, userPrompt, signal, onProgress, fetchImpl } = params;

  let rawText = '';
  try {
    onProgress?.({ stage: 'requesting', message: `正在请求 ${config.model} 生成题组…` });
    rawText = await callLlmChat({
      config,
      systemPrompt,
      userPrompt,
      expectJson: true,
      signal,
      fetchImpl,
    });
  } catch (err) {
    const diag = diagnoseFetchException(err, config);
    return {
      ok: false,
      error: diag.message,
      details: diag.hint ? [diag.hint] : undefined,
    };
  }

  onProgress?.({ stage: 'validating', message: '正在执行结构与语义双层校验…' });
  const firstCheck = parseAndValidateAnyVocabSet(rawText, { source: 'byok' });
  if (firstCheck.ok) {
    onProgress?.({ stage: 'done', message: '校验通过！' });
    return {
      ok: true,
      data: firstCheck.data,
      warnings: firstCheck.warnings,
      repaired: false,
      rawText,
    };
  }

  // Automatic single repair retry
  onProgress?.({
    stage: 'repairing',
    message: `首次校验发现 ${firstCheck.errors.length} 处问题，正在自动回传模型修复 (1/1)…`,
  });

  const repairUserPrompt = [
    'Your previous JSON output failed strict LexiCraft v2 validation with these exact errors:',
    ...firstCheck.errors.map((e, i) => `${i + 1}. ${e}`),
    '',
    'Fix ALL of the above errors and return the COMPLETE, strictly valid JSON object only (no markdown, no explanation).',
    '',
    'Previous output to repair:',
    rawText.slice(0, 18000),
  ].join('\n');

  let repairedText = '';
  try {
    repairedText = await callLlmChat({
      config,
      systemPrompt,
      userPrompt: repairUserPrompt,
      expectJson: true,
      signal,
      fetchImpl,
    });
  } catch (err) {
    const diag = diagnoseFetchException(err, config);
    return {
      ok: false,
      error: `自动修复请求失败：${diag.message}`,
      details: firstCheck.errors,
      rawText,
    };
  }

  const secondCheck = parseAndValidateAnyVocabSet(repairedText, { source: 'byok' });
  if (secondCheck.ok) {
    onProgress?.({ stage: 'done', message: '自动修复后校验通过！' });
    return {
      ok: true,
      data: secondCheck.data,
      warnings: secondCheck.warnings,
      repaired: true,
      rawText: repairedText,
    };
  }

  return {
    ok: false,
    error: '模型连续两次输出未通过双层校验，可复制原始 JSON 到“手动导入”微调。',
    details: secondCheck.errors,
    rawText: repairedText,
  };
}

/**
 * Stage 1c lightweight LLM relation judge (~300 tokens) for Wordbook Batch Planner.
 */
export async function judgeWordRelationsWithLlm(
  config: LlmConfigSnapshot,
  words: string[],
  fetchImpl?: typeof fetch,
): Promise<WordRelationEdge[]> {
  if (words.length < 2) return [];
  const { system, user } = buildRelationJudgePrompt(words);
  const raw = await callLlmChat({
    config,
    systemPrompt: system,
    userPrompt: user,
    expectJson: true,
    maxTokensOverride: config.isReasoningModel
      ? Math.max(4096, config.maxOutputTokens || 8192)
      : 1024,
    fetchImpl,
  });

  const repaired = jsonrepair(stripThinkAndFences(raw));
  const parsed = JSON.parse(repaired) as {
    pairs?: {
      a?: string;
      b?: string;
      relation?: string;
      sharedSense?: string;
    }[];
  };

  if (!Array.isArray(parsed.pairs)) return [];
  const out: WordRelationEdge[] = [];
  for (const p of parsed.pairs) {
    if (!p.a || !p.b) continue;
    if (p.relation === 'near_synonym' || p.relation === 'opposite' || p.relation === 'unrelated') {
      out.push({
        a: p.a,
        b: p.b,
        relation: p.relation,
        source: 'llm',
        sharedSense: p.sharedSense || undefined,
      });
    }
  }
  return out;
}

/**
 * L3 contextual gloss inside WordPopover when BYOK is configured.
 */
export async function explainWordWithLlm(
  config: LlmConfigSnapshot,
  word: string,
  contextSentence?: string,
  fetchImpl?: typeof fetch,
): Promise<string> {
  const { system, user } = buildContextualGlossPrompt(word, contextSentence);
  return callLlmChat({
    config,
    systemPrompt: system,
    userPrompt: user,
    expectJson: false,
    maxTokensOverride: 512,
    fetchImpl,
  });
}

function clampConnotation(raw: unknown): ConnotationLevel {
  const num = Number(raw);
  if (num <= -2) return -2;
  if (num === -1) return -1;
  if (num === 1) return 1;
  if (num >= 2) return 2;
  return 0;
}

function formatIpaStrict(raw: unknown): string {
  const clean = String(raw ?? '').trim().replace(/^\/+|\/+$/g, '');
  return clean ? `/${clean}/` : '';
}

function stripThinkAndFences(raw: string): string {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
  const fenced = withoutThink.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const first = withoutThink.indexOf('{');
  const last = withoutThink.lastIndexOf('}');
  if (first !== -1 && last > first) {
    return withoutThink.slice(first, last + 1);
  }
  return withoutThink;
}

/**
 * On-demand structured standard word card generation (~500 tokens total for non-thinking models;
 * scales headroom automatically when thinking/reasoning mode is enabled),
 * validated & normalized for permanent IndexedDB caching and Wordbook saving.
 */
export async function generateStructuredWordCardWithLlm(
  config: LlmConfigSnapshot,
  word: string,
  contextSentence?: string,
  fetchImpl?: typeof fetch,
): Promise<CachedAiWordCard> {
  const { system, user } = buildStructuredWordCardPrompt(word, contextSentence);
  const raw = await callLlmChat({
    config,
    systemPrompt: system,
    userPrompt: user,
    expectJson: true,
    maxTokensOverride: config.isReasoningModel
      ? Math.max(4096, config.maxOutputTokens || 8192)
      : 1200,
    fetchImpl,
  });

  const cleaned = stripThinkAndFences(raw);
  const repaired = jsonrepair(cleaned);
  const parsed = JSON.parse(repaired) as Record<string, unknown>;

  const headword = String(parsed.word ?? word).trim() || word;
  const lemma = normalizeWordToken(headword) || normalizeWordToken(word) || word.toLowerCase();
  const zhGloss = String(parsed.zhGloss ?? '').trim();
  const enGloss = String(parsed.enGloss ?? '').trim();

  if (!zhGloss && !enGloss) {
    throw new Error('模型返回的词卡缺少释义字段，请重试。');
  }

  const collocations = Array.isArray(parsed.collocations)
    ? parsed.collocations
        .map((c) => String(c ?? '').trim())
        .filter((c) => c.length > 0)
        .slice(0, 4)
    : [];

  return {
    word: headword,
    lemma,
    ipa: formatIpaStrict(parsed.ipa),
    pos: String(parsed.pos ?? 'word').trim() || 'word',
    zhGloss,
    enGloss,
    connotationLevel: clampConnotation(parsed.connotationLevel),
    register: String(parsed.register ?? 'neutral').trim() || 'neutral',
    collocations,
    example: String(parsed.example ?? '').trim() || undefined,
    exampleZh: String(parsed.exampleZh ?? '').trim() || undefined,
    nuanceNote: String(parsed.nuanceNote ?? '').trim() || undefined,
    model: config.model || undefined,
    fetchedAt: new Date().toISOString(),
  };
}
