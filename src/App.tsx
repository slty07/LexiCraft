import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import * as Popover from '@radix-ui/react-popover';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  CalendarClock,
  Eye,
  EyeOff,
  HelpCircle,
  History,
  Keyboard,
  LayoutGrid,
  Loader2,
  Lock,
  Moon,
  MoreHorizontal,
  RotateCcw,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  BAND_DISPLAY_META,
  type AnyVocabSetV2,
  type ClusterContrastItem,
  type DifficultyBand,
} from '@/schemas/vocabSet';
import { BUILTIN_DEMO_SETS } from '@/data/demoSets';
import {
  buildAttemptEvent,
  computeDrillSummary,
  createInitialDrillState,
  drillReducer,
  type DrillPartKey,
} from '@/lib/drillReducer';
import { getDueReviewRecords, rebuildFsrsCardsFromLog } from '@/lib/fsrsEngine';
import { useAppStore, type SavedWordItem } from '@/store/useAppStore';
import { useScopedHotkeys } from '@/hooks/useScopedHotkeys';
import { WordLookupProvider, useWordLookup } from '@/components/WordPopover';
import { WordbookDrawer } from '@/components/WordbookDrawer';
import { PreStartModeGate } from '@/components/PreStartModeGate';
import { CalibrationModal } from '@/components/CalibrationModal';
import {
  ApiPromptModal,
  batchToGeneratorDraft,
  type ApiPromptInitialDraft,
} from '@/components/ApiPromptModal';
import { HistoryDrawer } from '@/components/HistoryDrawer';
import { BatchPlanModal } from '@/components/BatchPlanModal';
import { NuanceWorkbench } from '@/components/NuanceWorkbench';
import { QuickReviewModal } from '@/components/QuickReviewModal';
import { GuideModal } from '@/components/GuideModal';
import { ConnotationBadge } from '@/components/ConnotationBadge';
import { Part1Synonym } from '@/components/drill/Part1Synonym';
import { Part2Nuance } from '@/components/drill/Part2Nuance';
import { Part3Collocation } from '@/components/drill/Part3Collocation';
import { Part4Cloze } from '@/components/drill/Part4Cloze';
import { SetSummaryView } from '@/components/drill/SetSummaryView';
import { NuanceFocusWorkspace } from '@/components/drill/NuanceFocusWorkspace';

type ActiveModalOverlay =
  | 'none'
  | 'calibration'
  | 'api'
  | 'wordbook'
  | 'history'
  | 'batchPlan'
  | 'quickReview'
  | 'guide';

interface WorkbenchState {
  item: ClusterContrastItem;
  orderedPoolIds: string[];
  orderedSlotIds: string[];
  slotId: string;
  wordId: string;
}

function LexiCraftShell({ activeSet }: { activeSet: AnyVocabSetV2 }) {
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const currentBand = useAppStore((s) => s.currentBand);
  const setActiveSetId = useAppStore((s) => s.setActiveSetId);
  const wordbook = useAppStore((s) => s.wordbook);
  const practiceQueue = useAppStore((s) => s.practiceQueue);
  const attemptLog = useAppStore((s) => s.attemptLog);
  const recordAttempt = useAppStore((s) => s.recordAttempt);
  const recordAttemptsBatch = useAppStore((s) => s.recordAttemptsBatch);

  const dueCount = useMemo(
    () => getDueReviewRecords(rebuildFsrsCardsFromLog(attemptLog)).length,
    [attemptLog],
  );

  const { isLookupOpen, closeWordLookup, openWordLookup } = useWordLookup();

  // Strictly enforce single-modal policy (z-40)
  const [activeModal, setActiveModal] = useState<ActiveModalOverlay>('none');
  const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileRestartConfirm, setMobileRestartConfirm] = useState(false);
  const [apiDraft, setApiDraft] = useState<ApiPromptInitialDraft | null>(null);
  const [selectedForPlan, setSelectedForPlan] = useState<SavedWordItem[]>([]);

  // Non-modal right-hand Nuance Workbench (z-30) + focus-following hotkey region
  const [workbench, setWorkbench] = useState<WorkbenchState | null>(null);
  const [focusedRegion, setFocusedRegion] = useState<'drill' | 'workbench'>('drill');

  const standardSet = activeSet.kind === 'standard' ? activeSet : BUILTIN_DEMO_SETS[0];

  const [drillState, dispatch] = useReducer(drillReducer, standardSet, (set) =>
    createInitialDrillState(set, { blindMode: true, clozeMode: 'chips', autoStart: false }),
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#121417' : '#FAF8F4');
    }
  }, [theme]);

  useEffect(() => {
    setWorkbench(null);
    setFocusedRegion('drill');
    if (activeSet.kind === 'standard' && drillState.setId !== activeSet.id) {
      dispatch({
        type: 'RESET_SESSION',
        set: activeSet,
        blindMode: true,
        clozeMode: 'chips',
        autoStart: false,
      });
    }
  }, [activeSet, drillState.setId]);

  const handleRestartToGate = useCallback(() => {
    if (activeSet.kind !== 'standard') return;
    setRestartConfirmOpen(false);
    setMobileMenuOpen(false);
    setMobileRestartConfirm(false);
    setWorkbench(null);
    setFocusedRegion('drill');
    closeWordLookup();
    dispatch({
      type: 'RESET_SESSION',
      set: activeSet,
      sessionSeed: Date.now(),
      blindMode: drillState.blindMode,
      clozeMode: drillState.clozeMode,
      autoStart: false,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeSet, closeWordLookup, drillState.blindMode, drillState.clozeMode]);

  const handleOpenWorkbench = useCallback(
    (
      item: ClusterContrastItem,
      slotId?: string,
      explicitPoolIds?: string[],
      explicitSlotIds?: string[],
    ) => {
      const orderedPoolIds =
        explicitPoolIds ?? drillState.shuffledPoolIds[item.id] ?? item.pool.map((w) => w.id);
      const orderedSlotIds =
        explicitSlotIds ?? drillState.shuffledSlotIds[item.id] ?? item.slots.map((s) => s.id);
      const targetSlotId = slotId ?? orderedSlotIds[0] ?? item.slots[0]?.id ?? '';
      const targetSlot = item.slots.find((s) => s.id === targetSlotId) ?? item.slots[0];
      const defaultWordId = targetSlot?.correctWordId ?? orderedPoolIds[0] ?? '';

      setWorkbench({
        item,
        orderedPoolIds,
        orderedSlotIds,
        slotId: targetSlotId,
        wordId: defaultWordId,
      });
      setFocusedRegion('workbench');
    },
    [drillState.shuffledPoolIds, drillState.shuffledSlotIds],
  );

  const handleAnswerPart1 = useCallback(
    (questionId: string, optionId: string) => {
      if (activeSet.kind !== 'standard' || !drillState.sessionStarted || drillState.part1Answers[questionId]) {
        return;
      }
      const q = activeSet.part1_synonym.find((x) => x.id === questionId);
      if (!q) return;
      dispatch({ type: 'ANSWER_PART1', set: activeSet, questionId, optionId });
      const outcome = optionId === q.correctOptionId ? 'correct' : 'wrong';
      void recordAttempt(
        buildAttemptEvent({
          setId: activeSet.id,
          targetWord: q.targetWord,
          part: 'part1',
          questionId,
          mode: 'choice',
          outcome,
          submittedValue: optionId,
        }),
      );
    },
    [activeSet, drillState.part1Answers, drillState.sessionStarted, recordAttempt],
  );

  const handleSubmitContrastItem = useCallback(
    (itemId: string) => {
      if (activeSet.kind !== 'standard' || !drillState.sessionStarted || drillState.contrastSubmitted[itemId]) {
        return;
      }
      const p2Item = activeSet.part2_nuance.find((x) => x.id === itemId);
      const p3Item = activeSet.part3_collocation.find((x) => x.id === itemId);
      const item = p2Item ?? p3Item;
      if (!item) return;

      const selections = drillState.contrastSelections[itemId] ?? {};
      if (!item.slots.every((s) => Boolean(selections[s.id]))) return;

      const nextState = drillReducer(drillState, {
        type: 'SUBMIT_CONTRAST_ITEM',
        set: activeSet,
        itemId,
      });
      dispatch({ type: 'SUBMIT_CONTRAST_ITEM', set: activeSet, itemId });

      const poolById = new Map(item.pool.map((w) => [w.id, w.word]));
      const results = nextState.contrastResults[itemId] ?? {};
      const partKey = p2Item ? 'part2' : 'part3';

      const events = item.slots.map((slot) => {
        const res = results[slot.id];
        return buildAttemptEvent({
          setId: activeSet.id,
          targetWord: item.anchorWord,
          part: partKey,
          questionId: slot.id,
          mode: 'choice',
          outcome: res?.outcome ?? 'wrong',
          submittedValue: poolById.get(res?.selectedWordId ?? '') ?? '',
        });
      });
      void recordAttemptsBatch(events);
    },
    [activeSet, drillState, recordAttemptsBatch],
  );

  const handleSubmitCloze = useCallback(() => {
    if (activeSet.kind !== 'standard' || !drillState.sessionStarted || drillState.clozeSubmitted) {
      return;
    }
    const nextState = drillReducer(drillState, { type: 'SUBMIT_CLOZE', set: activeSet });
    dispatch({ type: 'SUBMIT_CLOZE', set: activeSet });

    const events = activeSet.part4_cloze.blanks.map((blank) => {
      const res = nextState.clozeResults[blank.index];
      return buildAttemptEvent({
        setId: activeSet.id,
        targetWord: blank.targetWord,
        part: 'part4',
        questionId: `blank_${blank.index}`,
        mode: res?.mode ?? 'choice',
        outcome: res?.outcome ?? 'wrong',
        submittedValue: res?.submittedValue ?? '',
      });
    });

    if (nextState.clozeRejectionResult) {
      events.push(
        buildAttemptEvent({
          setId: activeSet.id,
          targetWord: nextState.clozeRejectionResult.lemma,
          part: 'part4',
          questionId: `rejection_${nextState.clozeRejectionResult.lemma}`,
          mode: drillState.clozeMode === 'chips' ? 'choice' : 'typed',
          outcome: nextState.clozeRejectionResult.outcome,
          submittedValue:
            nextState.clozeRejectionResult.outcome === 'correct'
              ? '__excluded__'
              : `misplaced_blank_${nextState.clozeRejectionResult.misplacedBlankIndex}`,
        }),
      );
    }

    void recordAttemptsBatch(events);
  }, [activeSet, drillState, recordAttemptsBatch]);

  const anyModalOpen = activeModal !== 'none';

  useScopedHotkeys({
    enabled: !anyModalOpen && !restartConfirmOpen && !mobileMenuOpen,
    onEscape: isLookupOpen
      ? closeWordLookup
      : workbench
        ? () => {
            setWorkbench(null);
            setFocusedRegion('drill');
          }
        : undefined,
    onKeyN: () => {
      if (isLookupOpen) return;
      if (workbench) {
        setWorkbench(null);
        setFocusedRegion('drill');
        return;
      }
      if (activeSet.kind === 'standard' && drillState.sessionStarted) {
        if (drillState.activePart === 'part2' || drillState.activePart === 'part3') {
          const list =
            drillState.activePart === 'part2'
              ? activeSet.part2_nuance
              : activeSet.part3_collocation;
          const submittedItems = list.filter((g) => drillState.contrastSubmitted[g.id]);
          const latest = submittedItems[submittedItems.length - 1];
          if (latest) {
            handleOpenWorkbench(latest);
          }
        }
      }
    },
    onNumberKey: (num) => {
      if (isLookupOpen) return;
      const idx = num - 1;
      // Focus-following 1-4 hotkeys: when non-modal workbench has focus, swap its candidate word
      if (workbench && focusedRegion === 'workbench') {
        const wId = workbench.orderedPoolIds[idx];
        if (wId) {
          setWorkbench((prev) => (prev ? { ...prev, wordId: wId } : null));
        }
        return;
      }
      if (activeSet.kind !== 'standard' || !drillState.sessionStarted) return;
      if (drillState.activePart === 'part1') {
        const nextQ = activeSet.part1_synonym.find((q) => !drillState.part1Answers[q.id]);
        if (!nextQ) return;
        const optIds = drillState.shuffledOptions[nextQ.id] ?? nextQ.options.map((o) => o.id);
        if (optIds[idx]) handleAnswerPart1(nextQ.id, optIds[idx]);
      } else if (drillState.activePart === 'part2' || drillState.activePart === 'part3') {
        const list =
          drillState.activePart === 'part2'
            ? activeSet.part2_nuance
            : activeSet.part3_collocation;
        const nextGrp = list.find((g) => !drillState.contrastSubmitted[g.id]);
        if (!nextGrp) return;
        const poolIds = drillState.shuffledPoolIds[nextGrp.id] ?? nextGrp.pool.map((w) => w.id);
        if (poolIds[idx]) {
          dispatch({
            type: 'SELECT_CONTRAST_WORD',
            itemId: nextGrp.id,
            wordId: poolIds[idx],
          });
        }
      }
    },
    onEnter: () => {
      if (activeSet.kind !== 'standard' || isLookupOpen || Boolean(workbench)) return;
      if (!drillState.sessionStarted) {
        dispatch({ type: 'START_SESSION' });
        return;
      }
      if (drillState.activePart === 'part1') {
        if (activeSet.part1_synonym.every((q) => Boolean(drillState.part1Answers[q.id]))) {
          dispatch({ type: 'SET_PART', part: 'part2' });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
      if (drillState.activePart === 'part2' || drillState.activePart === 'part3') {
        const list =
          drillState.activePart === 'part2'
            ? activeSet.part2_nuance
            : activeSet.part3_collocation;
        const nextGrp = list.find((g) => !drillState.contrastSubmitted[g.id]);
        if (nextGrp) {
          const selections = drillState.contrastSelections[nextGrp.id] ?? {};
          if (nextGrp.slots.every((s) => Boolean(selections[s.id]))) {
            handleSubmitContrastItem(nextGrp.id);
          }
          return;
        }
        // All groups in this Part already submitted -> Enter advances once reader is ready
        dispatch({
          type: 'SET_PART',
          part: drillState.activePart === 'part2' ? 'part3' : 'part4',
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (drillState.activePart === 'part4' && drillState.clozeSubmitted) {
        dispatch({ type: 'SET_PART', part: 'summary' });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
  });

  const summary = useMemo(() => computeDrillSummary(standardSet, drillState), [standardSet, drillState]);
  const progressPct =
    activeSet.kind === 'standard'
      ? Math.round((summary.overallAnswered / summary.overallTotal) * 100)
      : 0;

  const activeBandMeta = BAND_DISPLAY_META[activeSet.meta.band];
  const userBandMeta = BAND_DISPLAY_META[currentBand];

  const tabs: { key: DrillPartKey; num: string; label: string; done: boolean }[] = [
    {
      key: 'part1',
      num: '01',
      label: '近义选义',
      done: summary.parts.part1.answered === summary.parts.part1.total,
    },
    {
      key: 'part2',
      num: '02',
      label: '多空辨析',
      done: summary.parts.part2.answered === summary.parts.part2.total,
    },
    {
      key: 'part3',
      num: '03',
      label: '搭配对照',
      done: summary.parts.part3.answered === summary.parts.part3.total,
    },
    {
      key: 'part4',
      num: '04',
      label: '4+1 完形',
      done: drillState.clozeSubmitted,
    },
    {
      key: 'summary',
      num: '05',
      label: '结算复盘',
      done: summary.completedAll,
    },
  ];

  const switchPart = useCallback((part: DrillPartKey) => {
    if (part !== 'part2' && part !== 'part3') {
      setWorkbench(null);
      setFocusedRegion('drill');
    }
    dispatch({ type: 'SET_PART', part });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openGeneratorWithDraft = (draft: ApiPromptInitialDraft | null) => {
    setApiDraft(draft);
    setActiveModal('api');
  };

  const handleGenerateQueuedBatch = (batchId: string) => {
    const batch = practiceQueue.find((b) => b.id === batchId);
    if (!batch) return;
    openGeneratorWithDraft(batchToGeneratorDraft(batch, currentBand));
  };

  const showBlurGate = activeSet.kind === 'standard' && !drillState.sessionStarted;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Minimalist Editorial Masthead (z-30 so top navigation stays usable even while PreStartModeGate blurs workspace) */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md safe-pt"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-paper) 88%, transparent)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="mx-auto flex h-[52px] max-w-6xl items-center justify-between gap-1.5 sm:gap-2 px-3 sm:px-6">
          {/* Brand + Calibration Trigger */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap">
              <BookOpen className="h-[18px] w-[18px] sm:h-5 sm:w-5 shrink-0" />
              <span className="font-editorial text-[18px] sm:text-xl font-semibold tracking-tight">
                LexiCraft
              </span>
            </div>
            <span
              className="hidden sm:inline-block h-4 w-px shrink-0"
              style={{ backgroundColor: 'var(--border-strong)' }}
            />
            <button
              type="button"
              onClick={() => setActiveModal('calibration')}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 sm:gap-1.5 rounded-md border px-1.5 sm:px-2 py-1 font-mono-code text-[11px] font-medium transition-colors hover:opacity-85 cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
              }}
              title={`当前推荐档位：${userBandMeta.label}，点击进行 Meara 词汇表自检测`}
            >
              <BarChart3 className="h-3 w-3 shrink-0" />
              <span className="sm:hidden">{activeBandMeta.shortLabel.split(' · ')[1] ?? activeBandMeta.shortLabel}</span>
              <span className="hidden sm:inline">{activeBandMeta.shortLabel}</span>
              <span className="hidden md:inline opacity-70">· 自检定级</span>
            </button>
          </div>

          {/* Utility controls */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Read-only locked mode pill (standard active drill only) */}
            {activeSet.kind === 'standard' && drillState.sessionStarted && (
              <div
                className="hidden xl:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
                title="本轮两项模式已锁定；如需切换请点击重开"
              >
                <Lock className="h-3 w-3 shrink-0" style={{ color: 'var(--ink-muted)' }} />
                <span className="inline-flex items-center gap-1">
                  {drillState.blindMode ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  {drillState.blindMode ? '盲刷' : '词卡'}
                </span>
                <span style={{ color: 'var(--border-strong)' }}>·</span>
                <span className="inline-flex items-center gap-1">
                  {drillState.clozeMode === 'chips' ? (
                    <LayoutGrid className="h-3 w-3" />
                  ) : (
                    <Keyboard className="h-3 w-3" />
                  )}
                  {drillState.clozeMode === 'chips' ? '7选5' : '手打'}
                </span>
              </div>
            )}

            {/* Restart / Switch Mode trigger (desktop bar; moved into mobile overflow menu on < sm) */}
            {activeSet.kind === 'standard' &&
              drillState.sessionStarted &&
              (summary.overallAnswered > 0 ? (
                <Popover.Root open={restartConfirmOpen} onOpenChange={setRestartConfirmOpen}>
                  <Popover.Trigger asChild>
                    <button
                      type="button"
                      className="hidden sm:inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium cursor-pointer"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--ink-secondary)',
                      }}
                      title="重开本轮并重新选择训练模式"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                      <span>重开</span>
                    </button>
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content
                      align="end"
                      sideOffset={8}
                      className="z-40 w-64 rounded-xl border p-3.5 space-y-3 outline-none"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        boxShadow: 'var(--shadow-popover)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      <p className="text-xs zh-rationale" style={{ color: 'var(--ink-secondary)' }}>
                        重开将清空当前进度（{summary.overallAnswered}/{summary.overallTotal}），重新洗牌并返回模式锁定遮罩。确认重开吗？
                      </p>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setRestartConfirmOpen(false)}
                          className="rounded-lg border px-2.5 py-1 text-xs cursor-pointer"
                          style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-secondary)' }}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={handleRestartToGate}
                          className="rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--ink-primary)', color: 'var(--ink-inverse)' }}
                        >
                          确认重开
                        </button>
                      </div>
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
              ) : (
                <button
                  type="button"
                  onClick={handleRestartToGate}
                  className="hidden sm:inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--ink-secondary)',
                  }}
                  title="返回模式锁定遮罩"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span>重选模式</span>
                </button>
              ))}

            {/* Offline FSRS Quick Review */}
            <button
              type="button"
              onClick={() => setActiveModal('quickReview')}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              style={{
                borderColor: dueCount > 0 ? 'var(--grade-near-border)' : 'var(--border-hairline)',
                backgroundColor: dueCount > 0 ? 'var(--grade-near-bg)' : 'var(--bg-surface)',
                color: 'var(--ink-primary)',
              }}
              title="零 API 离线 FSRS 间隔复习速刷"
              aria-label="离线到期速刷"
            >
              <CalendarClock
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: dueCount > 0 ? 'var(--grade-near)' : 'var(--ink-secondary)' }}
              />
              <span className="hidden sm:inline">到期速刷</span>
              {dueCount > 0 && (
                <span
                  className="font-mono-code rounded-full px-1.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--grade-near)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  {dueCount}
                </span>
              )}
            </button>

            {/* History & Sets Library */}
            <button
              type="button"
              onClick={() => setActiveModal('history')}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--ink-primary)',
              }}
              title="切换内置/自定义题组与错题复盘"
              aria-label="题组库与错题"
            >
              <History className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">题组库</span>
              {practiceQueue.length > 0 && (
                <span
                  className="font-mono-code rounded-full px-1.5 text-[10px]"
                  style={{ backgroundColor: 'var(--cue-bg)', color: 'var(--cue-text)' }}
                >
                  {practiceQueue.length}
                </span>
              )}
            </button>

            {/* AI Generator / BYOK / Prompt Studio (desktop bar) */}
            <button
              type="button"
              onClick={() => openGeneratorWithDraft({ tab: 'generate', band: currentBand })}
              className="hidden sm:inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--ink-primary)',
              }}
              title="BYOK API 配置、AI 出题、Prompt 工坊与手动 JSON 导入"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--cue-text)' }} />
              <span>AI 出题</span>
            </button>

            {/* Wordbook Drawer */}
            <button
              type="button"
              onClick={() => setActiveModal('wordbook')}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--ink-primary)',
              }}
              aria-label="生词本"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">生词本</span>
              {wordbook.length > 0 && (
                <span
                  className="font-mono-code rounded-full px-1.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  {wordbook.length}
                </span>
              )}
            </button>

            {/* Theme Toggle (desktop bar) */}
            <button
              type="button"
              onClick={toggleTheme}
              className="hidden sm:inline-flex shrink-0 rounded-lg border p-1.5 transition-colors hover:opacity-80 cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--ink-secondary)',
              }}
              title={theme === 'light' ? '切换夜间模式' : '切换日间模式'}
              aria-label="切换浅色或深色主题"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            {/* Separated Usage Guide (desktop bar) */}
            <button
              type="button"
              onClick={() => setActiveModal('guide')}
              className="hidden sm:inline-flex shrink-0 rounded-lg border p-1.5 transition-colors hover:opacity-80 cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--ink-secondary)',
              }}
              title="使用指南与规则说明"
              aria-label="打开使用指南"
            >
              <HelpCircle className="h-4 w-4" />
            </button>

            {/* Mobile Overflow Menu (< sm only) */}
            <Popover.Root
              open={mobileMenuOpen}
              onOpenChange={(open) => {
                setMobileMenuOpen(open);
                if (!open) setMobileRestartConfirm(false);
              }}
            >
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="sm:hidden inline-flex shrink-0 items-center justify-center rounded-lg border p-1.5 transition-colors hover:opacity-85 cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--ink-primary)',
                  }}
                  aria-label="更多操作"
                  title="更多操作"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="end"
                  sideOffset={8}
                  collisionPadding={12}
                  className="z-40 w-56 rounded-xl border p-1.5 space-y-1 outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    boxShadow: 'var(--shadow-popover)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  {activeSet.kind === 'standard' && drillState.sessionStarted && (
                    <div
                      className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px]"
                      style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
                    >
                      <Lock className="h-3 w-3 shrink-0" style={{ color: 'var(--ink-muted)' }} />
                      <span>
                        {drillState.blindMode ? '盲刷' : '词卡'} ·{' '}
                        {drillState.clozeMode === 'chips' ? '7选5' : '手打'}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openGeneratorWithDraft({ tab: 'generate', band: currentBand });
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:opacity-80 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--cue-text)' }} />
                    <span>AI 出题 / 导入 JSON</span>
                  </button>

                  {activeSet.kind === 'standard' &&
                    drillState.sessionStarted &&
                    (summary.overallAnswered > 0 ? (
                      mobileRestartConfirm ? (
                        <div
                          className="rounded-lg border p-2 space-y-2"
                          style={{
                            borderColor: 'var(--border-strong)',
                            backgroundColor: 'var(--bg-paper)',
                          }}
                        >
                          <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                            清空 {summary.overallAnswered}/{summary.overallTotal} 进度并重选模式？
                          </p>
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setMobileRestartConfirm(false)}
                              className="rounded border px-2 py-1 text-[11px] cursor-pointer"
                              style={{
                                borderColor: 'var(--border-hairline)',
                                color: 'var(--ink-secondary)',
                              }}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={handleRestartToGate}
                              className="rounded px-2 py-1 text-[11px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: 'var(--ink-primary)',
                                color: 'var(--ink-inverse)',
                              }}
                            >
                              确认重开
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setMobileRestartConfirm(true)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:opacity-80 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          <span>重开并切换模式</span>
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={handleRestartToGate}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:opacity-80 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span>返回模式锁定</span>
                      </button>
                    ))}

                  <button
                    type="button"
                    onClick={() => {
                      toggleTheme();
                      setMobileMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:opacity-80 cursor-pointer"
                  >
                    {theme === 'light' ? (
                      <Moon className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Sun className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{theme === 'light' ? '切换夜间模式' : '切换日间模式'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setActiveModal('guide');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:opacity-80 cursor-pointer"
                  >
                    <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>使用指南</span>
                  </button>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
        </div>

        {/* Hairline progress bar */}
        <div className="h-[2px] w-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div
            className="h-full transition-all duration-300"
            style={{
              width: `${progressPct}%`,
              backgroundColor: 'var(--ink-primary)',
            }}
          />
        </div>
      </header>

      {/* Main Editorial Workspace (shifts cleanly left when non-modal NuanceWorkbench is open on desktop) */}
      <div
        className={`flex-1 transition-all duration-300 ${
          workbench ? 'workbench-split-active' : ''
        }`}
        onMouseDown={() => setFocusedRegion('drill')}
      >
        <main
          aria-hidden={showBlurGate}
          className={`mx-auto w-full max-w-4xl px-3.5 sm:px-6 pt-5 sm:pt-8 pb-[max(5rem,calc(env(safe-area-inset-bottom,0px)+3.5rem))] transition-all duration-300 ${
            showBlurGate ? 'blur-[8px] opacity-55 pointer-events-none select-none' : ''
          }`}
        >
        <div className="mb-5 sm:mb-6">
          <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
            <span className="font-mono-code uppercase tracking-wider">{activeSet.meta.topic}</span>
            <span>·</span>
            <span>
              约 {activeSet.meta.estimatedMinutes} 分钟
              {activeSet.kind === 'standard' ? ` · ${summary.overallTotal} 分` : ' · 近义专练'}
            </span>
          </div>
          <h1 className="font-editorial mt-1 text-2xl sm:text-[34px] font-semibold leading-tight tracking-tight">
            {activeSet.meta.title}
          </h1>
        </div>

        {activeSet.kind === 'nuance' ? (
          <NuanceFocusWorkspace set={activeSet} onOpenWorkbench={handleOpenWorkbench} />
        ) : (
          <>
            {drillState.sessionStarted && !drillState.blindMode && (
              <div
                className="mb-6 rounded-xl border p-4"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div className="mb-2.5 flex items-center justify-between">
                  <span
                    className="font-mono-code text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    目标词卡 · 点击查详释
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeSet.targetWords.map((w) => (
                    <button
                      key={w.lemma}
                      type="button"
                      onClick={(e) => openWordLookup(w.word, e.currentTarget)}
                      className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors hover:opacity-85 cursor-pointer"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-paper)',
                      }}
                    >
                      <span className="font-editorial text-[15px] font-semibold">{w.word}</span>
                      <span className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                        {w.zhGloss.split('；')[0]}
                      </span>
                      <ConnotationBadge level={w.connotationLevel} compact />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Review nav bar stays hidden during linear drilling and unlocks once the set is complete / in summary */}
            {(summary.completedAll || drillState.activePart === 'summary') && (
              <nav className="mb-8 flex gap-1.5 overflow-x-auto pb-1" aria-label="题组复盘导航">
                {tabs.map((tab) => {
                  const active = drillState.activePart === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => switchPart(tab.key)}
                      className="inline-flex shrink-0 items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-surface)',
                        borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                        color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                      }}
                    >
                      <span className="font-mono-code opacity-70">{tab.num}</span>
                      <span>{tab.label}</span>
                      {tab.done && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: active ? 'var(--ink-inverse)' : 'var(--grade-correct)',
                          }}
                          aria-label="已完成"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            )}

            {drillState.activePart === 'part1' && (
              <Part1Synonym
                set={activeSet}
                state={drillState}
                onAnswer={handleAnswerPart1}
                onNextPart={() => switchPart('part2')}
              />
            )}

            {drillState.activePart === 'part2' && (
              <Part2Nuance
                set={activeSet}
                state={drillState}
                onSelectSlot={(itemId, slotId) =>
                  dispatch({ type: 'SELECT_CONTRAST_SLOT', itemId, slotId })
                }
                onSelectWord={(itemId, wordId, slotId) =>
                  dispatch({ type: 'SELECT_CONTRAST_WORD', itemId, wordId, slotId })
                }
                onClearSlot={(itemId, slotId) =>
                  dispatch({ type: 'CLEAR_CONTRAST_SLOT', itemId, slotId })
                }
                onSubmitItem={handleSubmitContrastItem}
                onOpenWorkbench={handleOpenWorkbench}
                onNextPart={() => switchPart('part3')}
              />
            )}

            {drillState.activePart === 'part3' && (
              <Part3Collocation
                set={activeSet}
                state={drillState}
                onSelectSlot={(itemId, slotId) =>
                  dispatch({ type: 'SELECT_CONTRAST_SLOT', itemId, slotId })
                }
                onSelectWord={(itemId, wordId, slotId) =>
                  dispatch({ type: 'SELECT_CONTRAST_WORD', itemId, wordId, slotId })
                }
                onClearSlot={(itemId, slotId) =>
                  dispatch({ type: 'CLEAR_CONTRAST_SLOT', itemId, slotId })
                }
                onSubmitItem={handleSubmitContrastItem}
                onOpenWorkbench={handleOpenWorkbench}
                onNextPart={() => switchPart('part4')}
              />
            )}

            {drillState.activePart === 'part4' && (
              <Part4Cloze
                set={activeSet}
                state={drillState}
                onSelectBlank={(blankIndex) =>
                  dispatch({ type: 'SELECT_ACTIVE_BLANK', blankIndex })
                }
                onAssignChip={(wordBankId) =>
                  dispatch({ type: 'ASSIGN_CHIP_AUTO', wordBankId })
                }
                onClearBlank={(blankIndex) =>
                  dispatch({ type: 'CLEAR_CLOZE_BLANK', blankIndex })
                }
                onSetTyped={(blankIndex, value) =>
                  dispatch({ type: 'SET_CLOZE_TYPED', blankIndex, value })
                }
                onSubmitCloze={handleSubmitCloze}
                onGoSummary={() => switchPart('summary')}
              />
            )}

            {drillState.activePart === 'summary' && (
              <SetSummaryView
                set={activeSet}
                state={drillState}
                onRestart={handleRestartToGate}
              />
            )}
          </>
        )}
        </main>
      </div>

      {/* Non-Modal Right-Hand Split-Drawer Nuance Workbench (z-30, leaves drill scrollable & interactive) */}
      <AnimatePresence>
        {workbench && !showBlurGate && (
          <NuanceWorkbench
            item={workbench.item}
            orderedPoolIds={workbench.orderedPoolIds}
            orderedSlotIds={workbench.orderedSlotIds}
            selectedSlotId={workbench.slotId}
            selectedWordId={workbench.wordId}
            isFocusedRegion={focusedRegion === 'workbench'}
            onFocusRegion={() => setFocusedRegion('workbench')}
            onSelectSlot={(slotId) =>
              setWorkbench((prev) => {
                if (!prev) return null;
                const s = prev.item.slots.find((x) => x.id === slotId);
                return {
                  ...prev,
                  slotId,
                  wordId: s?.correctWordId ?? prev.wordId,
                };
              })
            }
            onSelectWord={(wordId) =>
              setWorkbench((prev) => (prev ? { ...prev, wordId } : null))
            }
            onClose={() => {
              setWorkbench(null);
              setFocusedRegion('drill');
            }}
          />
        )}
      </AnimatePresence>

      {/* Pre-Start Blur Overlay Gate (strictly hides when another z-40 modal is open so user can calibrate / import first) */}
      <AnimatePresence>
        {showBlurGate && !anyModalOpen && (
          <PreStartModeGate
            set={activeSet}
            totalPoints={summary.overallTotal}
            blindMode={drillState.blindMode}
            clozeMode={drillState.clozeMode}
            onChangeBlindMode={(blind) =>
              dispatch({ type: 'TOGGLE_BLIND_MODE', blindMode: blind })
            }
            onChangeClozeMode={(mode) => dispatch({ type: 'SET_CLOZE_MODE', mode })}
            onStart={() => dispatch({ type: 'START_SESSION' })}
          />
        )}
      </AnimatePresence>

      {/* Single-Modal z-40 Overlays */}
      <CalibrationModal
        open={activeModal === 'calibration'}
        onOpenChange={(o) => setActiveModal(o ? 'calibration' : 'none')}
        onOpenGeneratorForBand={(band: DifficultyBand) =>
          openGeneratorWithDraft({ tab: 'generate', band })
        }
      />

      <ApiPromptModal
        open={activeModal === 'api'}
        onOpenChange={(o) => setActiveModal(o ? 'api' : 'none')}
        initialDraft={apiDraft}
        onSetCreated={(setId) => setActiveSetId(setId)}
      />

      <HistoryDrawer
        open={activeModal === 'history'}
        onOpenChange={(o) => setActiveModal(o ? 'history' : 'none')}
        onSelectSet={(setId) => setActiveSetId(setId)}
        onGenerateQueuedBatch={handleGenerateQueuedBatch}
      />

      <WordbookDrawer
        open={activeModal === 'wordbook'}
        onOpenChange={(o) => setActiveModal(o ? 'wordbook' : 'none')}
        onPlanSelectedWords={(words) => {
          setSelectedForPlan(words);
          setActiveModal('batchPlan');
        }}
      />

      <BatchPlanModal
        open={activeModal === 'batchPlan'}
        onOpenChange={(o) => setActiveModal(o ? 'batchPlan' : 'none')}
        selectedWords={selectedForPlan}
        onLaunchBatch={(batch) =>
          openGeneratorWithDraft(batchToGeneratorDraft(batch, currentBand))
        }
      />

      <QuickReviewModal
        open={activeModal === 'quickReview'}
        onOpenChange={(o) => setActiveModal(o ? 'quickReview' : 'none')}
      />

      <GuideModal
        open={activeModal === 'guide'}
        onOpenChange={(o) => setActiveModal(o ? 'guide' : 'none')}
      />
    </div>
  );
}

export default function App() {
  const hydrated = useAppStore((s) => s.hydrated);
  const hydrateFromIndexedDB = useAppStore((s) => s.hydrateFromIndexedDB);
  const activeSetId = useAppStore((s) => s.activeSetId);
  const customSets = useAppStore((s) => s.customSets);

  useEffect(() => {
    void hydrateFromIndexedDB();
  }, [hydrateFromIndexedDB]);

  if (!hydrated) {
    return (
      <div
        className="flex min-h-screen items-center justify-center gap-3 text-sm"
        style={{ backgroundColor: 'var(--bg-paper)', color: 'var(--ink-secondary)' }}
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="font-editorial text-base">正在载入词库…</span>
      </div>
    );
  }

  const allSets: AnyVocabSetV2[] = [...customSets, ...BUILTIN_DEMO_SETS];
  const activeSet = allSets.find((s) => s.id === activeSetId) ?? BUILTIN_DEMO_SETS[0];

  return (
    <WordLookupProvider activeSet={activeSet} allSets={allSets}>
      <LexiCraftShell activeSet={activeSet} />
    </WordLookupProvider>
  );
}
