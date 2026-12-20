import { useMemo } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Check,
  Clock,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react';
import { BAND_DISPLAY_META, type VocabSetV2 } from '@/schemas/vocabSet';
import type { AttemptOutcome } from '@/storage/db';
import type { DrillSessionState } from '@/lib/drillReducer';
import { computeDrillSummary } from '@/lib/drillReducer';
import {
  computeDynamicBandAdvice,
  formatRelativeDue,
  rebuildFsrsCardsFromLog,
} from '@/lib/fsrsEngine';
import { ConnotationBadge } from '@/components/ConnotationBadge';
import { Part5SentenceLab } from '@/components/drill/Part5SentenceLab';
import { speakEnglishWord } from '@/lib/speech';
import { useAppStore } from '@/store/useAppStore';
import { normalizeWordToken } from '@/lib/lemmatizer';
import { BUILTIN_DEMO_SETS } from '@/data/demoSets';

interface SetSummaryViewProps {
  set: VocabSetV2;
  state: DrillSessionState;
  onRestart: () => void;
}

function OutcomeDot({ outcome }: { outcome: AttemptOutcome | null }) {
  if (outcome === null) {
    return (
      <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
        —
      </span>
    );
  }
  if (outcome === 'correct') {
    return (
      <span
        className="inline-flex h-6 w-6 items-center justify-center rounded-full"
        style={{
          backgroundColor: 'var(--grade-correct-bg)',
          color: 'var(--grade-correct)',
        }}
        title="正确"
      >
        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
      </span>
    );
  }
  if (outcome === 'typo_near') {
    return (
      <span
        className="inline-flex h-6 w-6 items-center justify-center rounded-full font-mono-code text-xs font-bold"
        style={{
          backgroundColor: 'var(--grade-near-bg)',
          color: 'var(--grade-near)',
        }}
        title="拼写近似 / 词形提示"
      >
        ~
      </span>
    );
  }
  return (
    <span
      className="inline-flex h-6 w-6 items-center justify-center rounded-full"
      style={{
        backgroundColor: 'var(--grade-wrong-bg)',
        color: 'var(--grade-wrong)',
      }}
      title="错误"
    >
      <X className="h-3.5 w-3.5 stroke-[2.5]" />
    </span>
  );
}

function collectPoolPeers(set: VocabSetV2, lemma: string): string[] {
  const peers = new Set<string>();
  for (const grp of [...set.part2_nuance, ...set.part3_collocation]) {
    const words = grp.pool.map((w) => normalizeWordToken(w.word));
    if (words.includes(lemma)) {
      words.forEach((w) => {
        if (w !== lemma) peers.add(w);
      });
    }
  }
  return Array.from(peers);
}

export function SetSummaryView({ set, state, onRestart }: SetSummaryViewProps) {
  const summary = computeDrillSummary(set, state);
  const wordbook = useAppStore((s) => s.wordbook);
  const toggleWordbookItem = useAppStore((s) => s.toggleWordbookItem);
  const preferredAccent = useAppStore((s) => s.preferredAccent);
  const attemptLog = useAppStore((s) => s.attemptLog);
  const currentBand = useAppStore((s) => s.currentBand);
  const setCurrentBand = useAppStore((s) => s.setCurrentBand);
  const setActiveSetId = useAppStore((s) => s.setActiveSetId);

  const fsrsRecords = useMemo(() => rebuildFsrsCardsFromLog(attemptLog), [attemptLog]);
  const dynamicAdvice = useMemo(
    () => computeDynamicBandAdvice(attemptLog, currentBand),
    [attemptLog, currentBand],
  );

  const partRows = [
    { key: 'part1', label: 'Part 01 · 近义选义', data: summary.parts.part1 },
    { key: 'part2', label: 'Part 02 · 多空辨析', data: summary.parts.part2 },
    { key: 'part3', label: 'Part 03 · 搭配对照', data: summary.parts.part3 },
    { key: 'part4', label: 'Part 04 · 4+1 完形', data: summary.parts.part4 },
  ];

  return (
    <section className="space-y-8" aria-label="题组结算报告">
      {/* Hero scorecard */}
      <div
        className="rounded-xl border p-6 sm:p-8"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <span
              className="font-mono-code text-xs uppercase tracking-widest"
              style={{ color: 'var(--ink-muted)' }}
            >
              Session Report · {set.meta.title}
            </span>
            <h2 className="font-editorial mt-1.5 text-3xl font-semibold tracking-tight">
              综合得分 {summary.overallPoints} / {summary.overallTotal}
              <span
                className="ml-3 font-mono-code text-xl font-medium"
                style={{ color: 'var(--ink-secondary)' }}
              >
                ({Math.round(summary.overallAccuracy * 100)}%)
              </span>
            </h2>
            {!summary.completedAll && (
              <p className="mt-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                尚有未作答环节，可切回上方补做。
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onRestart}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
            style={{
              backgroundColor: 'var(--ink-primary)',
              color: 'var(--ink-inverse)',
            }}
          >
            <RotateCcw className="h-4 w-4" />
            <span>重洗池与空位再练</span>
          </button>
        </div>

        {/* 4-Part accuracy grid */}
        <div className="mt-6 grid gap-3 sm:grid-cols-4">
          {partRows.map((row) => (
            <div
              key={row.key}
              className="rounded-lg border p-3.5"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-paper)',
              }}
            >
              <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                {row.label}
              </div>
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="font-mono-code text-lg font-semibold">
                  {row.data.points}/{row.data.total}
                </span>
                <span className="font-mono-code text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  {Math.round(row.data.accuracy * 100)}%
                </span>
              </div>
              <div
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.round(row.data.accuracy * 100)}%`,
                    backgroundColor: 'var(--ink-primary)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Dynamic Band Adjustment Banner (rolling 2–3 set moving average) */}
      {(dynamicAdvice.action === 'level_up' || dynamicAdvice.action === 'level_down') && (
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-5"
          style={{
            borderColor:
              dynamicAdvice.action === 'level_up'
                ? 'var(--grade-correct-border)'
                : 'var(--grade-near-border)',
            backgroundColor:
              dynamicAdvice.action === 'level_up'
                ? 'var(--grade-correct-bg)'
                : 'var(--grade-near-bg)',
          }}
        >
          <div className="space-y-1 max-w-xl">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              {dynamicAdvice.action === 'level_up' ? (
                <ArrowUpRight className="h-4 w-4" style={{ color: 'var(--grade-correct)' }} />
              ) : (
                <ArrowDownRight className="h-4 w-4" style={{ color: 'var(--grade-near)' }} />
              )}
              <span>
                动态调档建议：{BAND_DISPLAY_META[dynamicAdvice.currentBand].shortLabel} →{' '}
                {BAND_DISPLAY_META[dynamicAdvice.suggestedBand].shortLabel}
              </span>
            </div>
            <p className="text-xs zh-rationale" style={{ color: 'var(--ink-secondary)' }}>
              {dynamicAdvice.reason}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCurrentBand(dynamicAdvice.suggestedBand);
              const builtinMatch = BUILTIN_DEMO_SETS.find(
                (s) => s.meta.band === dynamicAdvice.suggestedBand,
              );
              if (builtinMatch) {
                setActiveSetId(builtinMatch.id);
              }
            }}
            className="rounded-lg px-4 py-2 text-xs font-medium transition-opacity hover:opacity-90 cursor-pointer"
            style={{
              backgroundColor: 'var(--ink-primary)',
              color: 'var(--ink-inverse)',
            }}
          >
            采纳并切换至 {BAND_DISPLAY_META[dynamicAdvice.suggestedBand].shortLabel}
          </button>
        </div>
      )}

      {/* Per-Word Mastery Matrix */}
      <div
        className="rounded-xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div className="border-b px-6 py-4" style={{ borderColor: 'var(--border-hairline)' }}>
          <h3 className="font-editorial text-xl font-semibold">逐词掌握度与首答锚定</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr
                className="border-b text-xs font-mono-code uppercase"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-paper)',
                  color: 'var(--ink-muted)',
                }}
              >
                <th className="px-6 py-3 font-medium">目标词</th>
                <th className="px-4 py-3 font-medium text-center">首答锚定</th>
                <th className="px-4 py-3 font-medium text-center">P1 选义</th>
                <th className="px-4 py-3 font-medium text-center">P2/P3 对照组</th>
                <th className="px-4 py-3 font-medium text-center">P4 完形 / 排除</th>
                <th className="px-4 py-3 font-medium text-center">下次复习</th>
                <th className="px-6 py-3 font-medium text-right">生词本</th>
              </tr>
            </thead>
            <tbody>
              {summary.perWord.map((row) => {
                const entry = set.targetWords.find(
                  (w) => normalizeWordToken(w.lemma || w.word) === row.lemma,
                )!;
                const isSaved = wordbook.some((w) => w.lemma === row.lemma);
                const fsrsRec = fsrsRecords[row.lemma];

                return (
                  <tr
                    key={row.lemma}
                    className="border-b last:border-b-0"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <span className="font-editorial text-lg font-semibold">{row.word}</span>
                        <ConnotationBadge level={entry.connotationLevel} compact />
                      </div>
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                        {row.zhGloss}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <OutcomeDot outcome={row.firstEncounter} />
                    </td>
                    <td className="px-4 py-4 text-center">
                      <OutcomeDot outcome={row.part1} />
                    </td>
                    <td className="px-4 py-4 text-center">
                      {!row.contextSubmitted ? (
                        <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                          —
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono-code text-xs font-semibold"
                          style={{
                            backgroundColor:
                              row.contextCorrectCount === row.contextTotalCount
                                ? 'var(--grade-correct-bg)'
                                : 'var(--grade-wrong-bg)',
                            color:
                              row.contextCorrectCount === row.contextTotalCount
                                ? 'var(--grade-correct)'
                                : 'var(--grade-wrong)',
                          }}
                        >
                          {row.contextCorrectCount}/{row.contextTotalCount}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-center">
                      {row.part4Kind === 'rejection' ? (
                        row.part4 === null ? (
                          <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                            待测排除
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium"
                            style={{
                              backgroundColor:
                                row.part4 === 'correct'
                                  ? 'var(--grade-correct-bg)'
                                  : 'var(--grade-wrong-bg)',
                              color:
                                row.part4 === 'correct'
                                  ? 'var(--grade-correct)'
                                  : 'var(--grade-wrong)',
                            }}
                          >
                            {row.part4 === 'correct' ? '✓ 正确排除' : '✗ 误填'}
                          </span>
                        )
                      ) : (
                        <OutcomeDot outcome={row.part4} />
                      )}
                    </td>
                    <td className="px-4 py-4 text-center">
                      {fsrsRec ? (
                        <span
                          className="inline-flex items-center gap-1 font-mono-code text-[11px]"
                          style={{
                            color:
                              fsrsRec.card.due.getTime() <= Date.now()
                                ? 'var(--grade-near)'
                                : 'var(--ink-secondary)',
                          }}
                          title={`累计 FSRS 复习 ${fsrsRec.totalReviews} 次`}
                        >
                          <Clock className="h-3 w-3" />
                          {formatRelativeDue(fsrsRec.card.due)}
                        </span>
                      ) : (
                        <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                          待记录
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          toggleWordbookItem({
                            word: entry.word,
                            ipa: entry.ipa,
                            pos: entry.pos,
                            zhGloss: entry.zhGloss,
                            enGloss: entry.enGloss,
                            connotationLevel: entry.connotationLevel,
                            collocations: entry.collocations,
                            poolPeers: collectPoolPeers(set, row.lemma),
                            contextSentence: entry.example,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                        style={{
                          borderColor: isSaved ? 'var(--ink-primary)' : 'var(--border-hairline)',
                          backgroundColor: isSaved ? 'var(--ink-primary)' : 'var(--bg-paper)',
                          color: isSaved ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                        }}
                      >
                        {isSaved ? (
                          <>
                            <BookmarkCheck className="h-3.5 w-3.5" />
                            <span>已收藏</span>
                          </>
                        ) : (
                          <>
                            <Bookmark className="h-3.5 w-3.5" />
                            <span>收藏</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Optional Part 5 Active Output Lab */}
      <Part5SentenceLab set={set} />

      {/* Full Target Word Editorial Reference Cards */}
      <div className="space-y-3">
        <h3 className="font-editorial text-xl font-semibold">本组 5 词完整词卡复盘</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {set.targetWords.map((entry) => (
            <div
              key={entry.lemma}
              className="rounded-xl border p-5 space-y-2.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-editorial text-xl font-semibold">{entry.word}</span>
                    <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                      {entry.ipa}
                    </span>
                    <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
                      {entry.pos}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <ConnotationBadge level={entry.connotationLevel} />
                    <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {entry.register}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => speakEnglishWord(entry.word, preferredAccent)}
                  className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                  aria-label={`朗读 ${entry.word}`}
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>

              <div>
                <p className="text-sm font-medium">{entry.zhGloss}</p>
                <p className="font-editorial text-sm italic" style={{ color: 'var(--ink-secondary)' }}>
                  {entry.enGloss}
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {entry.collocations.map((col) => (
                  <span
                    key={col}
                    className="rounded px-2 py-0.5 font-editorial text-xs"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {col}
                  </span>
                ))}
              </div>

              <div className="rounded-lg p-3 text-xs" style={{ backgroundColor: 'var(--bg-paper)' }}>
                <p className="font-editorial text-[14.5px] leading-relaxed">“{entry.example}”</p>
                <p className="mt-1 zh-rationale" style={{ color: 'var(--ink-secondary)' }}>
                  {entry.exampleZh}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
