import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';

interface PartCompleteBannerProps {
  partTag: string;
  scoreText: string;
  nextLabel: string;
  onNext: () => void;
}

/**
 * Calm part-completion card: never auto-navigates away so the reader always has
 * full time to inspect rationales, look up words, or open the Nuance Workbench.
 * Advance by clicking the primary button or pressing Enter.
 */
export function PartCompleteBanner({
  partTag,
  scoreText,
  nextLabel,
  onNext,
}: PartCompleteBannerProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border p-5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div
            className="font-mono-code text-xs uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            {partTag}
          </div>
          <p className="mt-1 text-base font-medium">{scoreText}</p>
        </div>

        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
          style={{
            backgroundColor: 'var(--ink-primary)',
            color: 'var(--ink-inverse)',
          }}
        >
          <span>{nextLabel}</span>
          <span className="hidden sm:inline font-mono-code text-[10px] opacity-70">
            Enter
          </span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </motion.div>
  );
}
