import { LayoutGroup, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Keyboard,
  LayoutGrid,
  Lock,
  RotateCcw,
  X,
} from 'lucide-react';
import type { VocabSetV2 } from '@/schemas/vocabSet';
import type { DrillSessionState } from '@/lib/drillReducer';
import { ClickableText } from '@/components/ClickableText';
import { PartCompleteBanner } from '@/components/drill/PartCompleteBanner';

interface Part4ClozeProps {
  set: VocabSetV2;
  state: DrillSessionState;
  autoAdvanceEnabled: boolean;
  autoAdvancePaused: boolean;
  onSelectBlank: (blankIndex: number) => void;
  onAssignChip: (wordBankId: string) => void;
  onClearBlank: (blankIndex: number) => void;
  onSetTyped: (blankIndex: number, value: string) => void;
  onSubmitCloze: () => void;
  onGoSummary: () => void;
}

export function Part4Cloze({
  set,
  state,
  autoAdvanceEnabled,
  autoAdvancePaused,
  onSelectBlank,
  onAssignChip,
  onClearBlank,
  onSetTyped,
  onSubmitCloze,
  onGoSummary,
}: Part4ClozeProps) {
  const { part4_cloze } = set;
  const bankMap = new Map(part4_cloze.wordBank.map((w) => [w.id, w]));
  const blankMap = new Map(part4_cloze.blanks.map((b) => [b.index, b]));
  const orderedBankIds =
    state.shuffledWordBankIds.length === part4_cloze.wordBank.length
      ? state.shuffledWordBankIds
      : part4_cloze.wordBank.map((w) => w.id);

  const placedBankIds = new Set(Object.values(state.clozeChipPlacements));

  const filledCount =
    state.clozeMode === 'chips'
      ? Object.keys(state.clozeChipPlacements).length
      : part4_cloze.blanks.filter((b) => (state.clozeTypedInputs[b.index] ?? '').trim().length > 0)
          .length;

  const canSubmit = !state.clozeSubmitted && filledCount === part4_cloze.blanks.length;

  const points = Object.values(state.clozeResults).reduce(
    (sum, r) => sum + (r.outcome === 'correct' ? 1 : r.outcome === 'typo_near' ? 0.5 : 0),
    0,
  );

  const unusedItems = part4_cloze.wordBank.filter((w) => w.isDistractor);
  const rejection = state.clozeRejectionResult;

  return (
    <section className="space-y-6" aria-label="Part 4 短文填空（4+1 结构）">
      {/* Masthead + Dual-Mode switcher */}
      <div className="border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span
              className="font-mono-code text-xs uppercase tracking-widest"
              style={{ color: 'var(--ink-muted)' }}
            >
              Part 04 · 4+1 Discourse Cloze
            </span>
            <h2 className="font-editorial mt-1 text-2xl font-semibold tracking-tight">
              短文语篇填空
            </h2>
          </div>

          {/* Locked read-only mode pill (chosen before starting the session) */}
          <div
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--ink-secondary)',
            }}
            title="本轮完形模式已在开练前锁定，如需更换请点击顶栏重开本轮"
          >
            <Lock className="h-3.5 w-3.5" style={{ color: 'var(--ink-muted)' }} />
            {state.clozeMode === 'chips' ? (
              <>
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>7 选 5</span>
              </>
            ) : (
              <>
                <Keyboard className="h-3.5 w-3.5" />
                <span>手打提取</span>
              </>
            )}
          </div>
        </div>
      </div>

      <LayoutGroup id={`cloze-${set.id}-${state.sessionSeed}`}>
        {/* Word Bank Tray (chips mode) */}
        {state.clozeMode === 'chips' && (
          <div
            className="rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div className="mb-2.5 flex items-center justify-between">
              <span
                className="font-mono-code text-[11px] uppercase tracking-wider"
                style={{ color: 'var(--ink-muted)' }}
              >
                Word Bank · 7 选 5
              </span>
              {!state.clozeSubmitted && state.activeBlankIndex !== null && (
                <span className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  当前选中空位{' '}
                  <strong className="font-mono-code">({state.activeBlankIndex})</strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {orderedBankIds.map((bankId) => {
                const chip = bankMap.get(bankId);
                if (!chip) return null;
                const isPlaced = placedBankIds.has(bankId);

                if (isPlaced) {
                  return (
                    <span
                      key={bankId}
                      className="inline-flex h-9 items-center rounded-lg border border-dashed px-3 font-editorial text-sm opacity-35 select-none"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      {chip.word}
                    </span>
                  );
                }

                const showUnusedTag = state.clozeSubmitted && chip.isDistractor;
                const unusedLabel =
                  chip.role === 'rejected_target' ? '留空目标词' : '干扰词';

                return (
                  <motion.button
                    key={bankId}
                    layoutId={`cloze-chip-${bankId}`}
                    type="button"
                    disabled={state.clozeSubmitted}
                    onClick={() => onAssignChip(bankId)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 font-editorial text-[15px] font-medium transition-colors hover:opacity-90 disabled:cursor-default cursor-pointer"
                    style={{
                      backgroundColor: showUnusedTag ? 'var(--bg-subtle)' : 'var(--bg-paper)',
                      borderColor: showUnusedTag
                        ? 'var(--border-hairline)'
                        : 'var(--border-strong)',
                      color: showUnusedTag ? 'var(--ink-muted)' : 'var(--ink-primary)',
                    }}
                  >
                    <span>{chip.word}</span>
                    {showUnusedTag && (
                      <span
                        className="font-mono-code rounded px-1 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color:
                            chip.role === 'rejected_target'
                              ? 'var(--cue-text)'
                              : 'var(--ink-muted)',
                        }}
                      >
                        {unusedLabel}
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </div>
          </div>
        )}

        {/* Editorial Reading Passage Card */}
        <article
          className="rounded-xl border p-6 sm:p-8"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <div className="mb-4 border-b pb-3" style={{ borderColor: 'var(--border-hairline)' }}>
            <span
              className="font-mono-code text-[11px] uppercase tracking-widest"
              style={{ color: 'var(--ink-muted)' }}
            >
              {set.meta.topic}
            </span>
            <h3 className="font-editorial mt-0.5 text-xl font-semibold tracking-tight">
              {part4_cloze.title}
            </h3>
          </div>

          <div className="font-editorial editorial-measure text-[19px] sm:text-[20px] leading-[2.15]">
            <ClickableText
              text={part4_cloze.passageWithMarkers}
              renderBlank={(blankIndex) => {
                const blank = blankMap.get(blankIndex);
                if (!blank) return null;
                const grade = state.clozeResults[blankIndex];

                if (state.clozeMode === 'chips') {
                  const placedId = state.clozeChipPlacements[blankIndex];
                  const placedChip = placedId ? bankMap.get(placedId) : undefined;
                  const isActive = !state.clozeSubmitted && state.activeBlankIndex === blankIndex;

                  if (!placedChip) {
                    return (
                      <button
                        type="button"
                        disabled={state.clozeSubmitted}
                        onClick={() => onSelectBlank(blankIndex)}
                        className="mx-1 inline-flex h-8 min-w-[6.5rem] items-center justify-center rounded-md border-b-2 px-2.5 align-baseline font-mono-code text-xs transition-colors cursor-pointer"
                        style={{
                          borderColor: isActive ? 'var(--ink-primary)' : 'var(--border-strong)',
                          backgroundColor: isActive ? 'var(--bg-hover)' : 'var(--bg-subtle)',
                          color: isActive ? 'var(--ink-primary)' : 'var(--ink-muted)',
                        }}
                      >
                        ({blankIndex}) {isActive ? '待填入' : '点击选择'}
                      </button>
                    );
                  }

                  let borderCol = 'var(--ink-primary)';
                  let bgCol = 'var(--bg-subtle)';
                  let textCol = 'var(--ink-primary)';
                  if (state.clozeSubmitted && grade) {
                    if (grade.outcome === 'correct') {
                      borderCol = 'var(--grade-correct-border)';
                      bgCol = 'var(--grade-correct-bg)';
                      textCol = 'var(--grade-correct)';
                    } else {
                      borderCol = 'var(--grade-wrong-border)';
                      bgCol = 'var(--grade-wrong-bg)';
                      textCol = 'var(--grade-wrong)';
                    }
                  }

                  const needsInflection =
                    state.clozeSubmitted &&
                    grade?.outcome === 'correct' &&
                    blank.answer.toLowerCase() !== placedChip.word.toLowerCase();

                  return (
                    <span className="mx-1 inline-flex flex-wrap items-center gap-1 align-baseline">
                      <motion.button
                        layoutId={`cloze-chip-${placedId}`}
                        type="button"
                        disabled={state.clozeSubmitted}
                        onClick={() => onClearBlank(blankIndex)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-editorial text-[17px] font-semibold transition-colors disabled:cursor-default cursor-pointer"
                        style={{
                          borderColor: borderCol,
                          backgroundColor: bgCol,
                          color: 'var(--ink-primary)',
                        }}
                        title={state.clozeSubmitted ? undefined : '点击退回词库'}
                      >
                        <span className="font-mono-code text-[10px]" style={{ color: textCol }}>
                          {state.clozeSubmitted
                            ? grade?.outcome === 'correct'
                              ? '✓'
                              : '✗'
                            : blankIndex}
                        </span>
                        <span>{needsInflection ? blank.answer : placedChip.word}</span>
                      </motion.button>

                      {needsInflection && (
                        <span
                          className="font-mono-code text-[11px]"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          ({placedChip.word}→{blank.answer})
                        </span>
                      )}

                      {state.clozeSubmitted && grade?.outcome !== 'correct' && (
                        <span
                          className="font-editorial rounded px-1.5 py-0.5 text-sm font-semibold"
                          style={{
                            backgroundColor: 'var(--grade-correct-bg)',
                            color: 'var(--grade-correct)',
                          }}
                        >
                          → {blank.answer}
                        </span>
                      )}
                    </span>
                  );
                }

                // Hand-Typed Recall Mode
                const typedVal = state.clozeTypedInputs[blankIndex] ?? '';
                let inputBorder = 'var(--border-strong)';
                let inputBg = 'var(--bg-paper)';
                if (state.clozeSubmitted && grade) {
                  if (grade.outcome === 'correct') {
                    inputBorder = 'var(--grade-correct-border)';
                    inputBg = 'var(--grade-correct-bg)';
                  } else if (grade.outcome === 'typo_near') {
                    inputBorder = 'var(--grade-near-border)';
                    inputBg = 'var(--grade-near-bg)';
                  } else {
                    inputBorder = 'var(--grade-wrong-border)';
                    inputBg = 'var(--grade-wrong-bg)';
                  }
                }

                return (
                  <span className="mx-1 inline-flex flex-wrap items-baseline gap-1 align-baseline">
                    <span className="inline-flex flex-col items-start">
                      <input
                        type="text"
                        disabled={state.clozeSubmitted}
                        value={typedVal}
                        onChange={(e) => onSetTyped(blankIndex, e.target.value)}
                        placeholder={blank.firstLetterHint}
                        aria-label={`空位 ${blankIndex}（${blank.grammarHint}），提示 ${blank.firstLetterHint}`}
                        className="h-8 w-36 rounded-md border px-2.5 font-editorial text-[16px] font-medium outline-none transition-colors focus:ring-1"
                        style={{
                          borderColor: inputBorder,
                          backgroundColor: inputBg,
                          color: 'var(--ink-primary)',
                        }}
                      />
                      {!state.clozeSubmitted && (
                        <span
                          className="font-mono-code -mt-0.5 text-[10px] leading-tight"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          ({blankIndex}) {blank.grammarHint}
                        </span>
                      )}
                    </span>

                    {state.clozeSubmitted && grade && (
                      <span className="inline-flex items-center gap-1 text-xs">
                        {grade.outcome === 'correct' && (
                          <Check className="h-4 w-4" style={{ color: 'var(--grade-correct)' }} />
                        )}
                        {grade.outcome === 'typo_near' && (
                          <span
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-sans text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--grade-near-bg)',
                              color: 'var(--grade-near)',
                            }}
                          >
                            <AlertCircle className="h-3 w-3" />
                            {grade.inflectionHint ? `词形：${blank.answer}` : `近似：${blank.answer}`}
                          </span>
                        )}
                        {grade.outcome === 'wrong' && (
                          <span
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-editorial text-sm font-semibold"
                            style={{
                              backgroundColor: 'var(--grade-correct-bg)',
                              color: 'var(--grade-correct)',
                            }}
                          >
                            → {blank.answer}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                );
              }}
            />
          </div>

          {!state.clozeSubmitted && (
            <div
              className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                已填 {filledCount} / {part4_cloze.blanks.length} 空
              </span>

              <div className="flex items-center gap-2">
                {state.clozeMode === 'chips' && filledCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      for (let i = 1; i <= 5; i++) onClearBlank(i);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>清空重填</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={onSubmitCloze}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  <span>提交批改</span>
                </button>
              </div>
            </div>
          )}
        </article>
      </LayoutGroup>

      {/* Post-submit Breakdown + Rejected Target & Distractor whyNotFit */}
      {state.clozeSubmitted && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          {/* Blank-by-blank rationales */}
          <div
            className="rounded-xl border p-5 space-y-3"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">逐空语篇解析</h4>
              <span className="font-mono-code text-xs font-semibold">
                得分 {points} / {part4_cloze.blanks.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {part4_cloze.blanks.map((blank) => {
                const grade = state.clozeResults[blank.index];
                const chip = bankMap.get(blank.wordBankId);
                const isPoolCarryover = chip?.role === 'pool_answer';
                return (
                  <div
                    key={blank.index}
                    className="flex items-start gap-2.5 rounded-lg border p-3 text-xs zh-rationale"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                    }}
                  >
                    <span
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono-code font-semibold"
                      style={{
                        color:
                          grade?.outcome === 'correct'
                            ? 'var(--grade-correct)'
                            : grade?.outcome === 'typo_near'
                              ? 'var(--grade-near)'
                              : 'var(--grade-wrong)',
                      }}
                    >
                      {grade?.outcome === 'correct' ? (
                        <Check className="h-4 w-4 stroke-[2.5]" />
                      ) : grade?.outcome === 'typo_near' ? (
                        '~'
                      ) : (
                        <X className="h-4 w-4 stroke-[2.5]" />
                      )}
                    </span>
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                          ({blank.index})
                        </span>
                        <strong className="font-editorial text-[15px]">
                          <ClickableText text={blank.answer} />
                        </strong>
                        <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                          {blank.grammarHint}
                        </span>
                        {isPoolCarryover && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{
                              backgroundColor: 'var(--cue-bg)',
                              color: 'var(--cue-text)',
                            }}
                          >
                            辨析池回流词
                          </span>
                        )}
                      </div>
                      <p style={{ color: 'var(--ink-secondary)' }}>{blank.rationale}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Unused words: 1 rejected target + 1 distractor */}
          <div
            className="rounded-xl border p-5 space-y-3"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <h4 className="text-sm font-semibold">未入选词解析</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              {unusedItems.map((item) => {
                const isRejectedTarget = item.role === 'rejected_target';
                return (
                  <div
                    key={item.id}
                    className="rounded-lg border p-3.5 text-xs zh-rationale"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                    }}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <strong className="font-editorial text-[15px]">
                        <ClickableText text={item.word} />
                      </strong>
                      <span
                        className="font-mono-code rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: isRejectedTarget ? 'var(--cue-bg)' : 'var(--bg-subtle)',
                          color: isRejectedTarget ? 'var(--cue-text)' : 'var(--ink-muted)',
                        }}
                      >
                        {isRejectedTarget ? '留空目标词' : '干扰词'}
                      </span>
                      {isRejectedTarget && rejection && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor:
                              rejection.outcome === 'correct'
                                ? 'var(--grade-correct-bg)'
                                : 'var(--grade-wrong-bg)',
                            color:
                              rejection.outcome === 'correct'
                                ? 'var(--grade-correct)'
                                : 'var(--grade-wrong)',
                          }}
                        >
                          {rejection.outcome === 'correct'
                            ? '✓ 正确排除'
                            : `✗ 误填至空 (${rejection.misplacedBlankIndex})`}
                        </span>
                      )}
                    </div>
                    <p style={{ color: 'var(--ink-secondary)' }}>{item.whyNotFit}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <PartCompleteBanner
            partTag="Part 04 Complete"
            scoreText={`本节得分 ${points}/${part4_cloze.blanks.length}`}
            nextLabel="查看结算"
            autoAdvanceEnabled={autoAdvanceEnabled}
            autoAdvancePaused={autoAdvancePaused}
            delaySeconds={4}
            onNext={onGoSummary}
          />
        </motion.div>
      )}
    </section>
  );
}
