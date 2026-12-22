import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson,
  Loader2,
  PlugZap,
  RotateCcw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BAND_DISPLAY_META, type DifficultyBand } from '@/schemas/vocabSet';
import {
  LLM_PROTOCOL_META,
  THINKING_LEVEL_META,
  useSecretStore,
  type JsonModePreference,
  type LlmProtocol,
  type ThinkingLevel,
} from '@/store/useSecretStore';
import { useAppStore } from '@/store/useAppStore';
import {
  DEFAULT_NUANCE_SYSTEM_PROMPT,
  DEFAULT_STANDARD_SYSTEM_PROMPT,
  buildNuanceFocusUserPrompt,
  buildStandardSetUserPrompt,
} from '@/lib/prompts';
import {
  generateVocabSetWithRepair,
  testLlmConnection,
  type ConnectionTestResult,
  type GenerateSetProgress,
} from '@/lib/llmClient';
import { generateStandardSetStitched } from '@/lib/stitchedGenerator';
import { parseAndValidateAnyVocabSet } from '@/lib/validator';
import {
  getMasteredExcludeWords,
  pickAutoDueWordsForPrompt,
  rebuildFsrsCardsFromLog,
} from '@/lib/fsrsEngine';
import type { PlannedPracticeBatch } from '@/lib/practicePlanner';

export interface ApiPromptInitialDraft {
  tab?: 'config' | 'generate' | 'import' | 'backup';
  band?: DifficultyBand;
  template?: 'standard' | 'nuance';
  customWords?: string[];
  sharedSense?: string;
  batchId?: string;
}

interface ApiPromptModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDraft?: ApiPromptInitialDraft | null;
  onSetCreated: (setId: string) => void;
}

const PROTOCOLS: LlmProtocol[] = [
  'openai_compat',
  'gemini_native',
  'anthropic_native',
  'ollama_native',
];

export function ApiPromptModal({
  open,
  onOpenChange,
  initialDraft,
  onSetCreated,
}: ApiPromptModalProps) {
  const secret = useSecretStore();
  const currentBand = useAppStore((s) => s.currentBand);
  const attemptLog = useAppStore((s) => s.attemptLog);
  const addCustomSet = useAppStore((s) => s.addCustomSet);
  const removePracticeBatch = useAppStore((s) => s.removePracticeBatch);
  const exportBackupData = useAppStore((s) => s.exportBackupData);
  const importBackupData = useAppStore((s) => s.importBackupData);
  const resetAllLocalData = useAppStore((s) => s.resetAllLocalData);

  const fsrsRecords = useMemo(() => rebuildFsrsCardsFromLog(attemptLog), [attemptLog]);
  const autoDueWords = useMemo(
    () => pickAutoDueWordsForPrompt(fsrsRecords, new Date(), 2),
    [fsrsRecords],
  );
  const masteredExcludeWords = useMemo(
    () => getMasteredExcludeWords(fsrsRecords, 150),
    [fsrsRecords],
  );

  const [activeTab, setActiveTab] = useState<'generate' | 'config' | 'import' | 'backup'>('generate');
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Test connection state
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  // Generator state
  const [genTemplate, setGenTemplate] = useState<'standard' | 'nuance'>('standard');
  const [genBand, setGenBand] = useState<DifficultyBand>(currentBand);
  const [genTopic, setGenTopic] = useState('');
  const [genCustomWordsText, setGenCustomWordsText] = useState('');
  const [genSharedSense, setGenSharedSense] = useState('');
  const [genBatchId, setGenBatchId] = useState<string | null>(null);
  const [includeFsrsMemory, setIncludeFsrsMemory] = useState(true);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState<GenerateSetProgress | null>(null);
  const [genError, setGenError] = useState<{ message: string; details?: string[] } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Manual JSON import state
  const [manualJson, setManualJson] = useState('');
  const [importError, setImportError] = useState<string[] | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [copiedRepair, setCopiedRepair] = useState(false);

  // Backup state
  const [backupStatus, setBackupStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setGenError(null);
    setImportError(null);
    setImportSuccess(null);
    setBackupStatus(null);
    setConfirmReset(false);

    if (initialDraft) {
      if (initialDraft.tab) setActiveTab(initialDraft.tab);
      setGenBand(initialDraft.band ?? currentBand);
      setGenTemplate(initialDraft.template ?? 'standard');
      setGenCustomWordsText((initialDraft.customWords ?? []).join(', '));
      setGenSharedSense(initialDraft.sharedSense ?? '');
      setGenBatchId(initialDraft.batchId ?? null);
    } else {
      setGenBand(currentBand);
    }
  }, [open, initialDraft, currentBand]);

  const parsedCustomWords = genCustomWordsText
    .split(/[,，\n\s]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const effectiveSystemPrompt =
    genTemplate === 'nuance'
      ? DEFAULT_NUANCE_SYSTEM_PROMPT
      : secret.customSystemPrompt.trim() || DEFAULT_STANDARD_SYSTEM_PROMPT;

  const effectiveUserPrompt =
    genTemplate === 'nuance'
      ? buildNuanceFocusUserPrompt({
          band: genBand,
          words: parsedCustomWords.slice(0, 4),
          sharedSense: genSharedSense,
          topic: genTopic,
        })
      : buildStandardSetUserPrompt({
          band: genBand,
          topic: genTopic,
          customWords: parsedCustomWords.slice(0, 5),
          reviewWords:
            includeFsrsMemory && parsedCustomWords.length === 0 ? autoDueWords : [],
          excludeWords: includeFsrsMemory ? masteredExcludeWords : [],
          extraInstructions: secret.customUserPromptExtra,
        });

  const protocolMeta = LLM_PROTOCOL_META[secret.protocol] ?? LLM_PROTOCOL_META.openai_compat;
  const apiReady =
    Boolean(secret.baseUrl.trim()) &&
    Boolean(secret.model.trim()) &&
    (!protocolMeta.requiresKey || Boolean(secret.apiKey.trim()));

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testLlmConnection(secret.getSnapshot());
    setTestResult(res);
    setTesting(false);
  };

  const handleCopyFullPrompt = async () => {
    const combined = `[SYSTEM PROMPT]\n${effectiveSystemPrompt}\n\n[USER PROMPT]\n${effectiveUserPrompt}`;
    try {
      await navigator.clipboard.writeText(combined);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleGenerate = async () => {
    if (genTemplate === 'nuance' && parsedCustomWords.length < 2) {
      setGenError({ message: '近义专练至少输入 2 个单词。' });
      return;
    }

    setGenerating(true);
    setGenError(null);
    setGenProgress({ stage: 'requesting', message: '请求中…' });
    const controller = new AbortController();
    abortRef.current = controller;

    const useStitchedPipeline =
      genTemplate === 'standard' && !secret.customSystemPrompt.trim();

    const res = useStitchedPipeline
      ? await generateStandardSetStitched({
          config: secret.getSnapshot(),
          promptOptions: {
            band: genBand,
            topic: genTopic,
            customWords: parsedCustomWords.slice(0, 5),
            reviewWords:
              includeFsrsMemory && parsedCustomWords.length === 0 ? autoDueWords : [],
            excludeWords: includeFsrsMemory ? masteredExcludeWords : [],
            extraInstructions: secret.customUserPromptExtra,
          },
          signal: controller.signal,
          onProgress: (p) => setGenProgress(p),
        })
      : await generateVocabSetWithRepair({
          config: secret.getSnapshot(),
          systemPrompt: effectiveSystemPrompt,
          userPrompt: effectiveUserPrompt,
          signal: controller.signal,
          onProgress: (p) => setGenProgress(p),
        });

    setGenerating(false);
    abortRef.current = null;

    if (res.ok) {
      await addCustomSet(res.data);
      if (genBatchId) {
        removePracticeBatch(genBatchId);
      }
      onSetCreated(res.data.id);
      onOpenChange(false);
    } else {
      setGenError({ message: res.error, details: res.details });
      if (res.rawText) {
        setManualJson(res.rawText);
      }
    }
  };

  const handleCancelGenerate = () => {
    abortRef.current?.abort();
  };

  const handleCopyRepairPrompt = async () => {
    if (!importError || importError.length === 0) return;
    const summaryErrors = importError
      .slice(0, 20)
      .map((e, i) => `${i + 1}. ${e}`)
      .join('\n');
    const msg = `你刚才输出的 JSON 有 ${importError.length} 处校验未通过，请严格修复以下问题并重新输出完整、纯净的 JSON（不要省略任何数组元素或字段，不要输出解释）：\n${summaryErrors}${
      importError.length > 20 ? `\n...（其余 ${importError.length - 20} 处同类字段问题请一并补齐）` : ''
    }`;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedRepair(true);
      setTimeout(() => setCopiedRepair(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleManualImport = async () => {
    setImportError(null);
    setImportSuccess(null);
    if (!manualJson.trim()) {
      setImportError(['请先粘贴 JSON。']);
      return;
    }
    const res = parseAndValidateAnyVocabSet(manualJson, { source: 'imported' });
    if (!res.ok) {
      setImportError(res.errors);
      return;
    }
    await addCustomSet(res.data);
    if (genBatchId) {
      removePracticeBatch(genBatchId);
    }
    setImportSuccess(`已导入「${res.data.meta.title}」`);
    onSetCreated(res.data.id);
    setTimeout(() => onOpenChange(false), 400);
  };

  const handleExportBackup = () => {
    const data = exportBackupData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lexicraft-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatus({
      ok: true,
      msg: `已导出 ${data.customSets.length} 组 · ${data.wordbook.length} 生词 · ${data.attemptLog.length} 日志`,
    });
  };

  const handleImportBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await importBackupData(text);
    setBackupStatus(res.ok ? { ok: true, msg: res.summary } : { ok: false, msg: res.error });
    e.target.value = '';
  };

  const handleConfirmResetLocalData = async () => {
    await resetAllLocalData();
    setConfirmReset(false);
    setBackupStatus({ ok: true, msg: '本地数据已清空（API Key 已保留）' });
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-40 flex max-h-[90dvh] w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border outline-none"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--ink-primary)',
          }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between border-b px-4 sm:px-6 py-3.5"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              <Dialog.Title className="font-editorial text-lg font-semibold">
                AI 出题
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="关闭窗口"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <Tabs.Root
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as typeof activeTab)}
            className="flex flex-1 flex-col min-h-0"
          >
            <Tabs.List
              className="flex gap-1 overflow-x-auto border-b px-4 sm:px-6 pt-1.5"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
            >
              {[
                { id: 'generate', label: '生成', icon: Sparkles },
                { id: 'config', label: '接口', icon: Settings2 },
                { id: 'import', label: '导入 JSON', icon: FileJson },
                { id: 'backup', label: '备份', icon: Download },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <Tabs.Trigger
                    key={t.id}
                    value={t.id}
                    className="inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors cursor-pointer data-[state=active]:border-[var(--ink-primary)] data-[state=inactive]:border-transparent"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t.label}</span>
                  </Tabs.Trigger>
                );
              })}
            </Tabs.List>

            {/* TAB 1: GENERATE (Minimal, zero prose) */}
            <Tabs.Content value="generate" className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    模板
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['standard', 'nuance'] as const).map((tpl) => {
                      const active = genTemplate === tpl;
                      return (
                        <button
                          key={tpl}
                          type="button"
                          onClick={() => setGenTemplate(tpl)}
                          className="rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer"
                          style={{
                            borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                            backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-paper)',
                            color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                          }}
                        >
                          {tpl === 'standard' ? '标准 4 阶' : '近义专练'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="gen-band-select"
                    className="text-xs font-medium"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    难度
                  </label>
                  <select
                    id="gen-band-select"
                    value={genBand}
                    onChange={(e) => setGenBand(e.target.value as DifficultyBand)}
                    className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {(['band1', 'band2', 'band3', 'band4'] as DifficultyBand[]).map((b) => (
                      <option key={b} value={b}>
                        {BAND_DISPLAY_META[b].shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="gen-topic"
                    className="text-xs font-medium"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    主题
                  </label>
                  <input
                    id="gen-topic"
                    type="text"
                    value={genTopic}
                    onChange={(e) => setGenTopic(e.target.value)}
                    placeholder="可选，如 AI / 经济 / 气候"
                    className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="gen-custom-words"
                    className="text-xs font-medium"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    {genTemplate === 'nuance' ? '近义词 (2–4 词)' : '指定词'}
                  </label>
                  <input
                    id="gen-custom-words"
                    type="text"
                    value={genCustomWordsText}
                    onChange={(e) => setGenCustomWordsText(e.target.value)}
                    placeholder={
                      genTemplate === 'nuance' ? 'cursory, perfunctory' : '可选，最多 5 词，逗号分隔'
                    }
                    className="w-full rounded-lg border px-3 py-2 font-editorial text-sm outline-none"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              {/* Compact FSRS toggle */}
              {genTemplate === 'standard' && (
                <label
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-paper)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={includeFsrsMemory}
                      onChange={(e) => setIncludeFsrsMemory(e.target.checked)}
                    />
                    <span>自动混入到期词</span>
                  </span>
                  <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {parsedCustomWords.length > 0
                      ? `排除 ${masteredExcludeWords.length}`
                      : `${autoDueWords.length > 0 ? autoDueWords.join(', ') : '0 到期'} · 排除 ${masteredExcludeWords.length}`}
                  </span>
                </label>
              )}

              {/* Compact Prompt Accordion + Copy */}
              <div
                className="rounded-lg border overflow-hidden"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div
                  className="flex items-center justify-between px-3 py-2 text-xs"
                  style={{ backgroundColor: 'var(--bg-paper)' }}
                >
                  <button
                    type="button"
                    onClick={() => setShowPromptEditor((v) => !v)}
                    className="inline-flex items-center gap-1 font-medium cursor-pointer"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    {showPromptEditor ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <span>Prompt</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyFullPrompt}
                    className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedPrompt ? '已复制' : '复制 Prompt'}</span>
                  </button>
                </div>

                {showPromptEditor && (
                  <div
                    className="space-y-3 border-t p-3.5"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
                  >
                    {genTemplate === 'standard' && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                            System
                          </label>
                          <button
                            type="button"
                            onClick={secret.resetCustomPrompts}
                            className="inline-flex items-center gap-1 text-[11px] hover:opacity-75 cursor-pointer"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>恢复默认</span>
                          </button>
                        </div>
                        <textarea
                          rows={5}
                          value={secret.customSystemPrompt || DEFAULT_STANDARD_SYSTEM_PROMPT}
                          onChange={(e) => secret.setCustomSystemPrompt(e.target.value)}
                          className="w-full rounded-lg border p-2.5 font-mono-code text-[11px] leading-relaxed outline-none"
                          style={{
                            borderColor: 'var(--border-hairline)',
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--ink-primary)',
                          }}
                        />
                      </div>
                    )}
                    <div className="space-y-1">
                      <label className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        附加指令
                      </label>
                      <input
                        type="text"
                        value={secret.customUserPromptExtra}
                        onChange={(e) => secret.setCustomUserPromptExtra(e.target.value)}
                        placeholder="如：解析附词根词缀；偏向金融语境"
                        className="w-full rounded-lg border px-3 py-1.5 text-xs outline-none"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--ink-primary)',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Progress / Error */}
              {generating && genProgress && (
                <div
                  className="flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{genProgress.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelGenerate}
                    className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] cursor-pointer"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    <Square className="h-2.5 w-2.5" />
                    <span>取消</span>
                  </button>
                </div>
              )}

              {genError && (
                <div
                  className="rounded-lg border p-3.5 space-y-1.5 text-xs"
                  style={{
                    borderColor: 'var(--grade-wrong-border)',
                    backgroundColor: 'var(--grade-wrong-bg)',
                  }}
                >
                  <div className="font-semibold" style={{ color: 'var(--grade-wrong)' }}>
                    {genError.message}
                  </div>
                  {genError.details && genError.details.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5" style={{ color: 'var(--ink-primary)' }}>
                      {genError.details.slice(0, 5).map((d, idx) => (
                        <li key={idx}>{d}</li>
                      ))}
                    </ul>
                  )}
                  {manualJson && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('import')}
                      className="underline font-medium cursor-pointer"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      查看原始 JSON →
                    </button>
                  )}
                </div>
              )}

              {/* Clean Footer Action Row */}
              <div
                className="flex items-center justify-between gap-3 border-t pt-4"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab('config')}
                  className="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors hover:opacity-85 cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-paper)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: apiReady ? 'var(--grade-correct)' : 'var(--grade-near)',
                    }}
                  />
                  <span className="font-mono-code text-[11px]">
                    {apiReady ? secret.model : '配置接口 →'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={generating}
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>{generating ? '生成中…' : '生成题组'}</span>
                </button>
              </div>
            </Tabs.Content>

            {/* TAB 2: CONFIG (Protocol + Base URL + Model + API Key + Remember + Test + Collapsed Advanced) */}
            <Tabs.Content value="config" className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {/* Protocol Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  协议形式
                </label>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {PROTOCOLS.map((proto) => {
                    const active = secret.protocol === proto;
                    return (
                      <button
                        key={proto}
                        type="button"
                        onClick={() => secret.setProtocol(proto)}
                        className="rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer"
                        style={{
                          borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                          backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-paper)',
                          color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                        }}
                      >
                        {LLM_PROTOCOL_META[proto].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Base URL & Model Name */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="cfg-baseurl" className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    Base URL
                  </label>
                  <input
                    id="cfg-baseurl"
                    type="text"
                    value={secret.baseUrl}
                    onChange={(e) => secret.updateConfig({ baseUrl: e.target.value })}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={protocolMeta.defaultBaseUrl}
                    className="w-full rounded-lg border px-3 py-2 font-mono-code text-base sm:text-xs outline-none"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="cfg-model" className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    Model Name
                  </label>
                  <input
                    id="cfg-model"
                    type="text"
                    value={secret.model}
                    onChange={(e) => secret.updateConfig({ model: e.target.value })}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={protocolMeta.modelPlaceholder}
                    className="w-full rounded-lg border px-3 py-2 font-mono-code text-base sm:text-xs outline-none"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              {/* API Key & Remember */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="cfg-apikey" className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    API Key{!protocolMeta.requiresKey ? '（可选）' : ''}
                  </label>
                  {secret.apiKey && (
                    <button
                      type="button"
                      onClick={secret.clearApiKey}
                      className="text-[11px] underline cursor-pointer"
                      style={{ color: 'var(--grade-wrong)' }}
                    >
                      清除
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    id="cfg-apikey"
                    type={showKey ? 'text' : 'password'}
                    value={secret.apiKey}
                    onChange={(e) => secret.setApiKey(e.target.value)}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="仅保存在你的浏览器本地，绝不经过第三方服务器"
                    className="min-w-0 flex-1 rounded-lg border px-3 py-2 font-mono-code text-base sm:text-xs outline-none"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="rounded-lg border px-3 py-2 cursor-pointer"
                    style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-secondary)' }}
                    aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={secret.persistKeyInLocalStorage}
                    onChange={(e) => secret.setPersistKeyInLocalStorage(e.target.checked)}
                  />
                  <span style={{ color: 'var(--ink-secondary)' }}>
                    本机记住密钥（默认仅当前标签页有效）
                  </span>
                </label>
              </div>

              {/* Thinking / Reasoning Level (Non-Advanced) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    思考等级
                  </label>
                  <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {THINKING_LEVEL_META[secret.thinkingLevel ?? 'off'].hint}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['off', 'low', 'medium', 'high'] as ThinkingLevel[]).map((lvl) => {
                    const active = (secret.thinkingLevel ?? 'off') === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => secret.setThinkingLevel(lvl)}
                        className="rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer"
                        style={{
                          borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                          backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-paper)',
                          color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                        }}
                      >
                        {THINKING_LEVEL_META[lvl].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Test Connection + Collapsed Advanced Toggle */}
              <div
                className="flex items-center justify-between gap-3 border-t pt-4"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTestConnection}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                  <span>{testing ? '测试中…' : '测试连接'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs cursor-pointer"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  {showAdvanced ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <span>高级</span>
                </button>
              </div>

              {/* Collapsed Advanced Settings (Tokens / Timeout / JSON / Reasoning / Local Proxy) */}
              {showAdvanced && (
                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label htmlFor="cfg-tokens" className="text-[11px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
                        最大 Tokens
                      </label>
                      <input
                        id="cfg-tokens"
                        type="number"
                        min={1024}
                        max={65536}
                        step={1024}
                        value={secret.maxOutputTokens}
                        onChange={(e) =>
                          secret.updateConfig({ maxOutputTokens: Number(e.target.value) || 8192 })
                        }
                        className="w-full rounded-lg border px-2.5 py-1.5 font-mono-code text-xs outline-none"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="cfg-timeout" className="text-[11px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
                        超时 (s)
                      </label>
                      <input
                        id="cfg-timeout"
                        type="number"
                        min={20}
                        max={300}
                        step={10}
                        value={secret.timeoutSeconds}
                        onChange={(e) =>
                          secret.updateConfig({ timeoutSeconds: Number(e.target.value) || 120 })
                        }
                        className="w-full rounded-lg border px-2.5 py-1.5 font-mono-code text-xs outline-none"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="cfg-jsonmode" className="text-[11px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
                        JSON 模式
                      </label>
                      <select
                        id="cfg-jsonmode"
                        value={secret.jsonMode}
                        onChange={(e) =>
                          secret.updateConfig({ jsonMode: e.target.value as JsonModePreference })
                        }
                        className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        <option value="auto">自动</option>
                        <option value="json_object">json_object</option>
                        <option value="prompt_only">纯 Prompt</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={secret.useLocalProxy}
                        onChange={(e) => secret.updateConfig({ useLocalProxy: e.target.checked })}
                      />
                      <span>本地开发代理 (CORS)</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Connection Test Output */}
              {testResult && (
                <div
                  className="flex items-start gap-2.5 rounded-xl border p-3.5 text-xs"
                  style={{
                    borderColor: testResult.ok
                      ? 'var(--grade-correct-border)'
                      : 'var(--grade-wrong-border)',
                    backgroundColor: testResult.ok
                      ? 'var(--grade-correct-bg)'
                      : 'var(--grade-wrong-bg)',
                  }}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--grade-correct)' }} />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--grade-wrong)' }} />
                  )}
                  <div className="space-y-1">
                    <div className="font-semibold">{testResult.message}</div>
                    {testResult.hint && (
                      <p style={{ color: 'var(--ink-secondary)' }}>{testResult.hint}</p>
                    )}
                    {testResult.isCorsLikely && !secret.useLocalProxy && (
                      <button
                        type="button"
                        onClick={() => {
                          secret.updateConfig({ useLocalProxy: true });
                          setShowAdvanced(true);
                        }}
                        className="underline font-medium cursor-pointer"
                        style={{ color: 'var(--ink-primary)' }}
                      >
                        开启本地代理 →
                      </button>
                    )}
                  </div>
                </div>
              )}
            </Tabs.Content>

            {/* TAB 3: MANUAL JSON IMPORT (Zero prose) */}
            <Tabs.Content value="import" className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <textarea
                rows={12}
                value={manualJson}
                onChange={(e) => setManualJson(e.target.value)}
                placeholder='{ "kind": "standard", "meta": { ... } }'
                className="w-full rounded-xl border p-3.5 font-mono-code text-xs leading-relaxed outline-none"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-paper)',
                  color: 'var(--ink-primary)',
                }}
              />

              {importError && (
                <div
                  className="rounded-lg border p-3.5 text-xs space-y-2"
                  style={{
                    borderColor: 'var(--grade-wrong-border)',
                    backgroundColor: 'var(--grade-wrong-bg)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--grade-wrong)' }}>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>校验未通过（{importError.length} 处）</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyRepairPrompt}
                      className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer"
                      style={{
                        borderColor: 'var(--grade-wrong-border)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {copiedRepair ? (
                        <Check className="h-3 w-3" style={{ color: 'var(--grade-correct)' }} />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedRepair ? '已复制修复指令' : '复制修复指令发回 AI'}</span>
                    </button>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5" style={{ color: 'var(--ink-primary)' }}>
                    {importError.slice(0, 6).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {importSuccess && (
                <div
                  className="rounded-lg border px-3.5 py-2.5 text-xs font-medium"
                  style={{
                    borderColor: 'var(--grade-correct-border)',
                    backgroundColor: 'var(--grade-correct-bg)',
                    color: 'var(--grade-correct)',
                  }}
                >
                  {importSuccess}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleManualImport}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2 text-sm font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  <FileJson className="h-4 w-4" />
                  <span>校验并导入</span>
                </button>
              </div>
            </Tabs.Content>

            {/* TAB 4: BACKUP (Zero prose) */}
            <Tabs.Content value="backup" className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div
                  className="flex flex-col justify-between gap-4 rounded-xl border p-4"
                  style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">导出备份</span>
                    <span
                      className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}
                    >
                      不含密钥
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--ink-primary)',
                      color: 'var(--ink-inverse)',
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>下载 JSON</span>
                  </button>
                </div>

                <div
                  className="flex flex-col justify-between gap-4 rounded-xl border p-4"
                  style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">恢复备份</span>
                    <span
                      className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}
                    >
                      增量合并
                    </span>
                  </div>
                  <label
                    className="inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-xs font-medium cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-surface)',
                    }}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>选择 JSON</span>
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportBackupFile}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Two-step Local DB Reset */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">重置本地数据</span>
                  <span
                    className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}
                  >
                    保留 API Key
                  </span>
                </div>

                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer"
                    style={{
                      borderColor: 'var(--grade-wrong-border)',
                      color: 'var(--grade-wrong)',
                      backgroundColor: 'var(--bg-surface)',
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>清空本地数据</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="rounded-lg border px-3 py-1.5 text-xs cursor-pointer"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmResetLocalData}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--grade-wrong)',
                        color: '#FFFFFF',
                      }}
                    >
                      确认清空
                    </button>
                  </div>
                )}
              </div>

              {backupStatus && (
                <div
                  className="rounded-lg border px-3.5 py-2.5 text-xs font-medium"
                  style={{
                    borderColor: backupStatus.ok
                      ? 'var(--grade-correct-border)'
                      : 'var(--grade-wrong-border)',
                    backgroundColor: backupStatus.ok
                      ? 'var(--grade-correct-bg)'
                      : 'var(--grade-wrong-bg)',
                    color: backupStatus.ok ? 'var(--grade-correct)' : 'var(--grade-wrong)',
                  }}
                >
                  {backupStatus.msg}
                </div>
              )}
            </Tabs.Content>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Helper to convert a PlannedPracticeBatch into an ApiPromptInitialDraft.
 */
export function batchToGeneratorDraft(
  batch: PlannedPracticeBatch,
  band: DifficultyBand,
): ApiPromptInitialDraft {
  return {
    tab: 'generate',
    band,
    template: batch.template,
    customWords: batch.words,
    sharedSense: batch.sharedSense,
    batchId: batch.id,
  };
}
