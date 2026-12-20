import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type { DifficultyBand } from '@/schemas/vocabSet';
import type { AttemptEvent, AttemptOutcome } from '@/storage/db';
import { normalizeWordToken } from '@/lib/lemmatizer';

export interface WordFsrsRecord {
  word: string;
  card: Card;
  totalReviews: number;
  lastRating: Grade;
  lastReviewedAt: string;
  lastSource: 'drill' | 'quick_review';
}

export interface DynamicBandAdvice {
  action: 'level_up' | 'level_down' | 'stay' | 'insufficient_data';
  currentBand: DifficultyBand;
  suggestedBand: DifficultyBand;
  setsEvaluated: number;
  rollingAccuracy: number; // 0..1
  reason: string;
}

const scheduler = fsrs();
const BAND_ORDER: DifficultyBand[] = ['band1', 'band2', 'band3', 'band4'];

function calendarDayKey(isoTimestamp: string): string {
  // Stable YYYY-MM-DD key
  return isoTimestamp.slice(0, 10);
}

function scoreQuickReview(ev: AttemptEvent): Grade {
  if (ev.outcome === 'wrong') return Rating.Again;
  if (ev.outcome === 'typo_near') return Rating.Hard;
  // Single-card Quick Review rule: typed exact -> Good; 4-choice correct -> Hard
  return ev.mode === 'typed' ? Rating.Good : Rating.Hard;
}

/**
 * First-encounter anchoring inside a drill set:
 * - Anchors on chronologically first attempt for (setId, targetWord)
 * - Later scaffolded attempts in the same set can ONLY downgrade, NEVER upgrade
 * - First-ever encounter (priorReps === 0) is strictly capped at Rating.Good (3)
 */
function scoreDrillSessionWord(events: AttemptEvent[], priorReps: number): Grade {
  const first = events[0];
  const rest = events.slice(1);

  if (first.outcome === 'wrong') {
    return Rating.Again;
  }

  const laterWrong = rest.filter((e) => e.outcome === 'wrong').length;
  const laterNear = rest.filter((e) => e.outcome === 'typo_near').length;

  if (first.outcome === 'typo_near') {
    return laterWrong > 0 ? Rating.Again : Rating.Hard;
  }

  // first.outcome === 'correct'
  if (laterWrong >= 2) return Rating.Again;
  if (laterWrong === 1 || laterNear >= 1) return Rating.Hard;

  // All attempts in set were exact correct
  if (priorReps === 0) {
    // Cap initial exposure strictly at Good
    return Rating.Good;
  }

  const usedTypedExact = events.some((e) => e.mode === 'typed' && e.outcome === 'correct');
  return usedTypedExact ? Rating.Easy : Rating.Good;
}

interface ReviewUnit {
  word: string;
  day: string;
  firstTimestamp: string;
  source: 'drill' | 'quick_review';
  events: AttemptEvent[];
}

/**
 * Rebuilds all per-word FSRS Card states deterministically from AttemptEvent logs:
 * 1. Aggregates drill events once per (setId, targetWord, day)
 * 2. Deduplicates same-day (word, YYYY-MM-DD) so doing Quick Review + a new Set on
 *    the same day counts ONLY the first review of that calendar day
 * 3. Applies first-encounter anchoring, Good cap on first exposure, and dedicated Quick Review ratings
 */
export function rebuildFsrsCardsFromLog(
  attemptLog: AttemptEvent[],
): Record<string, WordFsrsRecord> {
  if (attemptLog.length === 0) return {};

  const sorted = [...attemptLog].sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  // Step 1: Group into candidate review units
  const unitMap = new Map<string, ReviewUnit>();
  const unitOrder: string[] = [];

  for (const ev of sorted) {
    const word = normalizeWordToken(ev.targetWord);
    if (!word) continue;
    const day = calendarDayKey(ev.timestamp);
    const isQuick = ev.part === 'quick_review';
    const unitKey = isQuick ? `qr::${ev.id}` : `drill::${ev.setId}::${word}::${day}`;

    const existing = unitMap.get(unitKey);
    if (existing) {
      existing.events.push(ev);
    } else {
      unitMap.set(unitKey, {
        word,
        day,
        firstTimestamp: ev.timestamp,
        source: isQuick ? 'quick_review' : 'drill',
        events: [ev],
      });
      unitOrder.push(unitKey);
    }
  }

  // Step 2: Same-day (word, YYYY-MM-DD) deduplication — keep ONLY the first unit per word per day
  const seenWordDays = new Set<string>();
  const dedupedUnits: ReviewUnit[] = [];
  for (const key of unitOrder) {
    const unit = unitMap.get(key)!;
    const dayKey = `${unit.word}::${unit.day}`;
    if (seenWordDays.has(dayKey)) continue;
    seenWordDays.add(dayKey);
    dedupedUnits.push(unit);
  }

  // Step 3: Replay chronologically through ts-fsrs
  const records: Record<string, WordFsrsRecord> = {};

  for (const unit of dedupedUnits) {
    const reviewDate = new Date(unit.firstTimestamp);
    const prev = records[unit.word];
    const baseCard = prev ? prev.card : createEmptyCard(reviewDate);
    const priorReps = prev ? prev.totalReviews : 0;

    const rating: Grade =
      unit.source === 'quick_review'
        ? scoreQuickReview(unit.events[0])
        : scoreDrillSessionWord(unit.events, priorReps);

    const nextResult = scheduler.next(baseCard, reviewDate, rating);

    records[unit.word] = {
      word: unit.word,
      card: nextResult.card,
      totalReviews: priorReps + 1,
      lastRating: rating,
      lastReviewedAt: unit.firstTimestamp,
      lastSource: unit.source,
    };
  }

  return records;
}

/**
 * Returns words whose FSRS card is currently due (due <= now), sorted most overdue first.
 */
export function getDueReviewRecords(
  records: Record<string, WordFsrsRecord>,
  now: Date = new Date(),
): WordFsrsRecord[] {
  const nowMs = now.getTime();
  return Object.values(records)
    .filter((rec) => rec.card.due.getTime() <= nowMs)
    .sort((a, b) => a.card.due.getTime() - b.card.due.getTime());
}

/**
 * Picks up to `limit` (default 2) due words to automatically weave into new LLM-generated sets.
 */
export function pickAutoDueWordsForPrompt(
  records: Record<string, WordFsrsRecord>,
  now: Date = new Date(),
  limit = 2,
): string[] {
  return getDueReviewRecords(records, now)
    .slice(0, limit)
    .map((r) => r.word);
}

/**
 * Returns mastered words (Review state & stability > 21 days) as an exclusion list for Prompt generation,
 * strictly capped at `maxCount` (default 150) most recently reviewed words to prevent prompt bloat.
 */
export function getMasteredExcludeWords(
  records: Record<string, WordFsrsRecord>,
  maxCount = 150,
): string[] {
  return Object.values(records)
    .filter((r) => r.card.state === State.Review && r.card.stability > 21)
    .sort((a, b) => b.lastReviewedAt.localeCompare(a.lastReviewedAt))
    .slice(0, maxCount)
    .map((r) => r.word);
}

function outcomeToPoint(outcome: AttemptOutcome): number {
  if (outcome === 'correct') return 1;
  if (outcome === 'typo_near') return 0.5;
  return 0;
}

/**
 * Rolling 2–3 set moving average dynamic band adjustment:
 * Requires >= 2 substantially completed sets (>= 10 logged drill events each) to avoid single-run yo-yoing.
 * > 85% -> suggest +1 band; < 55% -> suggest -1 band.
 */
export function computeDynamicBandAdvice(
  attemptLog: AttemptEvent[],
  currentBand: DifficultyBand,
): DynamicBandAdvice {
  const drillOnly = attemptLog
    .filter((e) => e.part !== 'quick_review')
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  // Group into set sessions by (setId, calendarDay)
  const sessions = new Map<string, { lastTs: string; points: number; count: number }>();
  for (const ev of drillOnly) {
    const sessionKey = `${ev.setId}::${calendarDayKey(ev.timestamp)}`;
    const prev = sessions.get(sessionKey);
    const pt = outcomeToPoint(ev.outcome);
    if (!prev) {
      sessions.set(sessionKey, { lastTs: ev.timestamp, points: pt, count: 1 });
    } else {
      prev.lastTs = ev.timestamp;
      prev.points += pt;
      prev.count += 1;
    }
  }

  // Keep substantially completed sessions (>= 10 events), take latest 3
  const completed = Array.from(sessions.values())
    .filter((s) => s.count >= 10)
    .sort((a, b) => b.lastTs.localeCompare(a.lastTs))
    .slice(0, 3);

  if (completed.length < 2) {
    return {
      action: 'insufficient_data',
      currentBand,
      suggestedBand: currentBand,
      setsEvaluated: completed.length,
      rollingAccuracy:
        completed.length === 1 ? completed[0].points / completed[0].count : 0,
      reason: '完成 2 组以上完整练习后，系统将按最近 2–3 组移动平均正确率给出动态升降档建议。',
    };
  }

  const totalPoints = completed.reduce((sum, s) => sum + s.points, 0);
  const totalCount = completed.reduce((sum, s) => sum + s.count, 0);
  const rollingAccuracy = totalCount > 0 ? totalPoints / totalCount : 0;

  const bandIdx = BAND_ORDER.indexOf(currentBand);

  if (rollingAccuracy > 0.85 && bandIdx < BAND_ORDER.length - 1) {
    const nextBand = BAND_ORDER[bandIdx + 1];
    return {
      action: 'level_up',
      currentBand,
      suggestedBand: nextBand,
      setsEvaluated: completed.length,
      rollingAccuracy,
      reason: `最近 ${completed.length} 组移动平均正确率达 ${Math.round(rollingAccuracy * 100)}%（> 85%），建议升至下一阅读难度带以保持挑战度。`,
    };
  }

  if (rollingAccuracy < 0.55 && bandIdx > 0) {
    const prevBand = BAND_ORDER[bandIdx - 1];
    return {
      action: 'level_down',
      currentBand,
      suggestedBand: prevBand,
      setsEvaluated: completed.length,
      rollingAccuracy,
      reason: `最近 ${completed.length} 组移动平均正确率为 ${Math.round(rollingAccuracy * 100)}%（< 55%），建议暂降一档稳固语感与高频搭配。`,
    };
  }

  return {
    action: 'stay',
    currentBand,
    suggestedBand: currentBand,
    setsEvaluated: completed.length,
    rollingAccuracy,
    reason: `最近 ${completed.length} 组移动平均正确率为 ${Math.round(rollingAccuracy * 100)}%，正处于最佳最近发展区（55%–85%），建议维持当前档位。`,
  };
}

export function formatRelativeDue(dueDate: Date, now: Date = new Date()): string {
  const diffMs = dueDate.getTime() - now.getTime();
  const absHours = Math.abs(diffMs) / (1000 * 60 * 60);

  if (diffMs <= 0) {
    if (absHours < 1) return '刚刚到期';
    if (absHours < 24) return `已到期 ${Math.round(absHours)} 小时`;
    return `已到期 ${Math.round(absHours / 24)} 天`;
  }

  if (absHours < 1) return `${Math.max(1, Math.round(absHours * 60))} 分钟后`;
  if (absHours < 24) return `${Math.round(absHours)} 小时后`;
  return `${Math.round(absHours / 24)} 天后`;
}
