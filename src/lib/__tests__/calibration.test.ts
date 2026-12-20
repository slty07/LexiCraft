import { describe, expect, it } from 'vitest';
import { CALIBRATION_PSEUDOWORDS, CALIBRATION_REAL_WORDS } from '@/data/calibrationPool';
import {
  buildHighBandSpotCheck,
  evaluateCalibration,
  generateCalibrationDeck,
  pavMonotonicDecreasing,
  wilsonScoreInterval,
  type SelfRating,
} from '@/lib/calibration';
import type { DifficultyBand } from '@/schemas/vocabSet';

describe('Meara + Wilson + PAV calibration engine', () => {
  it('has 80 unique real anchor words (20 per band) and 20 unique non-overlapping pseudowords', () => {
    expect(CALIBRATION_REAL_WORDS).toHaveLength(80);
    expect(CALIBRATION_PSEUDOWORDS).toHaveLength(20);

    const realSet = new Set(CALIBRATION_REAL_WORDS.map((w) => w.word.toLowerCase()));
    const pseudoSet = new Set(CALIBRATION_PSEUDOWORDS.map((w) => w.word.toLowerCase()));
    expect(realSet.size).toBe(80);
    expect(pseudoSet.size).toBe(20);
    for (const p of pseudoSet) {
      expect(realSet.has(p)).toBe(false);
    }

    for (const band of ['band1', 'band2', 'band3', 'band4'] as DifficultyBand[]) {
      expect(CALIBRATION_REAL_WORDS.filter((w) => w.band === band)).toHaveLength(20);
    }
  });

  it('draws 50 items (10 per band + 10 pseudowords) deterministically', () => {
    const deck1 = generateCalibrationDeck(12345);
    const deck2 = generateCalibrationDeck(12345);
    expect(deck1).toHaveLength(50);
    expect(deck1.map((d) => d.id)).toEqual(deck2.map((d) => d.id));
    expect(deck1.filter((d) => d.band === 'pseudo')).toHaveLength(10);
    expect(deck1.filter((d) => d.band === 'band3')).toHaveLength(10);
  });

  it('computes exact Wilson 95% interval and PAV monotonic non-increasing smoothing', () => {
    const ci = wilsonScoreInterval(8, 10);
    expect(ci.low).toBeGreaterThan(0.48);
    expect(ci.low).toBeLessThan(0.5);
    expect(ci.high).toBeGreaterThan(0.94);
    expect(ci.high).toBeLessThan(0.96);

    // Band 3 higher than Band 2 due to noise -> pooled to mean 0.60
    const smoothed = pavMonotonicDecreasing([0.9, 0.5, 0.7, 0.2]);
    expect(smoothed[0]).toBeCloseTo(0.9, 5);
    expect(smoothed[1]).toBeCloseTo(0.6, 5);
    expect(smoothed[2]).toBeCloseTo(0.6, 5);
    expect(smoothed[3]).toBeCloseTo(0.2, 5);
  });

  it('invalidates calibration when pseudoword False Alarm Rate > 0.30 without NaN even at FA=1.0', () => {
    const deck = generateCalibrationDeck(77);
    const ratings: Record<string, SelfRating> = {};
    // User blindly clicks "know" on ALL 50 items (including all 10 pseudowords -> FA = 1.0)
    for (const item of deck) ratings[item.id] = 'know';

    const spotQs = buildHighBandSpotCheck(deck, ratings, 77);
    const spotAns: Record<string, string> = {};
    spotQs.forEach((q) => {
      spotAns[q.wordId] = q.correctGloss;
    });

    const report = evaluateCalibration({ deck, ratings, spotQuestions: spotQs, spotAnswers: spotAns });
    expect(report.valid).toBe(false);
    expect(report.falseAlarmRate).toBe(1);
    expect(report.invalidReason).toContain('30%');
    expect(Number.isNaN(report.bands.band3.smoothedMastery)).toBe(false);
  });

  it('samples spot-check preferentially from high bands and adjusts ONLY upper bands downward', () => {
    const deck = generateCalibrationDeck(88);
    const ratings: Record<string, SelfRating> = {};
    for (const item of deck) {
      if (item.band === 'pseudo') ratings[item.id] = 'unknown';
      else if (item.band === 'band1' || item.band === 'band2') ratings[item.id] = 'know';
      else if (item.band === 'band3') ratings[item.id] = 'know';
      else ratings[item.id] = 'know';
    }

    const spotQs = buildHighBandSpotCheck(deck, ratings, 88);
    expect(spotQs).toHaveLength(4);
    // All 4 spot-check items must come from band4 since user marked band4 as "know"
    expect(spotQs.every((q) => q.band === 'band4')).toBe(true);

    // User fails ALL 4 band4 spot-checks (exposing over-reporting at band4)
    const wrongAns: Record<string, string> = {};
    spotQs.forEach((q) => {
      wrongAns[q.wordId] = q.options.find((o) => o !== q.correctGloss)!;
    });

    const report = evaluateCalibration({ deck, ratings, spotQuestions: spotQs, spotAnswers: wrongAns });
    expect(report.valid).toBe(true);
    // Band 1 MUST NOT be dragged down by Band 4 spot-check failure!
    expect(report.bands.band1.faCorrectedMastery).toBe(1);
    // Band 4 MUST be dragged down below 0.70
    expect(report.bands.band4.faCorrectedMastery).toBeLessThan(0.6);
    expect(report.recommendedBand).toBe('band4');
  });

  it('recommends accurate ZPD band across learner levels (B1 -> band1, B2 -> band2, C1 -> band3, C2 -> band4)', () => {
    const deck = generateCalibrationDeck(99);

    const runProfile = (knowBands: DifficultyBand[], vagueBands: DifficultyBand[] = []) => {
      const ratings: Record<string, SelfRating> = {};
      for (const item of deck) {
        if (item.band === 'pseudo') {
          ratings[item.id] = 'unknown';
        } else if (knowBands.includes(item.band)) {
          ratings[item.id] = 'know';
        } else if (vagueBands.includes(item.band)) {
          ratings[item.id] = 'vague';
        } else {
          ratings[item.id] = 'unknown';
        }
      }
      const spotQs = buildHighBandSpotCheck(deck, ratings, 99);
      const spotAns: Record<string, string> = {};
      spotQs.forEach((q) => {
        spotAns[q.wordId] = q.correctGloss;
      });
      return evaluateCalibration({ deck, ratings, spotQuestions: spotQs, spotAnswers: spotAns });
    };

    expect(runProfile([], ['band1']).recommendedBand).toBe('band1');
    expect(runProfile(['band1'], ['band2']).recommendedBand).toBe('band2');
    expect(runProfile(['band1', 'band2'], ['band3']).recommendedBand).toBe('band3');
    expect(runProfile(['band1', 'band2', 'band3'], ['band4']).recommendedBand).toBe('band4');
    expect(runProfile(['band1', 'band2', 'band3', 'band4']).recommendedBand).toBe('band4');
  });
});
