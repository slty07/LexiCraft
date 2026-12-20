import { motion } from 'motion/react';
import { Check, Volume2, X } from 'lucide-react';
import type { VocabSetV2 } from '@/schemas/vocabSet';
import type { DrillSessionState } from '@/lib/drillReducer';
import { ClickableText } from '@/components/ClickableText';
import { ConnotationBadge } from '@/components/ConnotationBadge';
import { PartCompleteBanner } from '@/components/drill/PartCompleteBanner';
import { useWordLookup } from '@/components/WordPopover';
import { speakEnglishWord } from '@/lib/speech';
import { useAppStore } from '@/store/useAppStore';

interface Part1SynonymProps {
  set: VocabSetV2;
  state: DrillSessionState;
  autoAdvanceEnabled: boolean;
  autoAdvancePaused: boolean;
  onAnswer: (questionId: string, optionId: string) => void;
  onNextPart: () => void;
}

export function Part1Synonym({
  set,
  state,
  autoAdvanceEnabled,
  autoAdvancePaused,
  onAnswer,
  onNextPart,
}: Part1SynonymProps) {
  const { openWordLookup } = useWordLookup();
  const preferredAccent = useAppStore((s) => s.preferredAccent);

  const firstUnansweredId = set.part1_synonym.find((q) => !state.part1Answers[q.id])?.id ?? null;
  const answeredCount = Object.keys(state.part1Answers).length;
  const allDone = answeredCount === set.part1_synonym.length;
  const correctCount = Object.values(state.part1Answers).filter(
    (a) => a.outcome === 'correct',
  ).length;

  const targetEntryMap = new Map(
    set.targetWords.map((w) => [w.lemma.toLowerCase(), w]),
  );

  return (
    <section className="space-y-6" aria-label="Part 1 近义词选词义">
      {/* Section masthead */}
      <div className="border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <span
              className="font-mono-code text-xs uppercase tracking-widest"
              style={{ color: 'var(--ink-muted)' }}
            >
              Part 01 · Sense Recognition
            </span>
            <h2 className="font-editorial mt-1 text-2xl font-semibold tracking-tight">
              近义词选词义
            </h2>
          </div>
          <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
            {answeredCount} / {set.part1_synonym.length}
          </span>
        </div>
      </div>

      {/* Question Cards */}
      <div className="space-y-5">
        {set.part1_synonym.map((item, qIdx) => {
          const answerRecord = state.part1Answers[item.id];
          const isAnswered = Boolean(answerRecord);
          const isKeyboardTarget = item.id === firstUnansweredId;
          const orderedOptionIds =
            state.shuffledOptions[item.id] ?? item.options.map((o) => o.id);
          const optionMap = new Map(item.options.map((o) => [o.id, o]));
          const wordEntry = targetEntryMap.get(item.targetWord.toLowerCase());

          return (
            <article
              key={item.id}
              className="rounded-xl border p-5 sm:p-6 transition-shadow"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: isKeyboardTarget ? 'var(--border-strong)' : 'var(--border-hairline)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              {/* Headword row */}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span
                    className="font-mono-code text-xs font-medium"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {String(qIdx + 1).padStart(2, '0')}
                  </span>
                  {isAnswered ? (
                    <button
                      type="button"
                      onClick={(e) => openWordLookup(item.targetWord, e.currentTarget)}
                      className="font-editorial clickable-word text-2xl font-semibold tracking-tight text-left"
                      title="点击查看完整词卡与收藏"
                    >
                      {item.targetWord}
                    </button>
                  ) : (
                    <span className="font-editorial text-2xl font-semibold tracking-tight">
                      {item.targetWord}
                    </span>
                  )}

                  <span
                    className="font-mono-code rounded px-1.5 py-0.5 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    {item.pos}
                  </span>

                  {wordEntry && (
                    <span
                      className="font-mono-code text-xs"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {wordEntry.ipa}
                    </span>
                  )}

                  {isAnswered && wordEntry && (
                    <ConnotationBadge level={wordEntry.connotationLevel} compact />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => speakEnglishWord(item.targetWord, preferredAccent)}
                    className="rounded-lg p-1.5 transition-colors hover:opacity-75 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                    title={`朗读 ${item.targetWord}`}
                    aria-label={`朗读 ${item.targetWord}`}
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                  {isKeyboardTarget && (
                    <span
                      className="hidden sm:inline-block font-mono-code rounded px-2 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      按 1–4 作答
                    </span>
                  )}
                </div>
              </div>

              {/* 4 shuffled options */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {orderedOptionIds.map((optId, oIdx) => {
                  const opt = optionMap.get(optId);
                  if (!opt) return null;

                  const isSelected = answerRecord?.selectedOptionId === opt.id;
                  const isCorrectOpt = opt.id === item.correctOptionId;

                  let borderColor = 'var(--border-hairline)';
                  let bgColor = 'var(--bg-paper)';
                  let badgeColor = 'var(--ink-muted)';

                  if (isAnswered) {
                    if (isCorrectOpt) {
                      borderColor = 'var(--grade-correct-border)';
                      bgColor = 'var(--grade-correct-bg)';
                      badgeColor = 'var(--grade-correct)';
                    } else if (isSelected && !isCorrectOpt) {
                      borderColor = 'var(--grade-wrong-border)';
                      bgColor = 'var(--grade-wrong-bg)';
                      badgeColor = 'var(--grade-wrong)';
                    }
                  }

                  const cardContent = (
                    <>
                      <span
                        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono-code text-xs font-medium"
                        style={{
                          color: badgeColor,
                          backgroundColor: isAnswered ? 'transparent' : 'var(--bg-subtle)',
                        }}
                      >
                        {isAnswered && isCorrectOpt ? (
                          <Check className="h-4 w-4 stroke-[2.5]" />
                        ) : isAnswered && isSelected && !isCorrectOpt ? (
                          <X className="h-4 w-4 stroke-[2.5]" />
                        ) : (
                          oIdx + 1
                        )}
                      </span>
                      <span className="font-editorial text-[16px] leading-snug">
                        {isAnswered ? <ClickableText text={opt.label} /> : opt.label}
                      </span>
                    </>
                  );

                  const cardStyle = {
                    borderColor,
                    backgroundColor: bgColor,
                    borderWidth: isAnswered && (isCorrectOpt || isSelected) ? '1.5px' : '1px',
                  };

                  return isAnswered ? (
                    <div
                      key={opt.id}
                      className="flex items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors"
                      style={cardStyle}
                    >
                      {cardContent}
                    </div>
                  ) : (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onAnswer(item.id, opt.id)}
                      className="group flex items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors cursor-pointer"
                      style={cardStyle}
                    >
                      {cardContent}
                    </button>
                  );
                })}
              </div>

              {/* Instant post-answer per-option rationales */}
              {isAnswered && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className="mt-4 rounded-lg border p-4 space-y-2.5"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-paper)',
                  }}
                >
                  {wordEntry && (
                    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-2" style={{ borderColor: 'var(--border-hairline)' }}>
                      <span className="text-sm font-medium">{wordEntry.zhGloss}</span>
                      <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        {wordEntry.register}
                      </span>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {orderedOptionIds.map((optId, oIdx) => {
                      const opt = optionMap.get(optId);
                      if (!opt) return null;
                      const isCorrectOpt = opt.id === item.correctOptionId;
                      return (
                        <div key={opt.id} className="flex items-start gap-2 text-xs zh-rationale">
                          <span
                            className="mt-0.5 shrink-0 font-mono-code font-semibold"
                            style={{
                              color: isCorrectOpt
                                ? 'var(--grade-correct)'
                                : 'var(--ink-muted)',
                            }}
                          >
                            {isCorrectOpt ? '✓' : `${oIdx + 1}.`}
                          </span>
                          <p style={{ color: 'var(--ink-secondary)' }}>
                            <strong
                              className="font-editorial mr-1.5 text-[13.5px] font-semibold"
                              style={{ color: 'var(--ink-primary)' }}
                            >
                              {opt.label}:
                            </strong>
                            {opt.rationale}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </article>
          );
        })}
      </div>

      {/* Part-end accuracy banner with gentle cancellable auto-advance */}
      {allDone && (
        <PartCompleteBanner
          partTag="Part 01 Complete"
          scoreText={`本节正确率 ${correctCount}/${set.part1_synonym.length} (${Math.round((correctCount / set.part1_synonym.length) * 100)}%)`}
          nextLabel="进入 Part 02"
          autoAdvanceEnabled={autoAdvanceEnabled}
          autoAdvancePaused={autoAdvancePaused}
          delaySeconds={3}
          onNext={onNextPart}
        />
      )}
    </section>
  );
}
