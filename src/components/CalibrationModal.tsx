import { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  RotateCcw,
  X,
} from 'lucide-react';
import { BAND_DISPLAY_META, type DifficultyBand } from '@/schemas/vocabSet';
import {
  buildHighBandSpotCheck,
  evaluateCalibration,
  generateCalibrationDeck,
  type CalibrationReport,
  type SelfRating,
  type SpotCheckQuestion,
} from '@/lib/calibration';
import type { CalibrationWordItem } from '@/data/calibrationPool';
import { useAppStore } from '@/store/useAppStore';
import { BUILTIN_DEMO_SETS } from '@/data/demoSets';

interface CalibrationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenGeneratorForBand?: (band: DifficultyBand) => void;
}

type CalStage = 'intro' | 'deck' | 'spotcheck' | 'report';

const BAND_LIST: DifficultyBand[] = ['band1', 'band2', 'band3', 'band4'];

function ReportChart({
  report,
  onApplyAndSwitch,
  onRetake,
  onOpenGeneratorForBand,
}: {
  report: CalibrationReport;
  onApplyAndSwitch: (band: DifficultyBand) => void;
  onRetake: () => void;
  onOpenGeneratorForBand?: (band: DifficultyBand) => void;
}) {
  const recMeta = BAND_DISPLAY_META[report.recommendedBand];
  const hasBuiltInForRec = BUILTIN_DEMO_SETS.some((s) => s.meta.band === report.recommendedBand);

  const confidenceLabel =
    report.confidence === 'high'
      ? '高置信度'
      : report.confidence === 'medium'
        ? '中等置信度（抽样快测）'
        : '置信度偏低（建议复测）';

  return (
    <div className="space-y-5">
      {/* Validity warning if FA > 30% */}
      {!report.valid && (
        <div
          className="flex items-start gap-2.5 rounded-xl border p-4 text-xs zh-rationale"
          style={{
            borderColor: 'var(--grade-wrong-border)',
            backgroundColor: 'var(--grade-wrong-bg)',
            color: 'var(--grade-wrong)',
          }}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <div className="font-semibold">本次自检未通过伪词校验</div>
            <p style={{ color: 'var(--ink-primary)' }}>{report.invalidReason}</p>
          </div>
        </div>
      )}

      {/* Recommended Band Banner */}
      <div
        className="rounded-xl border p-5"
        style={{
          borderColor: 'var(--border-strong)',
          backgroundColor: 'var(--bg-paper)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono-code text-[11px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            ZPD Recommended Training Band
          </span>
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor:
                report.confidence === 'high'
                  ? 'var(--grade-correct-bg)'
                  : report.confidence === 'medium'
                    ? 'var(--grade-near-bg)'
                    : 'var(--grade-wrong-bg)',
              color:
                report.confidence === 'high'
                  ? 'var(--grade-correct)'
                  : report.confidence === 'medium'
                    ? 'var(--grade-near)'
                    : 'var(--grade-wrong)',
            }}
          >
            {confidenceLabel}
          </span>
        </div>

        <h3 className="font-editorial mt-1.5 text-2xl font-semibold">
          {recMeta.label}
        </h3>
        <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
          {recMeta.subtitle}
        </p>

        {/* Calibration transparency metrics */}
        <div
          className="mt-3.5 flex flex-wrap gap-x-5 gap-y-1 border-t pt-3 font-mono-code text-[11px]"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-muted)' }}
        >
          <span>伪词误报率 FA：{Math.round(report.falseAlarmRate * 100)}%（阈值 ≤30%）</span>
          <span>
            高档抽查：{report.spotCheckCorrect}/{report.spotCheckCount}
            {report.spotCheckCount > 0
              ? ` (${Math.round(report.spotCheckAccuracy * 100)}%)`
              : '（无秒认词）'}
          </span>
        </div>
      </div>

      {/* 4-Band Mastery Bar Chart: Solid segment + Wilson 95% whisker + stacked vague margin + PAV smoothed dot */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold">各档掌握率</span>
          <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--ink-primary)' }} />
              稳固 + 95% 区间
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm opacity-35" style={{ backgroundColor: 'var(--ink-primary)' }} />
              模糊余量
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--cue-underline)' }} />
              平滑校正
            </span>
          </div>
        </div>

        <div
          className="rounded-xl border p-4 space-y-4"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          {BAND_LIST.map((band) => {
            const b = report.bands[band];
            const meta = BAND_DISPLAY_META[band];
            const isRec = band === report.recommendedBand;
            const solidPct = Math.round(b.solidRate * 100);
            const vaguePct = Math.round(b.vagueMargin * 100);
            const ciLowPct = Math.round(b.wilsonLow * 100);
            const ciHighPct = Math.round(b.wilsonHigh * 100);
            const pavPct = Math.round(b.smoothedMastery * 100);

            return (
              <div key={band} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{meta.shortLabel}</span>
                    {isRec && (
                      <span
                        className="rounded px-1.5 py-0.5 font-mono-code text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--ink-primary)',
                          color: 'var(--ink-inverse)',
                        }}
                      >
                        推荐
                      </span>
                    )}
                  </div>
                  <div className="font-mono-code text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    稳固 {solidPct}% [{ciLowPct}–{ciHighPct}%] · 校正{' '}
                    <strong style={{ color: 'var(--ink-primary)' }}>{pavPct}%</strong>
                  </div>
                </div>

                {/* Bar track with 70% ZPD vertical guide */}
                <div
                  className="relative h-5 w-full rounded-md overflow-visible"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  {/* 70% ZPD threshold dashed line */}
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 z-10 border-l border-dashed"
                    style={{ left: '70%', borderColor: 'var(--border-strong)' }}
                    title="70% ZPD 推荐门槛"
                  />

                  {/* Solid-know bar */}
                  <div
                    className="absolute top-0 bottom-0 left-0 rounded-l-md transition-all"
                    style={{
                      width: `${solidPct}%`,
                      backgroundColor: 'var(--ink-primary)',
                      opacity: 0.85,
                    }}
                  />

                  {/* Stacked vague margin */}
                  {vaguePct > 0 && (
                    <div
                      className="absolute top-0 bottom-0 transition-all"
                      style={{
                        left: `${solidPct}%`,
                        width: `${Math.min(100 - solidPct, vaguePct)}%`,
                        backgroundColor: 'var(--ink-primary)',
                        opacity: 0.28,
                      }}
                    />
                  )}

                  {/* Wilson 95% CI whisker drawn strictly for the solid-know proportion */}
                  <div
                    className="pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 h-[2px]"
                    style={{
                      left: `${ciLowPct}%`,
                      width: `${Math.max(0, ciHighPct - ciLowPct)}%`,
                      backgroundColor: 'var(--grade-near)',
                    }}
                  >
                    <span
                      className="absolute left-0 top-1/2 -translate-y-1/2 h-2.5 w-[2px]"
                      style={{ backgroundColor: 'var(--grade-near)' }}
                    />
                    <span
                      className="absolute right-0 top-1/2 -translate-y-1/2 h-2.5 w-[2px]"
                      style={{ backgroundColor: 'var(--grade-near)' }}
                    />
                  </div>

                  {/* PAV smoothed mastery marker dot */}
                  <div
                    className="pointer-events-none absolute top-1/2 z-30 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                    style={{
                      left: `${pavPct}%`,
                      backgroundColor: 'var(--cue-underline)',
                      borderColor: 'var(--bg-surface)',
                    }}
                    title={`PAV 平滑掌握率：${pavPct}%`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Note for bands without built-in set yet */}
      {!hasBuiltInForRec && (
        <div
          className="rounded-lg border p-3 text-xs zh-rationale"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--ink-secondary)',
          }}
        >
          当前内置精编题组已覆盖 <strong>Band 2 (B2)</strong>、<strong>Band 3 (C1)</strong> 与 <strong>Band 4 (C2/GRE)</strong>。推荐档位为{' '}
          <strong>{recMeta.shortLabel}</strong>，可直接用 BYOK / Prompt 工坊一键生成该档题组，或先体验相近内置题组。
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <button
          type="button"
          onClick={onRetake}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--ink-secondary)',
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>重新随机抽池自检</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {!hasBuiltInForRec && onOpenGeneratorForBand && (
            <button
              type="button"
              onClick={() => onOpenGeneratorForBand(report.recommendedBand)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--ink-primary)',
                color: 'var(--ink-primary)',
              }}
            >
              <span>去生成 {recMeta.shortLabel} 新题组</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onApplyAndSwitch(report.recommendedBand)}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
            style={{
              backgroundColor: 'var(--ink-primary)',
              color: 'var(--ink-inverse)',
            }}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>
              {hasBuiltInForRec
                ? `应用档位并切至 ${recMeta.shortLabel} 内置题组`
                : `设为默认出题档位 (${recMeta.shortLabel})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function CalibrationModal({
  open,
  onOpenChange,
  onOpenGeneratorForBand,
}: CalibrationModalProps) {
  const existingReport = useAppStore((s) => s.calibrationReport);
  const setCalibrationReport = useAppStore((s) => s.setCalibrationReport);
  const setCurrentBand = useAppStore((s) => s.setCurrentBand);
  const setActiveSetId = useAppStore((s) => s.setActiveSetId);

  const [stage, setStage] = useState<CalStage>(() => (existingReport ? 'report' : 'intro'));
  const [deck, setDeck] = useState<CalibrationWordItem[]>([]);
  const [deckIndex, setDeckIndex] = useState(0);
  const [ratings, setRatings] = useState<Record<string, SelfRating>>({});
  const [spotQs, setSpotQs] = useState<SpotCheckQuestion[]>([]);
  const [spotIdx, setSpotIdx] = useState(0);
  const [spotAnswers, setSpotAnswers] = useState<Record<string, string>>({});
  const [latestReport, setLatestReport] = useState<CalibrationReport | null>(existingReport);

  useEffect(() => {
    if (open) {
      if (existingReport) {
        setLatestReport(existingReport);
        setStage('report');
      } else {
        setStage('intro');
      }
    }
  }, [open, existingReport]);

  const startFreshTest = useCallback(() => {
    const seed = Date.now();
    const newDeck = generateCalibrationDeck(seed);
    setDeck(newDeck);
    setDeckIndex(0);
    setRatings({});
    setSpotQs([]);
    setSpotIdx(0);
    setSpotAnswers({});
    setStage('deck');
  }, []);

  const finalizeCalibration = useCallback(
    (
      finalDeck: CalibrationWordItem[],
      finalRatings: Record<string, SelfRating>,
      finalSpotQs: SpotCheckQuestion[],
      finalSpotAnswers: Record<string, string>,
    ) => {
      const rep = evaluateCalibration({
        deck: finalDeck,
        ratings: finalRatings,
        spotQuestions: finalSpotQs,
        spotAnswers: finalSpotAnswers,
      });
      setLatestReport(rep);
      setCalibrationReport(rep);
      setStage('report');
    },
    [setCalibrationReport],
  );

  const handleRateCurrentWord = useCallback(
    (rating: SelfRating) => {
      const current = deck[deckIndex];
      if (!current) return;
      const nextRatings = { ...ratings, [current.id]: rating };
      setRatings(nextRatings);

      if (deckIndex + 1 < deck.length) {
        setDeckIndex(deckIndex + 1);
      } else {
        // Proceed to high-band biased spot-check (up to 4 items)
        const qs = buildHighBandSpotCheck(deck, nextRatings, Date.now());
        if (qs.length === 0) {
          finalizeCalibration(deck, nextRatings, [], {});
        } else {
          setSpotQs(qs);
          setSpotIdx(0);
          setSpotAnswers({});
          setStage('spotcheck');
        }
      }
    },
    [deck, deckIndex, ratings, finalizeCalibration],
  );

  const handleAnswerSpotCheck = useCallback(
    (chosenGloss: string) => {
      const currentQ = spotQs[spotIdx];
      if (!currentQ) return;
      const nextSpotAnswers = { ...spotAnswers, [currentQ.wordId]: chosenGloss };
      setSpotAnswers(nextSpotAnswers);

      if (spotIdx + 1 < spotQs.length) {
        setSpotIdx(spotIdx + 1);
      } else {
        finalizeCalibration(deck, ratings, spotQs, nextSpotAnswers);
      }
    },
    [spotQs, spotIdx, spotAnswers, deck, ratings, finalizeCalibration],
  );

  // Scoped keyboard shortcuts inside calibration dialog
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (stage === 'deck') {
        if (e.key === '1') {
          e.preventDefault();
          handleRateCurrentWord('know');
        } else if (e.key === '2') {
          e.preventDefault();
          handleRateCurrentWord('vague');
        } else if (e.key === '3') {
          e.preventDefault();
          handleRateCurrentWord('unknown');
        } else if (e.key === 'Backspace' && deckIndex > 0) {
          e.preventDefault();
          setDeckIndex((i) => Math.max(0, i - 1));
        }
      } else if (stage === 'spotcheck') {
        const currentQ = spotQs[spotIdx];
        if (!currentQ) return;
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < currentQ.options.length) {
          e.preventDefault();
          handleAnswerSpotCheck(currentQ.options[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, stage, deckIndex, spotQs, spotIdx, handleRateCurrentWord, handleAnswerSpotCheck]);

  const handleApplyAndSwitch = (band: DifficultyBand) => {
    setCurrentBand(band);
    const matchingBuiltin = BUILTIN_DEMO_SETS.find((s) => s.meta.band === band);
    if (matchingBuiltin) {
      setActiveSetId(matchingBuiltin.id);
    }
    onOpenChange(false);
  };

  const currentCard = deck[deckIndex];
  const currentSpot = spotQs[spotIdx];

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
          {/* Modal Header */}
          <div
            className="mb-5 flex items-center justify-between border-b pb-4"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center gap-2.5">
              <BarChart3 className="h-5 w-5" />
              <Dialog.Title className="font-editorial text-xl font-semibold">
                词汇表自检测与难度定级
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="关闭定级窗口"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* STAGE 1: INTRO */}
          {stage === 'intro' && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2 text-xs">
                {['50 词 · 约 50 秒', '含仿真伪词', '高档 4 题抽查'].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-lg border px-3 py-1.5"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={startFreshTest}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  <span>开始自检</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STAGE 2: 50-WORD RAPID DECK */}
          {stage === 'deck' && currentCard && (
            <div className="space-y-6">
              <div className="space-y-2">
                <div className="flex items-center justify-between font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                  <span>STEP 1 / 2 · 快速自评（含伪词防高估校验）</span>
                  <span>
                    {deckIndex + 1} / {deck.length}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-150"
                    style={{
                      width: `${Math.round(((deckIndex + 1) / deck.length) * 100)}%`,
                      backgroundColor: 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              {/* Word showcase */}
              <div
                className="flex flex-col items-center justify-center rounded-2xl border py-12 px-6 text-center"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-paper)',
                }}
              >
                <span className="font-mono-code rounded px-2 py-0.5 text-xs mb-2" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}>
                  {currentCard.pos}
                </span>
                <div className="font-editorial text-4xl sm:text-5xl font-semibold tracking-tight">
                  {currentCard.word}
                </div>
              </div>

              {/* 3 rating buttons */}
              <div className="grid grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => handleRateCurrentWord('know')}
                  className="flex flex-col items-center gap-1 rounded-xl border p-4 transition-colors hover:opacity-90 cursor-pointer"
                  style={{
                    borderColor: 'var(--grade-correct-border)',
                    backgroundColor: 'var(--grade-correct-bg)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <span className="text-sm font-semibold">秒认 · 确知词义</span>
                  <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    快捷键 [1]
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleRateCurrentWord('vague')}
                  className="flex flex-col items-center gap-1 rounded-xl border p-4 transition-colors hover:opacity-90 cursor-pointer"
                  style={{
                    borderColor: 'var(--grade-near-border)',
                    backgroundColor: 'var(--grade-near-bg)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <span className="text-sm font-semibold">眼熟 · 印象模糊</span>
                  <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    快捷键 [2]
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleRateCurrentWord('unknown')}
                  className="flex flex-col items-center gap-1 rounded-xl border p-4 transition-colors hover:opacity-90 cursor-pointer"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-paper)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <span className="text-sm font-semibold">陌生 · 不认识</span>
                  <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    快捷键 [3]
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--ink-muted)' }}>
                <button
                  type="button"
                  disabled={deckIndex === 0}
                  onClick={() => setDeckIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>撤回上一词 (Backspace)</span>
                </button>
                <span>诚实作答最准</span>
              </div>
            </div>
          )}

          {/* STAGE 3: 4-ITEM HIGH-BAND SPOT CHECK */}
          {stage === 'spotcheck' && currentSpot && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                  <span>STEP 2 / 2 · 高档“秒认”词释义抽查验证</span>
                  <span>
                    {spotIdx + 1} / {spotQs.length}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.round(((spotIdx + 1) / spotQs.length) * 100)}%`,
                      backgroundColor: 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              <div
                className="rounded-xl border p-6 text-center"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
              >
                <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {currentSpot.pos}
                </span>
                <div className="font-editorial mt-1 text-3xl font-semibold">
                  {currentSpot.word}
                </div>
                <p className="mt-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  选出正确释义 · 快捷键 1–4
                </p>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {currentSpot.options.map((opt, idx) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleAnswerSpotCheck(opt)}
                    className="flex items-center gap-3 rounded-xl border px-4 py-3.5 text-left text-sm transition-colors hover:opacity-85 cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-paper)',
                    }}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono-code text-xs"
                      style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}
                    >
                      {idx + 1}
                    </span>
                    <span>{opt}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* STAGE 4: REPORT */}
          {stage === 'report' && latestReport && (
            <ReportChart
              report={latestReport}
              onApplyAndSwitch={handleApplyAndSwitch}
              onRetake={startFreshTest}
              onOpenGeneratorForBand={
                onOpenGeneratorForBand
                  ? (b) => {
                      onOpenChange(false);
                      onOpenGeneratorForBand(b);
                    }
                  : undefined
              }
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
