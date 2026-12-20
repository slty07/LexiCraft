import type { ConnotationLevel } from '@/schemas/vocabSet';

interface ConnotationMeta {
  label: string;
  shortLabel: string;
  shape: 'solid' | 'ring' | 'dash';
  colorVar: string;
  bgVar: string;
}

export const CONNOTATION_META: Record<ConnotationLevel, ConnotationMeta> = {
  [-2]: {
    label: '强贬义',
    shortLabel: '强贬',
    shape: 'solid',
    colorVar: 'var(--conn-neg2)',
    bgVar: 'var(--conn-neg2-bg)',
  },
  [-1]: {
    label: '偏贬义',
    shortLabel: '偏贬',
    shape: 'ring',
    colorVar: 'var(--conn-neg1)',
    bgVar: 'var(--conn-neg1-bg)',
  },
  [0]: {
    label: '中性',
    shortLabel: '中性',
    shape: 'dash',
    colorVar: 'var(--conn-neu)',
    bgVar: 'var(--conn-neu-bg)',
  },
  [1]: {
    label: '偏褒义',
    shortLabel: '偏褒',
    shape: 'ring',
    colorVar: 'var(--conn-pos1)',
    bgVar: 'var(--conn-pos1-bg)',
  },
  [2]: {
    label: '强褒义',
    shortLabel: '强褒',
    shape: 'solid',
    colorVar: 'var(--conn-pos2)',
    bgVar: 'var(--conn-pos2-bg)',
  },
};

export function ConnotationShapeGlyph({
  level,
  size = 10,
}: {
  level: ConnotationLevel;
  size?: number;
}) {
  const meta = CONNOTATION_META[level];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 10 10"
      aria-hidden="true"
      className="shrink-0"
    >
      {meta.shape === 'solid' && <circle cx="5" cy="5" r="3.8" fill={meta.colorVar} />}
      {meta.shape === 'ring' && (
        <circle cx="5" cy="5" r="3.3" fill="none" stroke={meta.colorVar} strokeWidth="1.7" />
      )}
      {meta.shape === 'dash' && (
        <line
          x1="1.5"
          y1="5"
          x2="8.5"
          y2="5"
          stroke={meta.colorVar}
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/**
 * Dual-coded (color + geometric shape) 5-level connotation badge.
 * Uses Plum / Stone / Sapphire axis — completely decoupled from grading Emerald / Crimson.
 */
export function ConnotationBadge({
  level,
  compact = false,
}: {
  level: ConnotationLevel;
  compact?: boolean;
}) {
  const meta = CONNOTATION_META[level];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium leading-none select-none"
      style={{
        color: meta.colorVar,
        backgroundColor: meta.bgVar,
      }}
      title={`感情色彩：${meta.label}（刻度 ${level > 0 ? `+${level}` : level}）`}
    >
      <ConnotationShapeGlyph level={level} size={9} />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
