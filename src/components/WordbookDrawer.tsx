import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  BookMarked,
  Check,
  CheckSquare,
  Copy,
  GitBranch,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useAppStore, type SavedWordItem } from '@/store/useAppStore';
import { speakEnglishWord } from '@/lib/speech';
import { ConnotationBadge } from '@/components/ConnotationBadge';

export function WordbookDrawer({
  open,
  onOpenChange,
  onPlanSelectedWords,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPlanSelectedWords?: (words: SavedWordItem[]) => void;
}) {
  const wordbook = useAppStore((s) => s.wordbook);
  const removeWordbookItem = useAppStore((s) => s.removeWordbookItem);
  const preferredAccent = useAppStore((s) => s.preferredAccent);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [selectedLemmas, setSelectedLemmas] = useState<string[]>([]);

  const filtered = wordbook.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.word.toLowerCase().includes(q) ||
      item.zhGloss.toLowerCase().includes(q) ||
      item.enGloss.toLowerCase().includes(q)
    );
  });

  const selectedSet = new Set(selectedLemmas);
  const selectedItems = wordbook.filter((w) => selectedSet.has(w.lemma));

  const toggleSelect = (lemma: string) => {
    setSelectedLemmas((prev) =>
      prev.includes(lemma) ? prev.filter((x) => x !== lemma) : [...prev, lemma],
    );
  };

  const handleCopyMarkdown = async () => {
    if (wordbook.length === 0) return;
    const md = wordbook
      .map(
        (w) =>
          `- **${w.word}** ${w.ipa ? `\`${w.ipa}\` ` : ''}${w.pos ? `*${w.pos}* ` : ''}— ${w.zhGloss || w.enGloss}${w.collocations.length ? ` (搭配: ${w.collocations.join(', ')})` : ''}`,
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]" />
        <Dialog.Content
          className="fixed top-0 right-0 z-40 flex h-full w-full max-w-md flex-col border-l outline-none safe-pt safe-pb"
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
              <BookMarked className="h-4 w-4" />
              <Dialog.Title className="font-editorial text-lg font-semibold">
                生词本
              </Dialog.Title>
              <span
                className="font-mono-code rounded-full px-2 py-0.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {wordbook.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {wordbook.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? '已复制 MD' : '复制 MD'}</span>
                </button>
              )}
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg p-1.5 transition-colors hover:opacity-75 cursor-pointer"
                  style={{ color: 'var(--ink-muted)' }}
                  aria-label="关闭生词本"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Search + Multi-select quick actions */}
          {wordbook.length > 0 && (
            <div className="space-y-2.5 px-6 pt-4 pb-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索已收藏词汇或释义…"
                className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--ink-primary)',
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedLemmas(wordbook.slice(0, 5).map((w) => w.lemma))}
                    className="rounded border px-2 py-1 text-[11px] cursor-pointer"
                    style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-secondary)' }}
                  >
                    选最近 5 词
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedLemmas(filtered.map((w) => w.lemma))}
                    className="rounded border px-2 py-1 text-[11px] cursor-pointer"
                    style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-secondary)' }}
                  >
                    全选
                  </button>
                  {selectedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedLemmas([])}
                      className="rounded border px-2 py-1 text-[11px] cursor-pointer"
                      style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-muted)' }}
                    >
                      清空 ({selectedItems.length})
                    </button>
                  )}
                </div>
                <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  勾选可批量组题
                </span>
              </div>
            </div>
          )}

          {/* List */}
          <div className="flex-1 space-y-3 overflow-y-auto px-6 py-3">
            {filtered.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-8 text-center text-sm zh-rationale"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--ink-muted)',
                }}
              >
                {wordbook.length === 0
                  ? '暂无收藏。点击练习中任意英文词即可收藏。'
                  : '没有匹配的收藏词汇。'}
              </div>
            ) : (
              filtered.map((item) => {
                const checked = selectedSet.has(item.lemma);
                return (
                  <div
                    key={item.lemma}
                    className="rounded-xl border p-4 transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: checked ? 'var(--ink-primary)' : 'var(--border-hairline)',
                      borderWidth: checked ? '1.5px' : '1px',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleSelect(item.lemma)}
                          className="mt-1 shrink-0 cursor-pointer"
                          style={{ color: checked ? 'var(--ink-primary)' : 'var(--ink-muted)' }}
                          aria-label={checked ? `取消勾选 ${item.word}` : `勾选 ${item.word}`}
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="font-editorial text-lg font-semibold">{item.word}</span>
                            {item.ipa && (
                              <span
                                className="font-mono-code text-xs"
                                style={{ color: 'var(--ink-muted)' }}
                              >
                                {item.ipa}
                              </span>
                            )}
                            {item.pos && (
                              <span
                                className="font-mono-code text-[11px]"
                                style={{ color: 'var(--ink-muted)' }}
                              >
                                {item.pos}
                              </span>
                            )}
                          </div>
                          {item.connotationLevel !== undefined && (
                            <div className="mt-1">
                              <ConnotationBadge level={item.connotationLevel} compact />
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => speakEnglishWord(item.word, preferredAccent)}
                          className="rounded-md p-1.5 hover:opacity-75 cursor-pointer"
                          style={{ color: 'var(--ink-secondary)' }}
                          aria-label={`朗读 ${item.word}`}
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLemmas((prev) => prev.filter((x) => x !== item.lemma));
                            removeWordbookItem(item.lemma);
                          }}
                          className="rounded-md p-1.5 hover:opacity-75 cursor-pointer"
                          style={{ color: 'var(--ink-muted)' }}
                          aria-label={`移出 ${item.word}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {item.zhGloss && (
                      <p className="mt-2 pl-6 text-sm font-medium zh-rationale">{item.zhGloss}</p>
                    )}
                    {item.enGloss && (
                      <p
                        className="mt-0.5 pl-6 font-editorial text-sm italic"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        {item.enGloss}
                      </p>
                    )}

                    {item.poolPeers && item.poolPeers.length > 0 && (
                      <div className="mt-2 pl-6 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        同池对照词：{item.poolPeers.join(' · ')}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Sticky Batch Practice Planner CTA */}
          {selectedItems.length > 0 && onPlanSelectedWords && (
            <div
              className="border-t px-6 py-4"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onPlanSelectedWords(selectedItems);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
                style={{
                  backgroundColor: 'var(--ink-primary)',
                  color: 'var(--ink-inverse)',
                }}
              >
                <GitBranch className="h-4 w-4" />
                <span>用已选 {selectedItems.length} 词规划专项练习</span>
              </button>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
