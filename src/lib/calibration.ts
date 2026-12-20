import type { DifficultyBand } from '@/schemas/vocabSet';
import {
  CALIBRATION_PSEUDOWORDS,
  CALIBRATION_REAL_WORDS,
  type CalibrationWordItem,
} from '@/data/calibrationPool';
import { deterministicShuffle } from '@/lib/drillReducer';

export type SelfRating = 'know' | 'vague' | 'unknown';

export interface SpotCheckQuestion {
  wordId: string;
  word: string;
  band: DifficultyBand;
  pos: string;
  correctGloss: string;
  options: string[]; // 4 shuffled Chinese glosses
}

export interface BandMasteryEstimate {
  band: DifficultyBand;
  totalTested: number;
  solidCount: number;
  vagueCount: number;
  solidRate: number; // Bernoulli solid-know proportion (vague counted as 0)
  vagueMargin: number; // Additional 0.5-weighted margin stacked above solidRate
  wilsonLow: number; // 95% Wilson CI lower bound on solidRate ONLY
  wilsonHigh: number; // 95% Wilson CI upper bound on solidRate ONLY
  rawSoftMastery: number; // H_b = (solid + 0.5*vague) / n
  faCorrectedMastery: number; // After Meara FA + upper-band spot-check downward adjustment
  smoothedMastery: number; // After PAV monotonic non-increasing regression (used for 0.70 ZPD rule!)
}

export interface CalibrationReport {
  completedAt: string;
  valid: boolean;
  invalidReason?: string;
  falseAlarmRate: number; // weighted FA on pseudowords (0..1)
  pseudoFalsePositives: number;
  spotCheckCount: number;
  spotCheckCorrect: number;
  spotCheckAccuracy: number;
  confidence: 'high' | 'medium' | 'low';
  recommendedBand: DifficultyBand;
  bands: Record<DifficultyBand, BandMasteryEstimate>;
}

const BAND_ORDER: DifficultyBand[] = ['band1', 'band2', 'band3', 'band4'];
const ZPD_THRESHOLD = 0.7;
export const FALSE_ALARM_CUTOFF = 0.3;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function ratingToWeight(r: SelfRating): number {
  if (r === 'know') return 1.0;
  if (r === 'vague') return 0.5;
  return 0.0;
}

/**
 * Exact Wilson Score 95% Confidence Interval for a Bernoulli proportion (k successes in n trials).
 * Strictly applied to solid-know counts (vague=0) so binomial assumptions hold.
 */
export function wilsonScoreInterval(
  successes: number,
  trials: number,
  z = 1.96,
): { low: number; high: number } {
  if (trials <= 0) return { low: 0, high: 0 };
  const p = clamp01(successes / trials);
  const z2 = z * z;
  const denom = 1 + z2 / trials;
  const center = (p + z2 / (2 * trials)) / denom;
  const halfWidth = (z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / denom;
  return {
    low: clamp01(center - halfWidth),
    high: clamp01(center + halfWidth),
  };
}

/**
 * Pool Adjacent Violators (PAV) Isotonic Regression enforcing monotonic non-increasing
 * mastery across difficulty bands: M_1 >= M_2 >= M_3 >= M_4.
 */
export function pavMonotonicDecreasing(values: number[]): number[] {
  if (values.length === 0) return [];
  // Each block tracks { sum, count }
  const blocks: { sum: number; count: number }[] = [];

  for (const v of values) {
    blocks.push({ sum: v, count: 1 });
    while (blocks.length >= 2) {
      const prev = blocks[blocks.length - 2];
      const curr = blocks[blocks.length - 1];
      // For non-increasing order, prevMean must be >= currMean. If prevMean < currMean, merge!
      if (prev.sum / prev.count < curr.sum / curr.count) {
        prev.sum += curr.sum;
        prev.count += curr.count;
        blocks.pop();
      } else {
        break;
      }
    }
  }

  const out: number[] = [];
  for (const b of blocks) {
    const mean = b.sum / b.count;
    for (let i = 0; i < b.count; i++) {
      out.push(clamp01(mean));
    }
  }
  return out;
}

/**
 * Draws 10 random real words per band (40 total) + 10 random pseudowords = 50 shuffled items.
 */
export function generateCalibrationDeck(seed: number = Date.now()): CalibrationWordItem[] {
  const chosen: CalibrationWordItem[] = [];
  BAND_ORDER.forEach((band, idx) => {
    const pool = CALIBRATION_REAL_WORDS.filter((w) => w.band === band);
    const picked = deterministicShuffle(pool, seed + idx * 97).slice(0, 10);
    chosen.push(...picked);
  });

  const pickedPseudo = deterministicShuffle(CALIBRATION_PSEUDOWORDS, seed + 773).slice(0, 10);
  chosen.push(...pickedPseudo);

  return deterministicShuffle(chosen, seed + 1999);
}

/**
 * Builds up to 4 high-band-biased spot-check MCQs from real words the user marked "know".
 * Prioritizes band4 -> band3 -> band2 -> band1 since over-reporting mainly occurs at upper bands.
 */
export function buildHighBandSpotCheck(
  deck: CalibrationWordItem[],
  ratings: Record<string, SelfRating>,
  seed: number = Date.now(),
): SpotCheckQuestion[] {
  const bandRank: Record<DifficultyBand, number> = {
    band4: 4,
    band3: 3,
    band2: 2,
    band1: 1,
  };

  const knownReals = deck.filter(
    (item): item is CalibrationWordItem & { band: DifficultyBand } =>
      item.band !== 'pseudo' && ratings[item.id] === 'know',
  );

  // Shuffle within each band first, then sort descending by band difficulty
  const shuffled = deterministicShuffle(knownReals, seed + 313);
  shuffled.sort((a, b) => bandRank[b.band] - bandRank[a.band]);
  const selected = shuffled.slice(0, 4);

  return selected.map((target, idx) => {
    // Pick 3 distinct distractor glosses from other real words (preferring same or adjacent band)
    const distractorCandidates = deterministicShuffle(
      CALIBRATION_REAL_WORDS.filter(
        (w) => w.id !== target.id && w.zhGloss !== target.zhGloss,
      ),
      seed + 501 + idx * 37,
    );
    const distractors: string[] = [];
    for (const c of distractorCandidates) {
      if (!distractors.includes(c.zhGloss)) {
        distractors.push(c.zhGloss);
      }
      if (distractors.length === 3) break;
    }

    const options = deterministicShuffle([target.zhGloss, ...distractors], seed + 809 + idx * 19);
    return {
      wordId: target.id,
      word: target.word,
      band: target.band,
      pos: target.pos,
      correctGloss: target.zhGloss,
      options,
    };
  });
}

/**
 * Computes the complete Meara + Wilson + PAV Calibration Report.
 * No fabricated vocabulary size numbers are produced — strictly per-band mastery profile + ZPD band.
 */
export function evaluateCalibration(params: {
  deck: CalibrationWordItem[];
  ratings: Record<string, SelfRating>;
  spotQuestions: SpotCheckQuestion[];
  spotAnswers: Record<string, string>; // wordId -> chosen zhGloss
  completedAt?: string;
}): CalibrationReport {
  const { deck, ratings, spotQuestions, spotAnswers } = params;

  // 1. False Alarm Rate on pseudowords
  const pseudos = deck.filter((w) => w.band === 'pseudo');
  const faWeightedSum = pseudos.reduce(
    (sum, item) => sum + ratingToWeight(ratings[item.id] ?? 'unknown'),
    0,
  );
  const pseudoFalsePositives = pseudos.filter(
    (item) => ratings[item.id] === 'know' || ratings[item.id] === 'vague',
  ).length;
  const falseAlarmRate = pseudos.length > 0 ? faWeightedSum / pseudos.length : 0;

  // Hard cutoff: FA > 0.30 invalidates session & eliminates FA -> 1 division by zero
  const valid = falseAlarmRate <= FALSE_ALARM_CUTOFF;
  const invalidReason = valid
    ? undefined
    : `伪词误报率达 ${Math.round(falseAlarmRate * 100)}%（超过 30% 安全阈值），说明存在较明显的高估倾向，建议放慢节奏、宁缺毋滥后重新自检。`;

  // 2. Spot-check accuracy (overall + per checked band; ONLY adjusts checked/upper bands downward!)
  const spotCheckCount = spotQuestions.length;
  const spotCheckCorrect = spotQuestions.filter(
    (q) => spotAnswers[q.wordId] === q.correctGloss,
  ).length;
  const spotCheckAccuracy = spotCheckCount > 0 ? spotCheckCorrect / spotCheckCount : 1;

  // Compute lowest band included in high-band spot check (we only downward-adjust bands >= minCheckedRank)
  const bandRank: Record<DifficultyBand, number> = {
    band1: 1,
    band2: 2,
    band3: 3,
    band4: 4,
  };
  const checkedBands = new Set(spotQuestions.map((q) => q.band));
  const minCheckedRank =
    spotCheckCount > 0
      ? Math.min(...spotQuestions.map((q) => bandRank[q.band]))
      : 99;

  // 3. Per-band raw, Wilson (solid-only), and FA + upper-band spot-check corrected mastery
  const safeDenom = Math.max(0.05, 1 - Math.min(falseAlarmRate, 0.95));
  const preliminary: Record<DifficultyBand, Omit<BandMasteryEstimate, 'smoothedMastery'>> =
    {} as Record<DifficultyBand, Omit<BandMasteryEstimate, 'smoothedMastery'>>;

  for (const band of BAND_ORDER) {
    const items = deck.filter((w) => w.band === band);
    const totalTested = items.length;
    const solidCount = items.filter((w) => ratings[w.id] === 'know').length;
    const vagueCount = items.filter((w) => ratings[w.id] === 'vague').length;

    const solidRate = totalTested > 0 ? solidCount / totalTested : 0;
    const rawSoftMastery = totalTested > 0 ? (solidCount + 0.5 * vagueCount) / totalTested : 0;
    const vagueMargin = Math.max(0, rawSoftMastery - solidRate);
    const wilson = wilsonScoreInterval(solidCount, totalTested);

    // Meara guessing correction on soft mastery H_b
    let corrected = clamp01((rawSoftMastery - falseAlarmRate) / safeDenom);

    // Downward adjustment ONLY for bands touched by high-band spot check (or higher)
    if (spotCheckCount > 0 && (checkedBands.has(band) || bandRank[band] >= minCheckedRank)) {
      const bandSpotQs = spotQuestions.filter((q) => q.band === band);
      const bandSpotAcc =
        bandSpotQs.length > 0
          ? bandSpotQs.filter((q) => spotAnswers[q.wordId] === q.correctGloss).length /
            bandSpotQs.length
          : spotCheckAccuracy;
      // Blend band-specific & upper-band spot accuracy smoothly (never scales upward > 1.0)
      const effectiveSpot = Math.min(1, 0.5 * bandSpotAcc + 0.5 * spotCheckAccuracy);
      const scaleFactor = 0.55 + 0.45 * effectiveSpot;
      corrected = clamp01(corrected * scaleFactor);
    }

    preliminary[band] = {
      band,
      totalTested,
      solidCount,
      vagueCount,
      solidRate,
      vagueMargin,
      wilsonLow: wilson.low,
      wilsonHigh: wilson.high,
      rawSoftMastery,
      faCorrectedMastery: corrected,
    };
  }

  // 4. PAV monotonic non-increasing smoothing across band1 -> band4
  const smoothedArray = pavMonotonicDecreasing(
    BAND_ORDER.map((b) => preliminary[b].faCorrectedMastery),
  );

  const bands: Record<DifficultyBand, BandMasteryEstimate> = {} as Record<
    DifficultyBand,
    BandMasteryEstimate
  >;
  BAND_ORDER.forEach((band, idx) => {
    bands[band] = {
      ...preliminary[band],
      smoothedMastery: smoothedArray[idx],
    };
  });

  // 5. ZPD Recommended Band: first band where smoothedMastery drops below 0.70 (else band4)
  let recommendedBand: DifficultyBand = 'band4';
  for (const band of BAND_ORDER) {
    if (bands[band].smoothedMastery < ZPD_THRESHOLD) {
      recommendedBand = band;
      break;
    }
  }
  if (!valid) {
    // Conservative fallback when invalid
    recommendedBand = 'band2';
  }

  // 6. Confidence tier
  let confidence: 'high' | 'medium' | 'low' = 'medium';
  if (!valid || falseAlarmRate > 0.2 || (spotCheckCount >= 3 && spotCheckAccuracy < 0.5)) {
    confidence = 'low';
  } else if (falseAlarmRate <= 0.05 && spotCheckAccuracy >= 0.75) {
    confidence = 'high';
  }

  return {
    completedAt: params.completedAt ?? new Date().toISOString(),
    valid,
    invalidReason,
    falseAlarmRate,
    pseudoFalsePositives,
    spotCheckCount,
    spotCheckCorrect,
    spotCheckAccuracy,
    confidence,
    recommendedBand,
    bands,
  };
}
