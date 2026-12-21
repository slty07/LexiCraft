import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Loader2,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ClusterContrastItem,
  ConnotationLevel,
  ContrastWord,
  SwapVerdict,
} from '@/schemas/vocabSet';
import { ClickableText } from '@/components/ClickableText';
import { CONNOTATION_META, ConnotationBadge } from '@/components/ConnotationBadge';
import { callLlmChat } from '@/lib/llmClient';
import { useSecretStore } from '@/store/useSecretStore';

interface NuanceWorkbenchProps {
  item: ClusterContrastItem;
  orderedPoolIds: string[];
  orderedSlotIds: string[];
  selectedSlotId: string;
  selectedWordId: string;
  isFocusedRegion: boolean;
  onFocusRegion: () => void;
  onSelectSlot: (slotId: string) => void;
  onSelectWord: (wordId: string) => void;
  onClose: () => void;
}

const SLOT_LETTERS = ['A', 'B', 'C'];

function VerdictPill({ verdict }: { verdict: SwapVerdict }) {
  if (verdict === 'exact') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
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
        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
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
      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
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
 * 5-Level Discrete 2D Spectrum Plot (Connotation -2..+2 × Formality 1..5).
 * Applies deterministic anti-overlap jitter when two words land on the exact same discrete cell,
 * uses shape + color dual encoding (Plum/Stone/Sapphire), and is hidden on <640px screens.
 */
function NuanceSpectrumPlot({
  words,
  selectedWordId,
  onSelectWord,
}: {
  words: ContrastWord[];
  selectedWordId: string;
  onSelectWord: (wordId: string) => void;
}) {
  // SVG coordinate box
  const padL = 56;
  const padR = 32;
  const padT = 24;
  const padB = 38;
  const width = 440;
  const height = 228;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const mapX = (c: ConnotationLevel) => padL + ((c + 2) / 4) * plotW;
  const mapY = (f: number) => padT + ((5 - f) / 4) * plotH;

  // Compute deterministic jitter for colliding discrete coordinates
  const plotted = useMemo(() => {
    const cellGroups = new Map<string, ContrastWord[]>();
    for (const w of words) {
      const key = `${w.connotationLevel}_${w.formalityLevel}`;
      const list = cellGroups.get(key) ?? [];
      list.push(w);
      cellGroups.set(key, list);
    }

    return words.map((w) => {
      const key = `${w.connotationLevel}_${w.formalityLevel}`;
      const group = cellGroups.get(key) ?? [w];
      const idx = group.indexOf(w);
      let dx = 0;
      let dy = 0;
      if (group.length > 1) {
        const angle = (idx / group.length) * Math.PI * 2 + 0.4;
        dx = Math.cos(angle) * 16;
        dy = Math.sin(angle) * 12;
      }
      return {
        word: w,
        x: Math.max(padL + 10, Math.min(width - padR - 10, mapX(w.connotationLevel) + dx)),
        y: Math.max(padT + 10, Math.min(height - padB - 10, mapY(w.formalityLevel) + dy)),
      };
    });
  }, [words]);

  const xLabels: { level: ConnotationLevel; text: string }[] = [
    { level: -2, text: '强贬' },
    { level: -1, text: '偏贬' },
    { level: 0, text: '中性' },
    { level: 1, text: '偏褒' },
    { level: 2, text: '强褒' },
  ];

  const yLabels = [
    { level: 5, text: '5 学术' },
    { level: 4, text: '4 书面' },
    { level: 3, text: '3 通用' },
    { level: 2, text: '2 日常' },
    { level: 1, text: '1 口语' },
  ];

  return (
    <div
      className="hidden sm:block rounded-xl border p-3.5 space-y-2"
      style={{
        borderColor: 'var(--border-hairline)',
        backgroundColor: 'var(--bg-paper)',
      }}
    >
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-mono-code uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
          语感定位（约略）
        </span>
        <span style={{ color: 'var(--ink-muted)' }}>点击节点切换</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="四词感情色彩与正式度约略定位图"
      >
        {/* Horizontal formality gridlines */}
        {yLabels.map((yl) => {
          const y = mapY(yl.level);
          return (
            <g key={yl.level}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--ink-muted)"
                className="font-mono-code"
              >
                {yl.text}
              </text>
            </g>
          );
        })}

        {/* Vertical connotation gridlines */}
        {xLabels.map((xl) => {
          const x = mapX(xl.level);
          const isZero = xl.level === 0;
          return (
            <g key={xl.level}>
              <line
                x1={x}
                y1={padT}
                x2={x}
                y2={height - padB}
                stroke={isZero ? 'var(--border-strong)' : 'var(--border-hairline)'}
                strokeDasharray={isZero ? '4 3' : undefined}
                strokeWidth={isZero ? '1.3' : '1'}
              />
              <text
                x={x}
                y={height - 14}
                textAnchor="middle"
                fontSize="10"
                fill="var(--ink-muted)"
              >
                {xl.text}
              </text>
            </g>
          );
        })}

        {/* Plotted dual-coded word nodes */}
        {plotted.map(({ word, x, y }) => {
          const meta = CONNOTATION_META[word.connotationLevel];
          const isSelected = word.id === selectedWordId;
          const labelAnchor = x > width - 115 ? 'end' : 'start';
          const labelOffsetX = labelAnchor === 'end' ? -11 : 11;

          return (
            <g
              key={word.id}
              onClick={() => onSelectWord(word.id)}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectWord(word.id);
                }
              }}
            >
              {isSelected && (
                <circle
                  cx={x}
                  cy={y}
                  r="12"
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="1.5"
                  strokeDasharray="3 2"
                />
              )}

              {/* Dual-coded shape: ±2 solid dot, ±1 hollow ring, 0 horizontal dash */}
              {meta.shape === 'solid' && (
                <circle
                  cx={x}
                  cy={y}
                  r="6"
                  fill={meta.colorVar}
                  stroke="var(--bg-surface)"
                  strokeWidth="1.5"
                />
              )}
              {meta.shape === 'ring' && (
                <circle
                  cx={x}
                  cy={y}
                  r="5.8"
                  fill="var(--bg-surface)"
                  stroke={meta.colorVar}
                  strokeWidth="2.4"
                />
              )}
              {meta.shape === 'dash' && (
                <>
                  <circle
                    cx={x}
                    cy={y}
                    r="6.2"
                    fill="var(--bg-surface)"
                    stroke={meta.colorVar}
                    strokeWidth="1.2"
                  />
                  <line
                    x1={x - 3.6}
                    y1={y}
                    x2={x + 3.6}
                    y2={y}
                    stroke={meta.colorVar}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </>
              )}

              <text
                x={x + labelOffsetX}
                y={y + 4}
                textAnchor={labelAnchor}
                fontSize={isSelected ? '13' : '12'}
                fontWeight={isSelected ? '700' : '500'}
                fill="var(--ink-primary)"
                className="font-editorial"
              >
                {word.word}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Non-modal Right-Hand Split-Drawer Workbench (45% desktop, bottom sheet mobile).
 * Sits at z-30 so the left drill pane remains fully scrollable/interactive AND
 * z-50 WordPopover floats cleanly above it when clicking any word inside!
 */
export function NuanceWorkbench({
  item,
  orderedPoolIds,
  orderedSlotIds,
  selectedSlotId,
  selectedWordId,
  isFocusedRegion,
  onFocusRegion,
  onSelectSlot,
  onSelectWord,
  onClose,
}: NuanceWorkbenchProps) {
  const secretApiKey = useSecretStore((s) => s.apiKey);
  const secretProtocol = useSecretStore((s) => s.protocol);
  const getSecretSnapshot = useSecretStore((s) => s.getSnapshot);

  const hasByokReady = Boolean(secretApiKey.trim()) || secretProtocol === 'ollama_native';

  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);
  const [qaError, setQaError] = useState<string | null>(null);

  useEffect(() => {
    // Reset follow-up answer when switching to a different cluster
    setQaAnswer(null);
    setQaError(null);
    setQaInput('');
  }, [item.id]);

  const poolMap = new Map(item.pool.map((w) => [w.id, w]));
  const slotMap = new Map(item.slots.map((s) => [s.id, s]));
  const orderedWords = orderedPoolIds
    .map((id) => poolMap.get(id))
    .filter((w): w is ContrastWord => Boolean(w));

  const activeSlot = slotMap.get(selectedSlotId) ?? item.slots[0];
  const activeWord = poolMap.get(selectedWordId) ?? orderedWords[0];
  const activeVerdict = activeSlot?.verdicts.find((v) => v.wordId === activeWord?.id);

  const handleAskFollowUp = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || qaLoading) return;
    setQaLoading(true);
    setQaError(null);
    try {
      const wordsDesc = orderedWords
        .map((w) => `${w.word} (${w.zhGloss}; ${w.coreGloss})`)
        .join('; ');
      const reply = await callLlmChat({
        config: getSecretSnapshot(),
        systemPrompt:
          '你是一位精通外刊与 GRE 词汇辨析的资深双语教练。请用简洁清晰的简体中文回答用户关于这组近义/对照词的追问（不超过 220 字），尽量举出精短的英文对比短句，不要使用 Markdown 大标题。',
        userPrompt: `对照词群：${wordsDesc}\n当前例句：${activeSlot.sentenceWithBlank}\n用户追问：${q}`,
        expectJson: false,
        maxTokensOverride: 600,
      });
      setQaAnswer(reply);
      setQaInput('');
    } catch (err) {
      setQaError(err instanceof Error ? err.message : String(err));
    } finally {
      setQaLoading(false);
    }
  };

  return (
    <>
      {/* Mobile-only backdrop scrim so tapping outside dismisses the bottom sheet cleanly */}
      <div
        className="lg:hidden fixed inset-0 z-20 bg-black/25 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.aside
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 24 }}
        transition={{ duration: 0.2 }}
        onMouseDown={onFocusRegion}
        onFocusCapture={onFocusRegion}
        aria-label="近义辨析交互工作台"
        className={`fixed z-30 flex flex-col overflow-hidden border shadow-2xl
          inset-x-0 bottom-0 max-h-[85dvh] rounded-t-2xl border-t
          lg:inset-y-0 lg:left-auto lg:right-0 lg:top-[55px] lg:max-h-none lg:w-[45vw] lg:max-w-[640px] lg:rounded-none lg:border-t-0 lg:border-l`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: isFocusedRegion ? 'var(--ink-primary)' : 'var(--border-strong)',
          color: 'var(--ink-primary)',
          boxShadow: 'var(--shadow-popover)',
        }}
      >
        {/* Mobile grab-handle indicator */}
        <div className="lg:hidden flex justify-center pt-2 pb-0.5" style={{ backgroundColor: 'var(--bg-paper)' }}>
          <span
            className="h-1 w-10 rounded-full"
            style={{ backgroundColor: 'var(--border-strong)' }}
            aria-hidden="true"
          />
        </div>

        {/* Workbench Header */}
        <div
          className="flex items-center justify-between gap-2 border-b px-4 sm:px-5 py-3 sm:py-3.5"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
        >
          <div className="min-w-0 flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--cue-text)' }} />
            <h3 className="font-editorial text-lg font-semibold truncate">
              近义辨析 · {item.anchorWord}
            </h3>
            {isFocusedRegion && (
              <span
                className="hidden sm:inline-block font-mono-code shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-muted)' }}
              >
                1–4
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 sm:p-1.5 hover:opacity-75 cursor-pointer"
            style={{ color: 'var(--ink-muted)' }}
            aria-label="关闭近义辨析工作台"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5 safe-pb">
        {/* 1. 2D Discrete Spectrum Plot (desktop/tablet >=640px) */}
        <NuanceSpectrumPlot
          words={orderedWords}
          selectedWordId={activeWord?.id ?? ''}
          onSelectWord={onSelectWord}
        />

        {/* 2. Live Sentence Swap Sandbox */}
        {activeSlot && activeWord && (
          <div
            className="rounded-xl border p-4 space-y-3.5"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-paper)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className="font-mono-code text-[11px] uppercase tracking-wider"
                style={{ color: 'var(--ink-muted)' }}
              >
                Live Sentence Swap · 句中替换试炼
              </span>

              {/* Slot switcher */}
              <div className="flex items-center gap-1">
                {orderedSlotIds.map((sId, idx) => {
                  const active = sId === activeSlot.id;
                  return (
                    <button
                      key={sId}
                      type="button"
                      onClick={() => onSelectSlot(sId)}
                      className="rounded-md border px-2 py-0.5 font-mono-code text-[11px] cursor-pointer"
                      style={{
                        borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                        backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-surface)',
                        color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                      }}
                    >
                      句 {SLOT_LETTERS[idx]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4 Word Swap Chips with [1]-[4] keycaps */}
            <div className="grid grid-cols-2 gap-2">
              {orderedWords.map((cw, idx) => {
                const active = cw.id === activeWord.id;
                return (
                  <button
                    key={cw.id}
                    type="button"
                    onClick={() => onSelectWord(cw.id)}
                    className="flex items-center justify-between gap-1.5 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer"
                    style={{
                      borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                      backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-surface)',
                      color: active ? 'var(--ink-inverse)' : 'var(--ink-primary)',
                    }}
                  >
                    <span className="font-editorial text-[16px] font-semibold">{cw.word}</span>
                    <span
                      className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: active ? 'rgba(255,255,255,0.18)' : 'var(--bg-subtle)',
                        color: active ? 'var(--ink-inverse)' : 'var(--ink-muted)',
                      }}
                    >
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Live sentence with swapped word plugged in */}
            <div
              className="rounded-lg border p-3.5"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <p className="font-editorial text-[17.5px] leading-[1.75]">
                <ClickableText
                  text={activeSlot.sentenceWithBlank}
                  highlightPhrases={activeSlot.cuePhrases.map((p) => ({
                    text: p,
                    kind: item.kind === 'nuance' ? ('cue' as const) : ('collocation' as const),
                  }))}
                  renderInlineBlank={() => (
                    <span
                      className="mx-1 inline-flex items-center rounded-md border px-2 py-0.5 font-editorial font-semibold"
                      style={{
                        borderColor:
                          activeVerdict?.verdict === 'exact'
                            ? 'var(--grade-correct-border)'
                            : activeVerdict?.verdict === 'awkward'
                              ? 'var(--grade-near-border)'
                              : 'var(--grade-wrong-border)',
                        backgroundColor:
                          activeVerdict?.verdict === 'exact'
                            ? 'var(--grade-correct-bg)'
                            : activeVerdict?.verdict === 'awkward'
                              ? 'var(--grade-near-bg)'
                              : 'var(--grade-wrong-bg)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {activeWord.word}
                    </span>
                  )}
                />
              </p>

              {activeVerdict && (
                <div
                  className="mt-3 space-y-1.5 border-t pt-2.5"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <VerdictPill verdict={activeVerdict.verdict} />
                    <ConnotationBadge level={activeWord.connotationLevel} />
                    <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      正式度 {activeWord.formalityLevel}/5 · {activeWord.register}
                    </span>
                  </div>
                  <p className="text-xs zh-rationale" style={{ color: 'var(--ink-primary)' }}>
                    {activeVerdict.explanation}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. Side-by-Side Comparison Matrix */}
        <div className="space-y-2.5">
          <div className="font-mono-code text-[11px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            Comparison Matrix · 四词对比（点词查义）
          </div>

          <div className="space-y-2.5">
            {orderedWords.map((cw) => {
              const selected = cw.id === activeWord?.id;
              return (
                <div
                  key={cw.id}
                  onClick={() => onSelectWord(cw.id)}
                  className="rounded-xl border p-3.5 space-y-1.5 transition-colors cursor-pointer"
                  style={{
                    borderColor: selected ? 'var(--ink-primary)' : 'var(--border-hairline)',
                    backgroundColor: selected ? 'var(--bg-paper)' : 'var(--bg-surface)',
                    borderWidth: selected ? '1.5px' : '1px',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-editorial text-lg font-semibold">
                        <ClickableText text={cw.word} />
                      </span>
                      <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        {cw.ipa}
                      </span>
                      <ConnotationBadge level={cw.connotationLevel} compact />
                    </div>
                    <span className="font-mono-code text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      正式度 {cw.formalityLevel}/5 · {cw.register}
                    </span>
                  </div>

                  <p className="text-xs font-medium">{cw.zhGloss}</p>
                  <p className="font-editorial text-xs italic" style={{ color: 'var(--ink-secondary)' }}>
                    {cw.coreGloss}
                  </p>

                  <div className="flex flex-col gap-1 pt-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    <div>
                      <span style={{ color: 'var(--grade-correct)' }}>✓ 搭配：</span>
                      <span className="font-editorial text-xs">{cw.goodCollocations.join(' · ')}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--grade-wrong)' }}>✗ 避坑：</span>
                      <span>{cw.avoidWith}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Optional BYOK Follow-Up Q&A */}
        <div
          className="rounded-xl border p-4 space-y-3"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-paper)',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">BYOK 深度追问</span>
            {!hasByokReady && (
              <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                配置 AI 接口后可用
              </span>
            )}
          </div>

          {hasByokReady && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {[
                  '再给 2 组一眼区分这几个词的短对比句',
                  '写作中最容易混用哪两个？怎么避坑？',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={qaLoading}
                    onClick={() => handleAskFollowUp(preset)}
                    className="rounded-md border px-2 py-1 text-[11px] transition-colors hover:opacity-80 cursor-pointer"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={qaInput}
                  onChange={(e) => setQaInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAskFollowUp(qaInput);
                    }
                  }}
                  placeholder="继续追问这 4 个词的细微差异…"
                  className="flex-1 rounded-lg border px-3 py-1.5 text-xs outline-none"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--ink-primary)',
                  }}
                />
                <button
                  type="button"
                  disabled={qaLoading || !qaInput.trim()}
                  onClick={() => void handleAskFollowUp(qaInput)}
                  className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ink-primary)',
                    color: 'var(--ink-inverse)',
                  }}
                >
                  {qaLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                </button>
              </div>

              {qaError && (
                <p className="text-xs" style={{ color: 'var(--grade-wrong)' }}>
                  {qaError}
                </p>
              )}

              {qaAnswer && (
                <div
                  className="rounded-lg border p-3 text-xs zh-rationale whitespace-pre-line"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  {qaAnswer}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      </motion.aside>
    </>
  );
}
