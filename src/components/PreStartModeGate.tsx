import { motion } from 'motion/react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Keyboard,
  LayoutGrid,
  Lock,
} from 'lucide-react';
import { BAND_DISPLAY_META, type VocabSetV2 } from '@/schemas/vocabSet';
import type { ClozeInputMode } from '@/lib/drillReducer';

interface PreStartModeGateProps {
  set: VocabSetV2;
  totalPoints: number;
  blindMode: boolean;
  clozeMode: ClozeInputMode;
  onChangeBlindMode: (blind: boolean) => void;
  onChangeClozeMode: (mode: ClozeInputMode) => void;
  onStart: () => void;
}

/**
 * Editorial frosted-glass pre-start gate:
 * Locks both Blind/Preview and Cloze Chips/Typed modes BEFORE the drill content becomes visible,
 * preventing mid-session peeking or mode switching.
 */
export function PreStartModeGate({
  set,
  totalPoints,
  blindMode,
  clozeMode,
  onChangeBlindMode,
  onChangeClozeMode,
  onStart,
}: PreStartModeGateProps) {
  const bandMeta = BAND_DISPLAY_META[set.meta.band];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-x-0 top-[55px] bottom-0 z-20 flex items-start sm:items-center justify-center p-3.5 sm:p-6 overflow-y-auto safe-pb"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--bg-paper) 72%, transparent)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="prestart-gate-title"
    >
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.985 }}
        transition={{ duration: 0.22 }}
        className="w-full max-w-xl rounded-2xl border p-4 sm:p-8 space-y-5 sm:space-y-6 my-auto"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-popover)',
          color: 'var(--ink-primary)',
        }}
      >
        {/* Header */}
        <div className="border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono-code rounded px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              {bandMeta.label}
            </span>
            <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              共 {totalPoints} 分 · 约 {set.meta.estimatedMinutes} 分钟
            </span>
          </div>

          <h2
            id="prestart-gate-title"
            className="font-editorial mt-2.5 text-2xl sm:text-[26px] font-semibold leading-snug tracking-tight"
          >
            {set.meta.title}
          </h2>
        </div>

        {/* Setting 1: Blind vs Preview */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide">
              1. 目标词展示方式
            </span>
            <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              全程生效
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="目标词展示方式">
            <button
              type="button"
              role="radio"
              aria-checked={blindMode}
              onClick={() => onChangeBlindMode(true)}
              className="flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
              style={{
                borderColor: blindMode ? 'var(--ink-primary)' : 'var(--border-hairline)',
                backgroundColor: blindMode ? 'var(--bg-subtle)' : 'var(--bg-paper)',
                borderWidth: blindMode ? '1.5px' : '1px',
              }}
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <EyeOff className="h-4 w-4" />
                  盲刷模式
                </span>
                <span
                  className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: blindMode ? 'var(--ink-primary)' : 'var(--bg-surface)',
                    color: blindMode ? 'var(--ink-inverse)' : 'var(--ink-muted)',
                  }}
                >
                  推荐
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                隐藏目标词卡
              </p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={!blindMode}
              onClick={() => onChangeBlindMode(false)}
              className="flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
              style={{
                borderColor: !blindMode ? 'var(--ink-primary)' : 'var(--border-hairline)',
                backgroundColor: !blindMode ? 'var(--bg-subtle)' : 'var(--bg-paper)',
                borderWidth: !blindMode ? '1.5px' : '1px',
              }}
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <Eye className="h-4 w-4" />
                  带词卡预习
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                顶部常驻 5 词
              </p>
            </button>
          </div>
        </div>

        {/* Setting 2: Cloze Chips vs Hand-Typed Recall */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide">
              2. Part 04 完形作答方式
            </span>
            <span className="font-mono-code text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              4+1 结构
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Part 04 完形作答方式">
            <button
              type="button"
              role="radio"
              aria-checked={clozeMode === 'chips'}
              onClick={() => onChangeClozeMode('chips')}
              className="flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
              style={{
                borderColor: clozeMode === 'chips' ? 'var(--ink-primary)' : 'var(--border-hairline)',
                backgroundColor: clozeMode === 'chips' ? 'var(--bg-subtle)' : 'var(--bg-paper)',
                borderWidth: clozeMode === 'chips' ? '1.5px' : '1px',
              }}
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <LayoutGrid className="h-4 w-4" />
                  7 选 5 芯片填入
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                7 词库选填 5 空
              </p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={clozeMode === 'typed'}
              onClick={() => onChangeClozeMode('typed')}
              className="flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
              style={{
                borderColor: clozeMode === 'typed' ? 'var(--ink-primary)' : 'var(--border-hairline)',
                backgroundColor: clozeMode === 'typed' ? 'var(--bg-subtle)' : 'var(--bg-paper)',
                borderWidth: clozeMode === 'typed' ? '1.5px' : '1px',
              }}
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <Keyboard className="h-4 w-4" />
                  手打主动提取
                </span>
                <span
                  className="font-mono-code rounded px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: clozeMode === 'typed' ? 'var(--ink-primary)' : 'var(--bg-surface)',
                    color: clozeMode === 'typed' ? 'var(--ink-inverse)' : 'var(--ink-muted)',
                  }}
                >
                  高记忆留存
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                按首字母拼写
              </p>
            </button>
          </div>
        </div>

        {/* Launch CTA */}
        <div
          className="flex items-center justify-between gap-4 border-t pt-5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>开始后锁定</span>
          </span>

          <button
            type="button"
            onClick={onStart}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
            style={{
              backgroundColor: 'var(--ink-primary)',
              color: 'var(--ink-inverse)',
            }}
          >
            <span>锁定模式并开始</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
