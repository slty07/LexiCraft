import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type LlmProviderId =
  | 'openai'
  | 'openai_reasoning'
  | 'gemini'
  | 'openrouter'
  | 'deepseek'
  | 'deepseek_r1'
  | 'siliconflow'
  | 'ollama'
  | 'custom';

export type LlmProtocol =
  | 'openai_compat'
  | 'gemini_native'
  | 'anthropic_native'
  | 'ollama_native';

export const LLM_PROTOCOL_META: Record<
  LlmProtocol,
  { label: string; defaultBaseUrl: string; modelPlaceholder: string; requiresKey: boolean }
> = {
  openai_compat: {
    label: 'OpenAI 兼容',
    defaultBaseUrl: 'https://api.openai.com/v1',
    modelPlaceholder: 'gpt-4.1-mini / deepseek-chat',
    requiresKey: true,
  },
  gemini_native: {
    label: 'Gemini 原生',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelPlaceholder: 'gemini-2.5-flash',
    requiresKey: true,
  },
  anthropic_native: {
    label: 'Anthropic 原生',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    modelPlaceholder: 'claude-sonnet-4-5',
    requiresKey: true,
  },
  ollama_native: {
    label: 'Ollama 本地',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    modelPlaceholder: 'qwen2.5:14b',
    requiresKey: false,
  },
};

export type JsonModePreference = 'auto' | 'json_object' | 'prompt_only';

export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high';

export const THINKING_LEVEL_META: Record<
  ThinkingLevel,
  {
    label: string;
    maxTokens: number;
    timeoutSeconds: number;
    geminiBudget: number;
    hint: string;
  }
> = {
  off: {
    label: '关闭',
    maxTokens: 8192,
    timeoutSeconds: 120,
    geminiBudget: 0,
    hint: '普通 / 快速模型 · 8k Token',
  },
  low: {
    label: '低',
    maxTokens: 12288,
    timeoutSeconds: 150,
    geminiBudget: 2048,
    hint: '轻度思考 · 预留 12k Token / 150s',
  },
  medium: {
    label: '中',
    maxTokens: 16384,
    timeoutSeconds: 180,
    geminiBudget: 8192,
    hint: '标准思考 · 预留 16k Token / 180s',
  },
  high: {
    label: '高',
    maxTokens: 24576,
    timeoutSeconds: 240,
    geminiBudget: 16384,
    hint: '深度思考 · 预留 24k Token / 240s',
  },
};

export interface LlmProviderPreset {
  id: LlmProviderId;
  name: string;
  protocol: LlmProtocol;
  defaultBaseUrl: string;
  defaultModel: string;
  defaultIsReasoning: boolean;
  defaultMaxTokens: number;
  defaultTimeoutSeconds: number;
  defaultJsonMode: JsonModePreference;
  browserCorsFriendly: boolean;
  note: string;
}

export const LLM_PROVIDER_PRESETS: Record<LlmProviderId, LlmProviderPreset> = {
  openai: {
    id: 'openai',
    name: 'OpenAI (GPT-4.1 / 4o)',
    protocol: 'openai_compat',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1-mini',
    defaultIsReasoning: false,
    defaultMaxTokens: 8192,
    defaultTimeoutSeconds: 90,
    defaultJsonMode: 'auto',
    browserCorsFriendly: true,
    note: '支持标准 JSON 输出；如遇网络受限可改用中转站或开启本地代理。',
  },
  openai_reasoning: {
    id: 'openai_reasoning',
    name: 'OpenAI 推理模型 (o3 / o4-mini)',
    protocol: 'openai_compat',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'o4-mini',
    defaultIsReasoning: true,
    defaultMaxTokens: 16384,
    defaultTimeoutSeconds: 180,
    defaultJsonMode: 'auto',
    browserCorsFriendly: true,
    note: '自动使用 max_completion_tokens 并预留 16k 输出与 180s 超时以容纳推理 token。',
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini (原生接口)',
    protocol: 'gemini_native',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    defaultIsReasoning: true,
    defaultMaxTokens: 16384,
    defaultTimeoutSeconds: 180,
    defaultJsonMode: 'auto',
    browserCorsFriendly: true,
    note: '浏览器原生支持 CORS，使用 responseMimeType: application/json；默认 16k 额度兼容 thinking。',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai_compat',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    defaultIsReasoning: false,
    defaultMaxTokens: 8192,
    defaultTimeoutSeconds: 120,
    defaultJsonMode: 'auto',
    browserCorsFriendly: true,
    note: '原生支持浏览器直连 CORS，可自由切换 Claude / Gemini / GPT / DeepSeek 等模型。',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek (Chat / V3)',
    protocol: 'openai_compat',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    defaultIsReasoning: false,
    defaultMaxTokens: 8192,
    defaultTimeoutSeconds: 120,
    defaultJsonMode: 'json_object',
    browserCorsFriendly: false,
    note: '国内访问稳定；若浏览器直连报 CORS，请开启下方“本地开发代理转发”。',
  },
  deepseek_r1: {
    id: 'deepseek_r1',
    name: 'DeepSeek Reasoner (R1)',
    protocol: 'openai_compat',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-reasoner',
    defaultIsReasoning: true,
    defaultMaxTokens: 16384,
    defaultTimeoutSeconds: 180,
    defaultJsonMode: 'prompt_only',
    browserCorsFriendly: false,
    note: 'R1 思考耗时长且部分端点不支持 response_format，默认 16k / 180s + 纯 Prompt JSON。',
  },
  siliconflow: {
    id: 'siliconflow',
    name: 'SiliconFlow (硅基流动)',
    protocol: 'openai_compat',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-32B-Instruct',
    defaultIsReasoning: false,
    defaultMaxTokens: 8192,
    defaultTimeoutSeconds: 120,
    defaultJsonMode: 'json_object',
    browserCorsFriendly: true,
    note: '推荐选择 32B 以上模型以保证 22 分制复杂 v2 JSON 一次性通过双层校验。',
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (本地模型)',
    protocol: 'ollama_native',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen2.5:14b',
    defaultIsReasoning: false,
    defaultMaxTokens: 8192,
    defaultTimeoutSeconds: 180,
    defaultJsonMode: 'auto',
    browserCorsFriendly: false,
    note: '需 ≥14B 参数模型才易稳定通过 v2 校验；直连需设置 OLLAMA_ORIGINS=*，或直接开本地开发代理。',
  },
  custom: {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    protocol: 'openai_compat',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: '',
    defaultIsReasoning: false,
    defaultMaxTokens: 8192,
    defaultTimeoutSeconds: 120,
    defaultJsonMode: 'auto',
    browserCorsFriendly: false,
    note: '兼容任意 /chat/completions 中转站或自建网关。',
  },
};

export interface LlmConfigSnapshot {
  providerId: LlmProviderId;
  protocol?: LlmProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  isReasoningModel: boolean;
  thinkingLevel?: ThinkingLevel;
  maxOutputTokens: number;
  timeoutSeconds: number;
  useLocalProxy: boolean;
  jsonMode: JsonModePreference;
}

const SESSION_KEY_STORAGE = 'lexicraft-api-key-session-v1';
const LOCAL_KEY_STORAGE = 'lexicraft-api-key-local-v1';

function readInitialApiKey(): { apiKey: string; persisted: boolean } {
  if (typeof window === 'undefined') return { apiKey: '', persisted: false };
  try {
    const localKey = window.localStorage.getItem(LOCAL_KEY_STORAGE);
    if (localKey) return { apiKey: localKey, persisted: true };
    const sessionKey = window.sessionStorage.getItem(SESSION_KEY_STORAGE);
    return { apiKey: sessionKey ?? '', persisted: false };
  } catch {
    return { apiKey: '', persisted: false };
  }
}

function writeApiKeyStorage(apiKey: string, persistInLocal: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (persistInLocal) {
      if (apiKey) {
        window.localStorage.setItem(LOCAL_KEY_STORAGE, apiKey);
      } else {
        window.localStorage.removeItem(LOCAL_KEY_STORAGE);
      }
      window.sessionStorage.removeItem(SESSION_KEY_STORAGE);
    } else {
      window.localStorage.removeItem(LOCAL_KEY_STORAGE);
      if (apiKey) {
        window.sessionStorage.setItem(SESSION_KEY_STORAGE, apiKey);
      } else {
        window.sessionStorage.removeItem(SESSION_KEY_STORAGE);
      }
    }
  } catch {
    // Ignore storage privacy restrictions
  }
}

interface SecretStoreState {
  providerId: LlmProviderId;
  protocol: LlmProtocol;
  baseUrl: string;
  model: string;
  isReasoningModel: boolean;
  thinkingLevel: ThinkingLevel;
  maxOutputTokens: number;
  timeoutSeconds: number;
  useLocalProxy: boolean;
  jsonMode: JsonModePreference;

  // Key storage (default sessionStorage; localStorage opt-in)
  apiKey: string;
  persistKeyInLocalStorage: boolean;

  // Editable prompt overrides (empty = use built-in default)
  customSystemPrompt: string;
  customUserPromptExtra: string;

  setProtocol: (protocol: LlmProtocol) => void;
  setThinkingLevel: (level: ThinkingLevel) => void;
  applyProviderPreset: (providerId: LlmProviderId) => void;
  updateConfig: (patch: Partial<Omit<LlmConfigSnapshot, 'apiKey'>>) => void;
  setApiKey: (key: string) => void;
  setPersistKeyInLocalStorage: (persistLocal: boolean) => void;
  clearApiKey: () => void;
  setCustomSystemPrompt: (text: string) => void;
  setCustomUserPromptExtra: (text: string) => void;
  resetCustomPrompts: () => void;
  getSnapshot: () => LlmConfigSnapshot;
}

const initKey = readInitialApiKey();

export const useSecretStore = create<SecretStoreState>()(
  persist(
    (set, get) => ({
      providerId: 'gemini',
      protocol: 'gemini_native',
      baseUrl: LLM_PROVIDER_PRESETS.gemini.defaultBaseUrl,
      model: LLM_PROVIDER_PRESETS.gemini.defaultModel,
      isReasoningModel: LLM_PROVIDER_PRESETS.gemini.defaultIsReasoning,
      thinkingLevel: LLM_PROVIDER_PRESETS.gemini.defaultIsReasoning ? 'medium' : 'off',
      maxOutputTokens: LLM_PROVIDER_PRESETS.gemini.defaultMaxTokens,
      timeoutSeconds: LLM_PROVIDER_PRESETS.gemini.defaultTimeoutSeconds,
      useLocalProxy: false,
      jsonMode: LLM_PROVIDER_PRESETS.gemini.defaultJsonMode,

      apiKey: initKey.apiKey,
      persistKeyInLocalStorage: initKey.persisted,

      customSystemPrompt: '',
      customUserPromptExtra: '',

      setProtocol: (protocol) => {
        const cur = get();
        const knownDefaults = new Set(
          Object.values(LLM_PROTOCOL_META).map((m) => m.defaultBaseUrl),
        );
        const shouldSwapUrl = !cur.baseUrl.trim() || knownDefaults.has(cur.baseUrl.trim());
        const nextProviderId: LlmProviderId =
          protocol === 'gemini_native'
            ? 'gemini'
            : protocol === 'ollama_native'
              ? 'ollama'
              : 'custom';
        set({
          protocol,
          providerId: nextProviderId,
          ...(shouldSwapUrl ? { baseUrl: LLM_PROTOCOL_META[protocol].defaultBaseUrl } : {}),
        });
      },

      setThinkingLevel: (level) => {
        const meta = THINKING_LEVEL_META[level];
        set({
          thinkingLevel: level,
          isReasoningModel: level !== 'off',
          maxOutputTokens: meta.maxTokens,
          timeoutSeconds: meta.timeoutSeconds,
        });
      },

      applyProviderPreset: (providerId) => {
        const preset = LLM_PROVIDER_PRESETS[providerId];
        set({
          providerId,
          protocol: preset.protocol,
          baseUrl: preset.defaultBaseUrl,
          model: preset.defaultModel,
          isReasoningModel: preset.defaultIsReasoning,
          thinkingLevel: preset.defaultIsReasoning ? 'medium' : 'off',
          maxOutputTokens: preset.defaultMaxTokens,
          timeoutSeconds: preset.defaultTimeoutSeconds,
          jsonMode: preset.defaultJsonMode,
          useLocalProxy: !preset.browserCorsFriendly,
        });
      },

      updateConfig: (patch) => set(patch),

      setApiKey: (apiKey) => {
        writeApiKeyStorage(apiKey, get().persistKeyInLocalStorage);
        set({ apiKey });
      },

      setPersistKeyInLocalStorage: (persistLocal) => {
        writeApiKeyStorage(get().apiKey, persistLocal);
        set({ persistKeyInLocalStorage: persistLocal });
      },

      clearApiKey: () => {
        writeApiKeyStorage('', false);
        set({ apiKey: '', persistKeyInLocalStorage: false });
      },

      setCustomSystemPrompt: (customSystemPrompt) => set({ customSystemPrompt }),
      setCustomUserPromptExtra: (customUserPromptExtra) => set({ customUserPromptExtra }),
      resetCustomPrompts: () => set({ customSystemPrompt: '', customUserPromptExtra: '' }),

      getSnapshot: () => {
        const s = get();
        return {
          providerId: s.providerId,
          protocol: s.protocol ?? LLM_PROVIDER_PRESETS[s.providerId]?.protocol ?? 'openai_compat',
          baseUrl: s.baseUrl.trim(),
          model: s.model.trim(),
          apiKey: s.apiKey.trim(),
          isReasoningModel: s.isReasoningModel,
          thinkingLevel: s.thinkingLevel ?? (s.isReasoningModel ? 'medium' : 'off'),
          maxOutputTokens: s.maxOutputTokens,
          timeoutSeconds: s.timeoutSeconds,
          useLocalProxy: s.useLocalProxy,
          jsonMode: s.jsonMode,
        };
      },
    }),
    {
      name: 'lexicraft-llm-prefs-v1',
      version: 3,
      migrate: (persistedState: unknown) => {
        const st = (persistedState ?? {}) as Partial<SecretStoreState>;
        const pid = st.providerId ?? 'gemini';
        return {
          ...st,
          protocol: st.protocol ?? LLM_PROVIDER_PRESETS[pid]?.protocol ?? 'openai_compat',
          thinkingLevel: st.thinkingLevel ?? (st.isReasoningModel ? 'medium' : 'off'),
        };
      },
      // Explicitly EXCLUDE apiKey from Zustand's localStorage persistence!
      partialize: (s) => ({
        providerId: s.providerId,
        protocol: s.protocol,
        baseUrl: s.baseUrl,
        model: s.model,
        isReasoningModel: s.isReasoningModel,
        thinkingLevel: s.thinkingLevel,
        maxOutputTokens: s.maxOutputTokens,
        timeoutSeconds: s.timeoutSeconds,
        useLocalProxy: s.useLocalProxy,
        jsonMode: s.jsonMode,
        persistKeyInLocalStorage: s.persistKeyInLocalStorage,
        customSystemPrompt: s.customSystemPrompt,
        customUserPromptExtra: s.customUserPromptExtra,
      }),
    },
  ),
);
