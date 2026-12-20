import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Pause } from 'lucide-react';

interface PartCompleteBannerProps {
  partTag: string;
  scoreText: string;
  nextLabel: string;
  autoAdvanceEnabled: boolean;
  autoAdvancePaused: boolean;
  delaySeconds?: number;
  onNext: () => void;
}

/**
 * Compact part-completion card with gentle cancellable auto-advance.
 * Automatically pauses (permanently for this banner) if the user opens WordPopover,
 * NuanceWorkbench, or any modal, so it never yanks the page away mid-inspection.
 */
export function PartCompleteBanner({
  partTag,
  scoreText,
  nextLabel,
  autoAdvanceEnabled,
  autoAdvancePaused,
  delaySeconds = 3,
  onNext,
}: PartCompleteBannerProps) {
  const [userPaused, setUserPaused] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(delaySeconds);

  // Permanently pause countdown if user opens lookup/workbench/modal while reading feedback
  useEffect(() => {
    if (autoAdvancePaused) {
      setUserPaused(true);
    }
  }, [autoAdvancePaused]);

  const counting = autoAdvanceEnabled && !userPaused && !autoAdvancePaused;

  useEffect(() => {
    if (!counting) return;
    if (secondsLeft <= 0) {
      onNext();
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((s) => s - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [counting, secondsLeft, onNext]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-xl border p-5"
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

        <div className="flex items-center gap-2">
          {counting && (
            <button
              type="button"
              onClick={() => setUserPaused(true)}
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-paper)',
                color: 'var(--ink-secondary)',
              }}
            >
              <Pause className="h-3 w-3" />
              <span>留在本页</span>
            </button>
          )}
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
            style={{
              backgroundColor: 'var(--ink-primary)',
              color: 'var(--ink-inverse)',
            }}
          >
            <span>
              {nextLabel}
              {counting && secondsLeft > 0 ? ` (${secondsLeft}s)` : ''}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {counting && (
        <motion.div
          initial={{ scaleX: 1 }}
          animate={{ scaleX: 0 }}
          transition={{ duration: delaySeconds, ease: 'linear' }}
          style={{
            transformOrigin: 'left center',
            backgroundColor: 'var(--ink-primary)',
          }}
          className="absolute inset-x-0 bottom-0 h-[2px] opacity-50"
        />
      )}
    </motion.div>
  );
}
