import { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { ClusterContrastItem, SwapVerdict } from '@/schemas/vocabSet';
import type { ContrastSlotResult } from '@/lib/drillReducer';
import { ClickableText } from '@/components/ClickableText';
import { ConnotationBadge } from '@/components/ConnotationBadge';

interface ContrastItemCardProps {
  item: ClusterContrastItem;
  groupIndex: number;
  orderedPoolIds: string[];
  orderedSlotIds: string[];
  selections: Record<string, string>; // slotId -> wordId
  activeSlotId: string | null;
  submitted: boolean;
  results?: Record<string, ContrastSlotResult>;
  isKeyboardTarget: boolean;
  onSelectSlot: (slotId: string) => void;
  onSelectWord: (wordId: string, slotId?: string) => void;
  onClearSlot: (slotId: string) => void;
  onSubmit: () => void;
  onOpenWorkbench?: (item: ClusterContrastItem, slotId?: string) => void;
}

const SLOT_LETTERS = ['A', 'B', 'C'];

function VerdictPill({ verdict }: { verdict: SwapVerdict }) {
  if (verdict === 'exact') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
        style={{
          color: 'var(--grade-correct)',
          borderColor: 'var(--grade-correct-border)',
          backgroundColor: 'var(--grade-correct-bg)',
        }}
      >
        <Check className="h-3 w-3 stroke-[2.5]" />
        精准贴合
      </span>
    );
  }
  if (verdict === 'awkward') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
        style={{
          color: 'var(--grade-near)',
          borderColor: 'var(--grade-near-border)',
          backgroundColor: 'var(--grade-near-bg)',
        }}
      >
        <AlertCircle className="h-3 w-3" />
        搭配生硬
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
      style={{
        color: 'var(--grade-wrong)',
        borderColor: 'var(--grade-wrong-border)',
        backgroundColor: 'var(--grade-wrong-bg)',
      }}
    >
      <X className="h-3 w-3 stroke-[2.5]" />
      语气冲突
    </span>
  );
}

/**
 * Shared-Pool Multi-Slot Contrast Card used by Part 2 (Connotation & Nuance)
 * and Part 3 (Collocation), as well as future Nuance-Focused drill sets.
 */
export function ContrastItemCard({
  item,
  groupIndex,
  orderedPoolIds,
  orderedSlotIds,
  selections,
  activeSlotId,
  submitted,
  results,
  isKeyboardTarget,
  onSelectSlot,
  onSelectWord,
  onClearSlot,
  onSubmit,
  onOpenWorkbench,
}: ContrastItemCardProps) {
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [inspectSlotId, setInspectSlotId] = useState<string | null>(null);
  const [inspectWordId, setInspectWordId] = useState<string | null>(null);

  const poolMap = new Map(item.pool.map((w) => [w.id, w]));
  const slotMap = new Map(item.slots.map((s) => [s.id, s]));

  // Reverse lookup: wordId -> which slot letter it's currently placed into
  const wordToSlotLetter = new Map<string, string>();
  orderedSlotIds.forEach((sId, idx) => {
    const placedWordId = selections[sId];
    if (placedWordId) {
      wordToSlotLetter.set(placedWordId, SLOT_LETTERS[idx] ?? String(idx + 1));
    }
  });

  const filledCount = orderedSlotIds.filter((sId) => Boolean(selections[sId])).length;
  const allFilled = filledCount === orderedSlotIds.length;
  const correctCount =
    submitted && results
      ? orderedSlotIds.filter((sId) => results[sId]?.outcome === 'correct').length
      : 0;

  const isNuance = item.kind === 'nuance';
  const currentInspectSlotId = inspectSlotId ?? orderedSlotIds[0] ?? null;
  const currentInspectSlot = currentInspectSlotId ? slotMap.get(currentInspectSlotId) : undefined;
  const currentInspectWordId = inspectWordId ?? currentInspectSlot?.correctWordId ?? null;
  const currentInspectWord = currentInspectWordId ? poolMap.get(currentInspectWordId) : undefined;
  const currentInspectVerdict = currentInspectSlot?.verdicts.find(
    (v) => v.wordId === currentInspectWordId,
  );

  const handleToggleMatrix = () => {
    setMatrixOpen((prev) => {
      const next = !prev;
      if (next && !inspectSlotId && orderedSlotIds[0]) {
        const s0 = slotMap.get(orderedSlotIds[0]);
        setInspectSlotId(orderedSlotIds[0]);
        setInspectWordId(s0?.correctWordId ?? orderedPoolIds[0] ?? null);
      }
      return next;
    });
  };

  return (
    <article
      className="rounded-xl border p-5 sm:p-6 space-y-5 transition-shadow"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: isKeyboardTarget && !submitted ? 'var(--border-strong)' : 'var(--border-hairline)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className="font-mono-code text-xs font-medium uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            {isNuance ? 'CONTRAST' : 'COLLOCATION'} {String(groupIndex + 1).padStart(2, '0')}
          </span>
          <span
            className="font-mono-code rounded px-2 py-0.5 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--ink-secondary)',
            }}
          >
            4 选 {orderedSlotIds.length}
          </span>
        </div>

        {submitted ? (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono-code text-xs font-semibold"
              style={{
                color:
                  correctCount === orderedSlotIds.length
                    ? 'var(--grade-correct)'
                    : 'var(--ink-secondary)',
              }}
            >
              本组得分 {correctCount}/{orderedSlotIds.length}
            </span>
            {onOpenWorkbench && (
              <button
                type="button"
                onClick={() => onOpenWorkbench(item, orderedSlotIds[0])}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors hover:opacity-90 cursor-pointer"
                style={{
                  borderColor: 'var(--ink-primary)',
                  backgroundColor: 'var(--ink-primary)',
                  color: 'var(--ink-inverse)',
                }}
              >
                <Sparkles className="h-3 w-3" />
                <span>辨析工作台</span>
              </button>
            )}
          </div>
        ) : (
          isKeyboardTarget && (
            <span
              className="hidden sm:inline-block font-mono-code rounded px-2 py-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-muted)',
              }}
            >
              1–4 填入 · Enter 提交
            </span>
          )
        )}
      </div>

      {/* Shared 4-Word Pool Bar */}
      <div
        className="rounded-lg border p-3.5"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-paper)',
        }}
      >
        <div className="mb-2 flex items-center justify-between text-[11px]">
          <span
            className="font-mono-code uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            Shared Word Pool
          </span>
          {!submitted && activeSlotId && (
            <span style={{ color: 'var(--ink-secondary)' }}>
              正在填入{' '}
              <strong className="font-mono-code">
                句 {SLOT_LETTERS[orderedSlotIds.indexOf(activeSlotId)] ?? ''}
              </strong>
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {orderedPoolIds.map((wordId, wIdx) => {
            const cw = poolMap.get(wordId);
            if (!cw) return null;
            const placedLetter = wordToSlotLetter.get(wordId);
            const isCorrectSomewhere =
              submitted && item.slots.some((s) => s.correctWordId === wordId);

            if (submitted) {
              return (
                <div
                  key={wordId}
                  className="flex flex-col items-start gap-1.5 rounded-lg border px-3 py-2.5"
                  style={{
                    borderColor: isCorrectSomewhere
                      ? 'var(--border-strong)'
                      : 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                    opacity: isCorrectSomewhere ? 1 : 0.78,
                  }}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="font-editorial text-[17px] font-semibold">
                      <ClickableText text={cw.word} />
                    </span>
                    <span
                      className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      {isCorrectSomewhere
                        ? `句 ${SLOT_LETTERS[orderedSlotIds.findIndex((sId) => slotMap.get(sId)?.correctWordId === wordId)]}`
                        : '未选用'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isNuance && <ConnotationBadge level={cw.connotationLevel} compact />}
                    {cw.isTarget && (
                      <span
                        className="font-mono-code text-[10px]"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        锚点词
                      </span>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <button
                key={wordId}
                type="button"
                onClick={() => onSelectWord(wordId)}
                className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer"
                style={{
                  borderColor: placedLetter ? 'var(--ink-primary)' : 'var(--border-hairline)',
                  backgroundColor: placedLetter ? 'var(--ink-primary)' : 'var(--bg-surface)',
                  color: placedLetter ? 'var(--ink-inverse)' : 'var(--ink-primary)',
                }}
              >
                <span className="font-editorial text-[17px] font-medium">{cw.word}</span>
                <span
                  className="flex h-5 min-w-[1.25rem] items-center justify-center rounded px-1 font-mono-code text-[11px]"
                  style={{
                    backgroundColor: placedLetter
                      ? 'rgba(255,255,255,0.18)'
                      : 'var(--bg-subtle)',
                    color: placedLetter ? 'var(--ink-inverse)' : 'var(--ink-muted)',
                  }}
                >
                  {placedLetter ? `句${placedLetter}` : wIdx + 1}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-Slot Sentences */}
      <div className="space-y-3">
        {orderedSlotIds.map((slotId, sIdx) => {
          const slot = slotMap.get(slotId);
          if (!slot) return null;

          const letter = SLOT_LETTERS[sIdx] ?? String(sIdx + 1);
          const placedWordId = selections[slotId];
          const placedWord = placedWordId ? poolMap.get(placedWordId) : undefined;
          const correctWord = poolMap.get(slot.correctWordId);
          const isFocused = !submitted && activeSlotId === slotId;
          const slotGrade = results?.[slotId];

          // When live-swap matrix is open and inspecting this slot, show the inspected word inside the sentence!
          const isInspectingThisSlot = submitted && matrixOpen && currentInspectSlotId === slotId;
          const displayedPostSubmitWord =
            isInspectingThisSlot && currentInspectWord
              ? currentInspectWord.word
              : placedWord?.word ?? correctWord?.word ?? '';

          let rowBorder = 'var(--border-hairline)';
          let rowBg = 'var(--bg-paper)';
          if (isFocused) {
            rowBorder = 'var(--ink-primary)';
            rowBg = 'var(--bg-surface)';
          } else if (submitted && slotGrade) {
            rowBorder =
              slotGrade.outcome === 'correct'
                ? 'var(--grade-correct-border)'
                : 'var(--grade-wrong-border)';
            rowBg =
              slotGrade.outcome === 'correct'
                ? 'var(--grade-correct-bg)'
                : 'var(--grade-wrong-bg)';
          }

          const highlightPhrases =
            !isNuance || submitted
              ? slot.cuePhrases.map((p) => ({
                  text: p,
                  kind: isNuance ? ('cue' as const) : ('collocation' as const),
                }))
              : undefined;

          const chosenVerdict = slot.verdicts.find((v) => v.wordId === placedWordId);
          const correctVerdict = slot.verdicts.find((v) => v.wordId === slot.correctWordId);

          return (
            <div
              key={slotId}
              onClick={() => {
                if (!submitted) onSelectSlot(slotId);
              }}
              className={`rounded-lg border p-4 transition-colors ${submitted ? '' : 'cursor-pointer'}`}
              style={{
                borderColor: rowBorder,
                backgroundColor: rowBg,
                borderWidth: isFocused || submitted ? '1.5px' : '1px',
              }}
            >
              <div className="flex items-start gap-3">
                {/* Slot letter badge */}
                <span
                  className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono-code text-xs font-semibold"
                  style={{
                    backgroundColor: submitted
                      ? 'transparent'
                      : isFocused
                        ? 'var(--ink-primary)'
                        : 'var(--bg-subtle)',
                    color: submitted
                      ? slotGrade?.outcome === 'correct'
                        ? 'var(--grade-correct)'
                        : 'var(--grade-wrong)'
                      : isFocused
                        ? 'var(--ink-inverse)'
                        : 'var(--ink-secondary)',
                  }}
                >
                  {submitted ? (
                    slotGrade?.outcome === 'correct' ? (
                      <Check className="h-4 w-4 stroke-[2.5]" />
                    ) : (
                      <X className="h-4 w-4 stroke-[2.5]" />
                    )
                  ) : (
                    letter
                  )}
                </span>

                {/* Editorial sentence */}
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="font-editorial editorial-measure text-[18.5px] sm:text-[19.5px] leading-[1.78]">
                    <ClickableText
                      text={slot.sentenceWithBlank}
                      highlightPhrases={highlightPhrases}
                      renderInlineBlank={() => {
                        if (!submitted) {
                          if (!placedWord) {
                            return (
                              <span
                                className="mx-1 inline-flex h-7 min-w-[6rem] items-center justify-center rounded border-b-2 px-2 font-mono-code text-xs align-baseline"
                                style={{
                                  borderColor: isFocused
                                    ? 'var(--ink-primary)'
                                    : 'var(--border-strong)',
                                  backgroundColor: isFocused
                                    ? 'var(--bg-hover)'
                                    : 'var(--bg-subtle)',
                                  color: isFocused ? 'var(--ink-primary)' : 'var(--ink-muted)',
                                }}
                              >
                                {isFocused ? `句${letter} · 待填入` : `句${letter}`}
                              </span>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onClearSlot(slotId);
                              }}
                              className="mx-1 inline-flex h-7 items-center gap-1 rounded-md border px-2.5 font-editorial text-[17px] font-semibold align-baseline cursor-pointer"
                              style={{
                                borderColor: 'var(--ink-primary)',
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--ink-primary)',
                              }}
                              title="点击退回词池"
                            >
                              <span>{placedWord.word}</span>
                              <span className="font-mono-code text-[10px] opacity-60">×</span>
                            </button>
                          );
                        }

                        // Submitted inline slot display
                        const pillBorder =
                          isInspectingThisSlot && currentInspectVerdict
                            ? currentInspectVerdict.verdict === 'exact'
                              ? 'var(--grade-correct-border)'
                              : currentInspectVerdict.verdict === 'awkward'
                                ? 'var(--grade-near-border)'
                                : 'var(--grade-wrong-border)'
                            : slotGrade?.outcome === 'correct'
                              ? 'var(--grade-correct-border)'
                              : 'var(--grade-wrong-border)';

                        return (
                          <span className="mx-1 inline-flex flex-wrap items-center gap-1.5 align-baseline">
                            <span
                              className="inline-flex items-center rounded-md border px-2 py-0.5 font-editorial font-semibold"
                              style={{
                                borderColor: pillBorder,
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--ink-primary)',
                              }}
                            >
                              {displayedPostSubmitWord}
                            </span>
                            {!isInspectingThisSlot &&
                              slotGrade?.outcome === 'wrong' &&
                              correctWord && (
                                <span
                                  className="rounded px-2 py-0.5 font-editorial text-base font-semibold"
                                  style={{
                                    backgroundColor: 'var(--grade-correct-bg)',
                                    color: 'var(--grade-correct)',
                                  }}
                                >
                                  → {correctWord.word}
                                </span>
                              )}
                          </span>
                        );
                      }}
                    />
                  </p>

                  {/* Concise post-submit feedback for this slot */}
                  {submitted && (
                    <div className="space-y-1 text-xs zh-rationale" style={{ color: 'var(--ink-secondary)' }}>
                      {slotGrade?.outcome === 'wrong' && chosenVerdict && placedWord && (
                        <p>
                          <strong style={{ color: 'var(--grade-wrong)' }}>
                            你选的 {placedWord.word}：
                          </strong>
                          {chosenVerdict.explanation}
                        </p>
                      )}
                      {correctVerdict && correctWord && (
                        <p>
                          <strong style={{ color: 'var(--grade-correct)' }}>
                            正解 {correctWord.word}：
                          </strong>
                          {correctVerdict.explanation}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pre-submit Unified Action Bar */}
      {!submitted && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
            已填 {filledCount} / {orderedSlotIds.length} 空（填满后统一批改，避免先揭晓泄露排除线索）
          </span>

          <div className="flex items-center gap-2">
            {filledCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  orderedSlotIds.forEach((sId) => onClearSlot(sId));
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--ink-secondary)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重选</span>
              </button>
            )}
            <button
              type="button"
              disabled={!allFilled}
              onClick={onSubmit}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              style={{
                backgroundColor: 'var(--ink-primary)',
                color: 'var(--ink-inverse)',
              }}
            >
              <span>提交本组批改</span>
            </button>
          </div>
        </div>
      )}

      {/* Post-submit Unlocked 4×N Interactive Swap Matrix */}
      {submitted && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-lg border overflow-hidden"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={handleToggleMatrix}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--ink-primary)',
            }}
          >
            <span className="inline-flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--cue-text)' }} />
              <span>
                四词 × {orderedSlotIds.length} 空 替换试炼矩阵（任意词代入任意句查看语气与搭配变化）
              </span>
            </span>
            {matrixOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {matrixOpen && currentInspectSlot && (
            <div className="space-y-3.5 p-4" style={{ backgroundColor: 'var(--bg-surface)' }}>
              {/* Slot selector row */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  选择例句：
                </span>
                {orderedSlotIds.map((sId, idx) => {
                  const active = sId === currentInspectSlotId;
                  return (
                    <button
                      key={sId}
                      type="button"
                      onClick={() => {
                        setInspectSlotId(sId);
                        const sl = slotMap.get(sId);
                        if (sl) setInspectWordId(sl.correctWordId);
                      }}
                      className="rounded-md border px-2.5 py-1 font-mono-code text-xs transition-colors cursor-pointer"
                      style={{
                        borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                        backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-paper)',
                        color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                      }}
                    >
                      句 {SLOT_LETTERS[idx]}
                    </button>
                  );
                })}
              </div>

              {/* Word swap chips */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  代入词语：
                </span>
                {orderedPoolIds.map((wId) => {
                  const cw = poolMap.get(wId);
                  if (!cw) return null;
                  const active = wId === currentInspectWordId;
                  return (
                    <button
                      key={wId}
                      type="button"
                      onClick={() => setInspectWordId(wId)}
                      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer"
                      style={{
                        borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                        backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-paper)',
                        color: active ? 'var(--ink-inverse)' : 'var(--ink-primary)',
                      }}
                    >
                      <span className="font-editorial text-sm font-semibold">{cw.word}</span>
                      <span className="font-mono-code opacity-75">{cw.ipa}</span>
                    </button>
                  );
                })}
              </div>

              {/* Detailed card for selected (word, slot) */}
              {currentInspectWord && currentInspectVerdict && (
                <div
                  className="rounded-lg border p-3.5 space-y-2"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-paper)',
                  }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-editorial text-base font-semibold">
                      <ClickableText text={currentInspectWord.word} />
                    </span>
                    <VerdictPill verdict={currentInspectVerdict.verdict} />
                    <ConnotationBadge level={currentInspectWord.connotationLevel} />
                    <span
                      className="font-mono-code text-[11px]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      正式度 {currentInspectWord.formalityLevel}/5 · {currentInspectWord.register}
                    </span>
                  </div>
                  <p className="text-xs zh-rationale" style={{ color: 'var(--ink-primary)' }}>
                    {currentInspectVerdict.explanation}
                  </p>
                  <div
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px]"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    <span>
                      <strong>地道搭配：</strong>
                      {currentInspectWord.goodCollocations.join(' · ')}
                    </span>
                    <span>
                      <strong>避坑：</strong>
                      {currentInspectWord.avoidWith}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </article>
  );
}
