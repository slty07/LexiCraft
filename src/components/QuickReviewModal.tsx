import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Keyboard,
  LayoutGrid,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { AnyVocabSetV2 } from '@/schemas/vocabSet';
import { BUILTIN_DEMO_SETS } from '@/data/demoSets';
import { useAppStore } from '@/store/useAppStore';
import {
  formatRelativeDue,
  getDueReviewRecords,
  rebuildFsrsCardsFromLog,
} from '@/lib/fsrsEngine';
import {
  buildQuickReviewDeck,
  gradeQuickReviewTyped,
  type QuickReviewCard,
} from '@/lib/quickReview';
import { buildAttemptEvent } from '@/lib/drillReducer';
import { normalizeWordToken } from '@/lib/lemmatizer';
import { speakEnglishWord } from '@/lib/speech';
import { ClickableText } from '@/components/ClickableText';

interface QuickReviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type ReviewMode = 'typed' | 'choice';
type ReviewStage = 'setup' | 'session' | 'done';

interface CardResult {
  card: QuickReviewCard;
  outcome: 'correct' | 'typo_near' | 'wrong';
  submittedValue: string;
  fsrsLabel: 'Good' | 'Hard' | 'Again';
}

export function QuickReviewModal({ open, onOpenChange }: QuickReviewModalProps) {
  const attemptLog = useAppStore((s) => s.attemptLog);
  const customSets = useAppStore((s) => s.customSets);
  const wordbook = useAppStore((s) => s.wordbook);
  const preferredAccent = useAppStore((s) => s.preferredAccent);
  const recordAttempt = useAppStore((s) => s.recordAttempt);

  const allSets: AnyVocabSetV2[] = useMemo(
    () => [...customSets, ...BUILTIN_DEMO_SETS],
    [customSets],
  );

  const fsrsRecords = useMemo(
    () => rebuildFsrsCardsFromLog(attemptLog),
    [attemptLog],
  );

  const dueRecords = useMemo(
    () => getDueReviewRecords(fsrsRecords),
    [fsrsRecords],
  );

  const upcomingRecords = useMemo(
    () =>
      Object.values(fsrsRecords)
        .sort((a, b) => a.card.due.getTime() - b.card.due.getTime())
        .slice(0, 8),
    [fsrsRecords],
  );

  const [stage, setStage] = useState<ReviewStage>('setup');
  const [mode, setMode] = useState<ReviewMode>('typed');
  const [deck, setDeck] = useState<QuickReviewCard[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [typedInput, setTypedInput] = useState('');
  const [currentResult, setCurrentResult] = useState<CardResult | null>(null);
  const [sessionResults, setSessionResults] = useState<CardResult[]>([]);
  const [isWarmupSession, setIsWarmupSession] = useState(false);

  // Reset to setup whenever modal opens fresh
  useEffect(() => {
    if (open) {
      setStage('setup');
      setDeck([]);
      setCurrentIdx(0);
      setTypedInput('');
      setCurrentResult(null);
      setSessionResults([]);
    }
  }, [open]);

  const startSession = (useWarmup: boolean) => {
    let targetLemmas: string[] = [];

    if (!useWarmup && dueRecords.length > 0) {
      targetLemmas = dueRecords.slice(0, 10).map((r) => r.word);
      setIsWarmupSession(false);
    } else {
      // Warmup / ahead-of-schedule review fallback:
      // 1) earliest upcoming FSRS words, 2) wordbook lemmas, 3) built-in target words
      const candidateSet = new Set<string>();
      for (const rec of upcomingRecords) {
        candidateSet.add(rec.word);
        if (candidateSet.size >= 5) break;
      }
      if (candidateSet.size < 5) {
        for (const wb of wordbook) {
          candidateSet.add(normalizeWordToken(wb.lemma || wb.word));
          if (candidateSet.size >= 5) break;
        }
      }
      if (candidateSet.size < 5) {
        for (const s of allSets) {
          for (const tw of s.targetWords) {
            candidateSet.add(normalizeWordToken(tw.lemma || tw.word));
            if (candidateSet.size >= 5) break;
          }
          if (candidateSet.size >= 5) break;
        }
      }
      targetLemmas = Array.from(candidateSet).slice(0, 5);
      setIsWarmupSession(true);
    }

    const built = buildQuickReviewDeck({
      targetLemmas,
      allSets,
      attemptLog,
      seed: Date.now(),
    });

    if (built.length === 0) return;

    setDeck(built);
    setCurrentIdx(0);
    setTypedInput('');
    setCurrentResult(null);
    setSessionResults([]);
    setStage('session');
  };

  const currentCard = deck[currentIdx] ?? null;

  const submitAnswer = (rawValue: string, modeUsed: ReviewMode) => {
    if (!currentCard || currentResult) return;

    let outcome: 'correct' | 'typo_near' | 'wrong';
    let fsrsLabel: 'Good' | 'Hard' | 'Again';

    if (modeUsed === 'typed') {
      outcome = gradeQuickReviewTyped(rawValue, currentCard);
      fsrsLabel =
        outcome === 'correct' ? 'Good' : outcome === 'typo_near' ? 'Hard' : 'Again';
    } else {
      const isMatch =
        rawValue.trim().toLowerCase() === currentCard.answer.trim().toLowerCase();
      outcome = isMatch ? 'correct' : 'wrong';
      // Single-card choice review caps at Hard per FSRS protocol
      fsrsLabel = isMatch ? 'Hard' : 'Again';
    }

    const result: CardResult = {
      card: currentCard,
      outcome,
      submittedValue: rawValue.trim(),
      fsrsLabel,
    };

    setCurrentResult(result);
    setSessionResults((prev) => [...prev, result]);

    void recordAttempt(
      buildAttemptEvent({
        setId: currentCard.sourceSetId,
        targetWord: currentCard.word,
        part: 'quick_review',
        questionId: currentCard.id,
        mode: modeUsed,
        outcome,
        submittedValue: rawValue.trim(),
      }),
    );
  };

  const handleNextCard = () => {
    if (currentIdx + 1 < deck.length) {
      setCurrentIdx((i) => i + 1);
      setTypedInput('');
      setCurrentResult(null);
    } else {
      setStage('done');
    }
  };

  // Keyboard shortcuts inside Quick Review session (1-4 for choice, Enter for next)
  useEffect(() => {
    if (!open || stage !== 'session' || !currentCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.key === 'Enter' && currentResult) {
        e.preventDefault();
        handleNextCard();
        return;
      }

      if (!inInput && !currentResult && mode === 'choice') {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < currentCard.choices.length) {
          e.preventDefault();
          submitAnswer(currentCard.choices[idx], 'choice');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const correctCount = sessionResults.filter((r) => r.outcome === 'correct').length;
  const nearCount = sessionResults.filter((r) => r.outcome === 'typo_near').length;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-40 w-[94vw] max-w-2xl max-h-[90dvh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-4 sm:p-7 outline-none safe-pb"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--ink-primary)',
          }}
        >
          {/* Header */}
          <div
            className="mb-5 flex items-center justify-between border-b pb-4"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center gap-2.5">
              <CalendarClock className="h-5 w-5" />
              <Dialog.Title className="font-editorial text-xl font-semibold">
                离线到期速刷
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="关闭速刷窗口"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* STAGE 1: SETUP & FSRS SCHEDULE */}
          {stage === 'setup' && (
            <div className="space-y-5">
              {/* Live due counter */}
              <div
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
                style={{
                  borderColor:
                    dueRecords.length > 0 ? 'var(--grade-near-border)' : 'var(--border-hairline)',
                  backgroundColor:
                    dueRecords.length > 0 ? 'var(--grade-near-bg)' : 'var(--bg-paper)',
                }}
              >
                <div className="flex items-center gap-2">
                  <Clock
                    className="h-4 w-4"
                    style={{
                      color: dueRecords.length > 0 ? 'var(--grade-near)' : 'var(--ink-muted)',
                    }}
                  />
                  <span className="text-sm font-semibold">
                    {dueRecords.length > 0
                      ? `待复习 ${dueRecords.length} 词`
                      : '暂无到期词'}
                  </span>
                </div>
                <span
                  className="font-mono-code rounded-full px-3 py-1 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  已追踪 {Object.keys(fsrsRecords).length} 词
                </span>
              </div>

              {/* Pre-start Mode Selector */}
              <div className="space-y-2">
                <div className="text-xs font-semibold">作答模式</div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setMode('typed')}
                    className="flex flex-col gap-1 rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
                    style={{
                      borderColor: mode === 'typed' ? 'var(--ink-primary)' : 'var(--border-hairline)',
                      backgroundColor: mode === 'typed' ? 'var(--ink-primary)' : 'var(--bg-paper)',
                      color: mode === 'typed' ? 'var(--ink-inverse)' : 'var(--ink-primary)',
                    }}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <Keyboard className="h-3.5 w-3.5" />
                        <span>手打提取（推荐）</span>
                      </span>
                      <span className="font-mono-code text-[10px] opacity-80">Good</span>
                    </div>
                    <p className="text-[11px] opacity-80">
                      按首字母直接拼写
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('choice')}
                    className="flex flex-col gap-1 rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
                    style={{
                      borderColor: mode === 'choice' ? 'var(--ink-primary)' : 'var(--border-hairline)',
                      backgroundColor: mode === 'choice' ? 'var(--ink-primary)' : 'var(--bg-paper)',
                      color: mode === 'choice' ? 'var(--ink-inverse)' : 'var(--ink-primary)',
                    }}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <LayoutGrid className="h-3.5 w-3.5" />
                        <span>四选一识别</span>
                      </span>
                      <span className="font-mono-code text-[10px] opacity-80">Hard</span>
                    </div>
                    <p className="text-[11px] opacity-80">
                      四词选一 · 快捷键 1–4
                    </p>
                  </button>
                </div>
              </div>

              {/* Upcoming FSRS schedule preview */}
              {upcomingRecords.length > 0 && (
                <div className="space-y-2">
                  <div
                    className="font-mono-code text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    近期 FSRS 复习排期预览
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {upcomingRecords.map((rec) => {
                      const isOverdue = rec.card.due.getTime() <= Date.now();
                      return (
                        <div
                          key={rec.word}
                          className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
                          style={{
                            borderColor: isOverdue
                              ? 'var(--grade-near-border)'
                              : 'var(--border-hairline)',
                            backgroundColor: 'var(--bg-paper)',
                          }}
                        >
                          <span className="font-editorial text-sm font-semibold">{rec.word}</span>
                          <span
                            className="font-mono-code text-[11px]"
                            style={{
                              color: isOverdue ? 'var(--grade-near)' : 'var(--ink-muted)',
                            }}
                          >
                            {formatRelativeDue(rec.card.due)} · {rec.totalReviews}次
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div
                className="flex flex-wrap items-center justify-end gap-2.5 border-t pt-4"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {dueRecords.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => startSession(false)}
                    className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--ink-primary)',
                      color: 'var(--ink-inverse)',
                    }}
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>开始清理 {Math.min(10, dueRecords.length)} 个到期词</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => startSession(true)}
                    className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--ink-primary)',
                      color: 'var(--ink-inverse)',
                    }}
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>提前巩固速刷（抽 5 词热身）</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STAGE 2: ACTIVE REVIEW CARD */}
          {stage === 'session' && currentCard && (
            <div className="space-y-5">
              {/* Progress */}
              <div className="space-y-1.5">
                <div
                  className="flex items-center justify-between font-mono-code text-xs"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <span className="inline-flex items-center gap-2">
                    <span>{currentCard.sourceLabel}</span>
                    <span>·</span>
                    <span>{mode === 'typed' ? '手打提取' : '四选一识别'}</span>
                  </span>
                  <span>
                    {currentIdx + 1} / {deck.length}
                  </span>
                </div>
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${Math.round(((currentIdx + 1) / deck.length) * 100)}%`,
                      backgroundColor: 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              {/* Sentence Card */}
              <div
                className="rounded-xl border p-5 space-y-3"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-paper)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span style={{ color: 'var(--ink-secondary)' }}>
                    词义提示：<strong>{currentCard.zhGloss || '根据上下文语境还原缺词'}</strong>
                  </span>
                  <span
                    className="font-mono-code rounded px-2 py-0.5 text-[11px]"
                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}
                  >
                    {currentCard.grammarHint}
                  </span>
                </div>

                <p className="font-editorial text-[19px] leading-[1.75]">
                  <ClickableText
                    text={currentCard.sentenceWithBlank}
                    renderInlineBlank={() => (
                      <span
                        className="mx-1 inline-flex items-center rounded-md border px-2.5 py-0.5 font-mono-code text-sm font-semibold"
                        style={{
                          borderColor: currentResult
                            ? currentResult.outcome === 'correct'
                              ? 'var(--grade-correct-border)'
                              : currentResult.outcome === 'typo_near'
                                ? 'var(--grade-near-border)'
                                : 'var(--grade-wrong-border)'
                            : 'var(--border-strong)',
                          backgroundColor: currentResult
                            ? currentResult.outcome === 'correct'
                              ? 'var(--grade-correct-bg)'
                              : currentResult.outcome === 'typo_near'
                                ? 'var(--grade-near-bg)'
                                : 'var(--grade-wrong-bg)'
                            : 'var(--bg-surface)',
                          color: 'var(--ink-primary)',
                        }}
                      >
                        {currentResult
                          ? currentCard.answer
                          : mode === 'typed'
                            ? currentCard.firstLetterHint
                            : '______'}
                      </span>
                    )}
                  />
                </p>
              </div>

              {/* Input Area (before submission) */}
              {!currentResult && mode === 'typed' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (typedInput.trim()) {
                      submitAnswer(typedInput, 'typed');
                    }
                  }}
                  className="flex gap-2.5"
                >
                  <input
                    type="text"
                    autoFocus
                    value={typedInput}
                    onChange={(e) => setTypedInput(e.target.value)}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={`输入单词（提示：${currentCard.firstLetterHint}）`}
                    className="min-w-0 flex-1 rounded-xl border px-3.5 sm:px-4 py-3 font-editorial text-base sm:text-lg outline-none"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={!typedInput.trim()}
                    className="rounded-xl px-5 py-3 text-sm font-medium disabled:opacity-40 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--ink-primary)',
                      color: 'var(--ink-inverse)',
                    }}
                  >
                    提交
                  </button>
                </form>
              )}

              {!currentResult && mode === 'choice' && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {currentCard.choices.map((opt, idx) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => submitAnswer(opt, 'choice')}
                      className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors hover:opacity-85 cursor-pointer"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--bg-paper)',
                      }}
                    >
                      <span className="font-editorial text-lg font-semibold">{opt}</span>
                      <span
                        className="hidden sm:inline-block font-mono-code rounded px-1.5 py-0.5 text-[11px]"
                        style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}
                      >
                        {idx + 1}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Instant Grading & Rationale */}
              {currentResult && (
                <div
                  className="rounded-xl border p-4 space-y-3"
                  style={{
                    borderColor:
                      currentResult.outcome === 'correct'
                        ? 'var(--grade-correct-border)'
                        : currentResult.outcome === 'typo_near'
                          ? 'var(--grade-near-border)'
                          : 'var(--grade-wrong-border)',
                    backgroundColor:
                      currentResult.outcome === 'correct'
                        ? 'var(--grade-correct-bg)'
                        : currentResult.outcome === 'typo_near'
                          ? 'var(--grade-near-bg)'
                          : 'var(--grade-wrong-bg)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1 font-semibold text-sm"
                        style={{
                          color:
                            currentResult.outcome === 'correct'
                              ? 'var(--grade-correct)'
                              : currentResult.outcome === 'typo_near'
                                ? 'var(--grade-near)'
                                : 'var(--grade-wrong)',
                        }}
                      >
                        {currentResult.outcome === 'correct' && (
                          <>
                            <Check className="h-4 w-4 stroke-[2.5]" />
                            <span>回答准确</span>
                          </>
                        )}
                        {currentResult.outcome === 'typo_near' && (
                          <span>~ 拼写近似 / 原形提示（你写了 {currentResult.submittedValue}）</span>
                        )}
                        {currentResult.outcome === 'wrong' && (
                          <>
                            <X className="h-4 w-4 stroke-[2.5]" />
                            <span>
                              正确答案：{currentCard.answer}（你填了 {currentResult.submittedValue || '空'}）
                            </span>
                          </>
                        )}
                      </span>
                      <span
                        className="font-mono-code rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--ink-primary)',
                        }}
                      >
                        FSRS · {currentResult.fsrsLabel}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => speakEnglishWord(currentCard.word, preferredAccent)}
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs cursor-pointer"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span className="font-mono-code text-[11px]">{currentCard.ipa || '朗读'}</span>
                    </button>
                  </div>

                  <p className="text-xs zh-rationale" style={{ color: 'var(--ink-primary)' }}>
                    {currentCard.rationale}
                  </p>

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleNextCard}
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--ink-primary)',
                        color: 'var(--ink-inverse)',
                      }}
                    >
                      <span>{currentIdx + 1 < deck.length ? '下一词 (Enter)' : '查看 FSRS 排期更新'}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STAGE 3: COMPLETION SUMMARY & UPDATED FSRS SCHEDULE */}
          {stage === 'done' && (
            <div className="space-y-5">
              <div
                className="rounded-xl border p-5 space-y-2"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-paper)',
                }}
              >
                <div className="flex items-center gap-2 text-xs font-mono-code" style={{ color: 'var(--grade-correct)' }}>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{isWarmupSession ? 'WARMUP REVIEW COMPLETE' : 'FSRS QUICK REVIEW COMPLETE'}</span>
                </div>
                <h3 className="font-editorial text-2xl font-semibold">
                  本次速刷：{correctCount} 准确
                  {nearCount > 0 ? ` · ${nearCount} 近似` : ''} / {sessionResults.length} 词
                </h3>
              </div>

              <div className="space-y-2">
                <div
                  className="font-mono-code text-[11px] uppercase tracking-wider"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  更新后的下次复习排期
                </div>
                <div className="divide-y rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border-hairline)' }}>
                  {sessionResults.map((res) => {
                    const updated = fsrsRecords[res.card.word];
                    return (
                      <div
                        key={res.card.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                        style={{ backgroundColor: 'var(--bg-surface)' }}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="font-editorial text-base font-semibold">
                            {res.card.word}
                          </span>
                          <span
                            className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                            style={{
                              backgroundColor:
                                res.outcome === 'correct'
                                  ? 'var(--grade-correct-bg)'
                                  : res.outcome === 'typo_near'
                                    ? 'var(--grade-near-bg)'
                                    : 'var(--grade-wrong-bg)',
                              color:
                                res.outcome === 'correct'
                                  ? 'var(--grade-correct)'
                                  : res.outcome === 'typo_near'
                                    ? 'var(--grade-near)'
                                    : 'var(--grade-wrong)',
                            }}
                          >
                            {res.fsrsLabel}
                          </span>
                        </div>

                        <div className="font-mono-code text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                          下次复习：{updated ? formatRelativeDue(updated.card.due) : '已记录'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStage('setup')}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>返回速刷主页</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  完成并返回做题
                </button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
