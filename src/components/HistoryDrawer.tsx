import { useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import {
  AlertCircle,
  BookOpen,
  History,
  Layers,
  Trash2,
  X,
} from 'lucide-react';
import { BAND_DISPLAY_META } from '@/schemas/vocabSet';
import { BUILTIN_DEMO_SETS } from '@/data/demoSets';
import { useAppStore } from '@/store/useAppStore';

interface HistoryDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectSet: (setId: string) => void;
  onGenerateQueuedBatch?: (batchId: string) => void;
}

export function HistoryDrawer({
  open,
  onOpenChange,
  onSelectSet,
  onGenerateQueuedBatch,
}: HistoryDrawerProps) {
  const customSets = useAppStore((s) => s.customSets);
  const activeSetId = useAppStore((s) => s.activeSetId);
  const attemptLog = useAppStore((s) => s.attemptLog);
  const practiceQueue = useAppStore((s) => s.practiceQueue);
  const removeCustomSet = useAppStore((s) => s.removeCustomSet);
  const removePracticeBatch = useAppStore((s) => s.removePracticeBatch);

  const allSets = useMemo(() => [...customSets, ...BUILTIN_DEMO_SETS], [customSets]);
  const setById = useMemo(() => new Map(allSets.map((s) => [s.id, s])), [allSets]);

  // Aggregate wrong / typo_near attempts grouped by targetWord for review
  const wrongGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        word: string;
        wrongCount: number;
        nearCount: number;
        latestTimestamp: string;
        latestSetId: string;
        latestPart: string;
        latestSubmitted: string;
      }
    >();

    for (const ev of attemptLog) {
      if (ev.outcome === 'correct') continue;
      const prev = map.get(ev.targetWord);
      if (!prev) {
        map.set(ev.targetWord, {
          word: ev.targetWord,
          wrongCount: ev.outcome === 'wrong' ? 1 : 0,
          nearCount: ev.outcome === 'typo_near' ? 1 : 0,
          latestTimestamp: ev.timestamp,
          latestSetId: ev.setId,
          latestPart: ev.part,
          latestSubmitted: ev.submittedValue,
        });
      } else {
        if (ev.outcome === 'wrong') prev.wrongCount++;
        else prev.nearCount++;
        if (ev.timestamp >= prev.latestTimestamp) {
          prev.latestTimestamp = ev.timestamp;
          prev.latestSetId = ev.setId;
          prev.latestPart = ev.part;
          prev.latestSubmitted = ev.submittedValue;
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.wrongCount - a.wrongCount || b.latestTimestamp.localeCompare(a.latestTimestamp),
    );
  }, [attemptLog]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]" />
        <Dialog.Content
          className="fixed top-0 right-0 z-40 flex h-full w-full max-w-lg flex-col border-l outline-none safe-pt safe-pb"
          style={{
            backgroundColor: 'var(--bg-paper)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--ink-primary)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between border-b px-6 py-4"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center gap-2.5">
              <History className="h-4 w-4" />
              <Dialog.Title className="font-editorial text-lg font-semibold">
                题组库与错题复盘
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="关闭题组库"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <Tabs.Root defaultValue="sets" className="flex flex-1 flex-col min-h-0">
            <Tabs.List
              className="flex gap-1 border-b px-6 pt-3"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <Tabs.Trigger
                value="sets"
                className="inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors cursor-pointer data-[state=active]:border-[var(--ink-primary)] data-[state=inactive]:border-transparent"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>全部题组 ({allSets.length})</span>
              </Tabs.Trigger>
              <Tabs.Trigger
                value="mistakes"
                className="inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors cursor-pointer data-[state=active]:border-[var(--ink-primary)] data-[state=inactive]:border-transparent"
              >
                <AlertCircle className="h-3.5 w-3.5" />
                <span>错题本 ({wrongGroups.length})</span>
              </Tabs.Trigger>
            </Tabs.List>

            {/* Tab 1: Sets + Queued Batches */}
            <Tabs.Content value="sets" className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {practiceQueue.length > 0 && (
                <div className="space-y-2.5">
                  <div className="font-mono-code text-[11px] uppercase tracking-wider" style={{ color: 'var(--cue-text)' }}>
                    待生成专项练习队列 ({practiceQueue.length})
                  </div>
                  {practiceQueue.map((batch) => (
                    <div
                      key={batch.id}
                      className="rounded-xl border p-3.5 space-y-2"
                      style={{
                        borderColor: 'var(--grade-near-border)',
                        backgroundColor: 'var(--bg-surface)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          {batch.template === 'nuance' ? '近义辨析专练 (P2+P3)' : '标准 4 阶题组 (P1–P4)'}
                        </span>
                        <button
                          type="button"
                          onClick={() => removePracticeBatch(batch.id)}
                          className="p-1 hover:opacity-75 cursor-pointer"
                          style={{ color: 'var(--ink-muted)' }}
                          aria-label="移出队列"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {batch.words.map((w) => (
                          <span
                            key={w}
                            className="rounded px-2 py-0.5 font-editorial text-xs font-medium"
                            style={{ backgroundColor: 'var(--bg-subtle)' }}
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                      {onGenerateQueuedBatch && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            onGenerateQueuedBatch(batch.id);
                          }}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
                          style={{
                            backgroundColor: 'var(--ink-primary)',
                            color: 'var(--ink-inverse)',
                          }}
                        >
                          用此批次生成 / 复制 Prompt
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                <div className="font-mono-code text-[11px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  可用题组（内置 + BYOK / 导入）
                </div>

                {allSets.map((s) => {
                  const isActive = s.id === activeSetId;
                  const bandMeta = BAND_DISPLAY_META[s.meta.band];
                  const isCustom = s.source !== 'builtin';

                  return (
                    <div
                      key={s.id}
                      className="rounded-xl border p-4 transition-colors space-y-2.5"
                      style={{
                        borderColor: isActive ? 'var(--ink-primary)' : 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface)',
                        borderWidth: isActive ? '1.5px' : '1px',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                color: 'var(--ink-secondary)',
                              }}
                            >
                              {bandMeta.shortLabel}
                            </span>
                            <span
                              className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                              style={{
                                backgroundColor:
                                  s.kind === 'nuance' ? 'var(--cue-bg)' : 'var(--bg-subtle)',
                                color:
                                  s.kind === 'nuance' ? 'var(--cue-text)' : 'var(--ink-muted)',
                              }}
                            >
                              {s.kind === 'nuance' ? '近义专练 P2+P3' : '标准 4 阶'}
                            </span>
                            <span className="font-mono-code text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                              {s.source === 'builtin'
                                ? '内置精编'
                                : s.source === 'byok'
                                  ? 'AI 生成'
                                  : 'JSON 导入'}
                            </span>
                          </div>
                          <h4 className="font-editorial mt-1 text-base font-semibold leading-snug">
                            {s.meta.title}
                          </h4>
                          <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                            {s.targetWords.map((w) => w.word).join(' · ')}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {isCustom && (
                            <button
                              type="button"
                              onClick={() => void removeCustomSet(s.id)}
                              className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                              style={{ color: 'var(--ink-muted)' }}
                              title="删除此自定义题组"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onSelectSet(s.id);
                              onOpenChange(false);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
                            style={{
                              backgroundColor: isActive ? 'var(--bg-subtle)' : 'var(--ink-primary)',
                              color: isActive ? 'var(--ink-secondary)' : 'var(--ink-inverse)',
                            }}
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>{isActive ? '当前题组' : '切换练习'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Tabs.Content>

            {/* Tab 2: Mistakes Log */}
            <Tabs.Content value="mistakes" className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {wrongGroups.length === 0 ? (
                <div
                  className="rounded-xl border border-dashed p-8 text-center text-sm zh-rationale"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
                >
                  暂无错题记录。
                </div>
              ) : (
                wrongGroups.map((g) => {
                  const srcSet = setById.get(g.latestSetId);
                  return (
                    <div
                      key={g.word}
                      className="rounded-xl border p-4 space-y-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-editorial text-lg font-semibold">{g.word}</span>
                          {g.wrongCount > 0 && (
                            <span
                              className="rounded-full px-2 py-0.5 font-mono-code text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--grade-wrong-bg)',
                                color: 'var(--grade-wrong)',
                              }}
                            >
                              错 {g.wrongCount} 次
                            </span>
                          )}
                          {g.nearCount > 0 && (
                            <span
                              className="rounded-full px-2 py-0.5 font-mono-code text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--grade-near-bg)',
                                color: 'var(--grade-near)',
                              }}
                            >
                              近似 {g.nearCount} 次
                            </span>
                          )}
                        </div>
                        {srcSet && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectSet(srcSet.id);
                              onOpenChange(false);
                            }}
                            className="rounded-lg border px-2.5 py-1 text-xs cursor-pointer"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              color: 'var(--ink-secondary)',
                            }}
                          >
                            回到原题组
                          </button>
                        )}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                        最近出错：{g.latestPart.toUpperCase()}
                        {srcSet ? ` · ${srcSet.meta.title}` : ''}
                      </div>
                    </div>
                  );
                })
              )}
            </Tabs.Content>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
