import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  Copy,
  GitBranch,
  Link2,
  Loader2,
  Sparkles,
  Unlink2,
  X,
} from 'lucide-react';
import {
  planPracticeQueue,
  type PlannedPracticeBatch,
  type WordRelationEdge,
} from '@/lib/practicePlanner';
import { judgeWordRelationsWithLlm } from '@/lib/llmClient';
import {
  DEFAULT_NUANCE_SYSTEM_PROMPT,
  DEFAULT_STANDARD_SYSTEM_PROMPT,
  buildNuanceFocusUserPrompt,
  buildStandardSetUserPrompt,
} from '@/lib/prompts';
import { useAppStore, type SavedWordItem } from '@/store/useAppStore';
import { useSecretStore } from '@/store/useSecretStore';

interface BatchPlanModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedWords: SavedWordItem[];
  onLaunchBatch: (batch: PlannedPracticeBatch) => void;
}

export function BatchPlanModal({
  open,
  onOpenChange,
  selectedWords,
  onLaunchBatch,
}: BatchPlanModalProps) {
  const currentBand = useAppStore((s) => s.currentBand);
  const setPracticeQueue = useAppStore((s) => s.setPracticeQueue);
  const secret = useSecretStore();

  const [llmEdges, setLlmEdges] = useState<WordRelationEdge[]>([]);
  const [manualEdges, setManualEdges] = useState<WordRelationEdge[]>([]);
  const [judging, setJudging] = useState(false);
  const [judgeMsg, setJudgeMsg] = useState<string | null>(null);
  const [mergePairA, setMergePairA] = useState('');
  const [mergePairB, setMergePairB] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const plan = useMemo(
    () =>
      planPracticeQueue(
        selectedWords.map((w) => ({
          word: w.word,
          lemma: w.lemma,
          poolPeers: w.poolPeers,
        })),
        [...llmEdges, ...manualEdges],
      ),
    [selectedWords, llmEdges, manualEdges],
  );

  const canonicalWords = useMemo(
    () => plan.batches.flatMap((b) => b.words),
    [plan.batches],
  );

  const hasApiReady = Boolean(secret.apiKey.trim()) || secret.protocol === 'ollama_native';

  const handleRunLlmJudge = async () => {
    if (canonicalWords.length < 2) return;
    setJudging(true);
    setJudgeMsg(null);
    try {
      const edges = await judgeWordRelationsWithLlm(secret.getSnapshot(), canonicalWords);
      setLlmEdges(edges);
      const synCount = edges.filter((e) => e.relation === 'near_synonym').length;
      const oppCount = edges.filter((e) => e.relation === 'opposite').length;
      setJudgeMsg(`AI 判定完成：识别出 ${synCount} 对近义词、${oppCount} 对反义词，已自动重排队列。`);
    } catch (err) {
      setJudgeMsg(`AI 近义判定失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setJudging(false);
    }
  };

  const handleManualMerge = () => {
    if (!mergePairA || !mergePairB || mergePairA === mergePairB) return;
    setManualEdges((prev) => [
      ...prev.filter(
        (e) =>
          !((e.a === mergePairA && e.b === mergePairB) || (e.a === mergePairB && e.b === mergePairA)),
      ),
      {
        a: mergePairA,
        b: mergePairB,
        relation: 'near_synonym',
        source: 'manual',
        sharedSense: '手动合并为近义辨析组',
      },
    ]);
    setMergePairA('');
    setMergePairB('');
  };

  const handleUnlinkNuanceBatch = (words: string[]) => {
    const newUnlinks: WordRelationEdge[] = [];
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j < words.length; j++) {
        newUnlinks.push({
          a: words[i],
          b: words[j],
          relation: 'unrelated',
          source: 'manual',
        });
      }
    }
    setManualEdges((prev) => [...prev, ...newUnlinks]);
  };

  const handleCopyBatchPrompt = async (batch: PlannedPracticeBatch) => {
    const sys =
      batch.template === 'nuance'
        ? DEFAULT_NUANCE_SYSTEM_PROMPT
        : secret.customSystemPrompt.trim() || DEFAULT_STANDARD_SYSTEM_PROMPT;
    const usr =
      batch.template === 'nuance'
        ? buildNuanceFocusUserPrompt({
            band: currentBand,
            words: batch.words,
            sharedSense: batch.sharedSense,
          })
        : buildStandardSetUserPrompt({
            band: currentBand,
            customWords: batch.words,
          });
    try {
      await navigator.clipboard.writeText(`[SYSTEM PROMPT]\n${sys}\n\n[USER PROMPT]\n${usr}`);
      setCopiedId(batch.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleSaveAndLaunchFirst = () => {
    if (plan.batches.length === 0) return;
    setPracticeQueue(plan.batches);
    onOpenChange(false);
    onLaunchBatch(plan.batches[0]);
  };

  const estimatedTotalTokens = plan.batches.reduce(
    (sum, b) => sum + (b.template === 'nuance' ? 2800 : 4800),
    0,
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-40 flex max-h-[88vh] w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border outline-none"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--ink-primary)',
          }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between border-b px-6 py-4"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center gap-2.5">
              <GitBranch className="h-5 w-5" />
              <Dialog.Title className="font-editorial text-xl font-semibold">
                批量练习规划
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="关闭规划面板"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {/* Stage 1a / 1b / 1c Toolbar */}
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  已选 <strong>{selectedWords.length}</strong> 词 → <strong>{plan.batches.length}</strong> 批（约{' '}
                  <span className="font-mono-code">~{Math.round(estimatedTotalTokens / 1000)}k</span> tok）
                </div>

                <button
                  type="button"
                  disabled={judging || !hasApiReady || canonicalWords.length < 2}
                  onClick={handleRunLlmJudge}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-45 cursor-pointer"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--ink-primary)',
                  }}
                  title={hasApiReady ? '消耗约 300 tokens 判定近义/反义关系' : '需先配置 BYOK 接口'}
                >
                  {judging ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{judging ? '判定中…' : 'AI 判定近义/反义 (~300 tok)'}</span>
                </button>
              </div>

              {judgeMsg && (
                <div className="text-xs font-medium" style={{ color: 'var(--cue-text)' }}>
                  {judgeMsg}
                </div>
              )}

              {plan.mergedCognates.length > 0 && (
                <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  同源词已自动合并：
                  {plan.mergedCognates.map((m) => (
                    <span key={m.kept} className="ml-1.5 font-mono-code">
                      {m.merged.join('/')} → <strong>{m.kept}</strong>
                    </span>
                  ))}
                </div>
              )}

              {/* Manual pair merge control (works completely offline too!) */}
              {canonicalWords.length >= 2 && (
                <div
                  className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <span style={{ color: 'var(--ink-muted)' }}>手动合并近义词：</span>
                  <select
                    value={mergePairA}
                    onChange={(e) => setMergePairA(e.target.value)}
                    className="rounded border px-2 py-1 text-xs"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    <option value="">词 A</option>
                    {canonicalWords.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                  <select
                    value={mergePairB}
                    onChange={(e) => setMergePairB(e.target.value)}
                    className="rounded border px-2 py-1 text-xs"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    <option value="">词 B</option>
                    {canonicalWords
                      .filter((w) => w !== mergePairA)
                      .map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={!mergePairA || !mergePairB}
                    onClick={handleManualMerge}
                    className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs disabled:opacity-40 cursor-pointer"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    <Link2 className="h-3 w-3" />
                    <span>合并为近义组</span>
                  </button>
                </div>
              )}
            </div>

            {/* Planned Queue Batches */}
            <div className="space-y-3">
              {plan.batches.map((batch, idx) => {
                const isNuance = batch.template === 'nuance';
                return (
                  <div
                    key={batch.id}
                    className="rounded-xl border p-4 space-y-2.5"
                    style={{
                      borderColor: isNuance ? 'var(--grade-near-border)' : 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                          BATCH {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          className="rounded-md px-2 py-0.5 text-xs font-semibold"
                          style={{
                            backgroundColor: isNuance ? 'var(--cue-bg)' : 'var(--bg-subtle)',
                            color: isNuance ? 'var(--cue-text)' : 'var(--ink-primary)',
                          }}
                        >
                          {isNuance
                            ? '近义辨析专练 · 仅 Part 2 + Part 3'
                            : '标准 4 阶题组 · Part 1–4'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isNuance && (
                          <button
                            type="button"
                            onClick={() => handleUnlinkNuanceBatch(batch.words)}
                            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] cursor-pointer"
                            style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-muted)' }}
                            title="拆回独立标准组"
                          >
                            <Unlink2 className="h-3 w-3" />
                            <span>拆分</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyBatchPrompt(batch)}
                          className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] cursor-pointer"
                          style={{
                            borderColor: 'var(--border-strong)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          {copiedId === batch.id ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedId === batch.id ? '已复制 Prompt' : '复制本批 Prompt'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {batch.words.map((w) => (
                        <span
                          key={w}
                          className="rounded-md border px-2.5 py-1 font-editorial text-sm font-semibold"
                          style={{
                            borderColor: 'var(--border-hairline)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          {w}
                        </span>
                      ))}
                      {batch.fillNeeded > 0 && (
                        <span
                          className="rounded-md border border-dashed px-2.5 py-1 font-mono-code text-xs"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
                        >
                          + AI 自动补 {batch.fillNeeded} 词（{currentBand}）
                        </span>
                      )}
                      {batch.poolFillNeeded > 0 && (
                        <span
                          className="rounded-md border border-dashed px-2.5 py-1 font-mono-code text-xs"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
                        >
                          + 补 {batch.poolFillNeeded} 同池对照词
                        </span>
                      )}
                    </div>

                    <p className="text-xs zh-rationale" style={{ color: 'var(--ink-secondary)' }}>
                      {batch.reason}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer */}
          <div
            className="flex items-center justify-end gap-3 border-t px-6 py-4"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
          >
            <button
              type="button"
              disabled={plan.batches.length === 0}
              onClick={handleSaveAndLaunchFirst}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium disabled:opacity-45 cursor-pointer"
              style={{
                backgroundColor: 'var(--ink-primary)',
                color: 'var(--ink-inverse)',
              }}
            >
              <Sparkles className="h-4 w-4" />
              <span>保存队列并去生成第 1 批</span>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
