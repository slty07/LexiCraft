import {
  generateFirstLetterHint,
  type AnyVocabSetV2,
} from '@/schemas/vocabSet';
import type { AttemptEvent } from '@/storage/db';
import { deterministicShuffle, levenshteinDistance } from '@/lib/drillReducer';
import { normalizeWordToken } from '@/lib/lemmatizer';

export interface QuickReviewCard {
  id: string;
  word: string; // canonical lemma
  answer: string; // surface form expected in sentence
  acceptedForms: string[];
  grammarHint: string;
  firstLetterHint: string;
  zhGloss: string;
  ipa: string;
  sentenceWithBlank: string;
  sourceLabel: string; // e.g. "Band 3 · Part 2" or "Band 3 · 例句"
  sourceSetId: string;
  choices: string[]; // 4 shuffled surface/word options for choice mode
  rationale: string;
}

interface CandidatePromptSource {
  answer: string;
  acceptedForms: string[];
  grammarHint: string;
  sentenceWithBlank: string;
  sourceLabel: string;
  sourceSetId: string;
  peerPoolWords: string[];
  rationale: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts a single sentence containing {{blankIndex}} from a Part 4 cloze passage
 * and replaces {{blankIndex}} with ______, filling other blanks with their answers
 * so the standalone review card reads naturally!
 */
function extractClozeSentenceForBlank(
  passage: string,
  targetBlankIndex: number,
  allBlanks: { index: number; answer: string }[],
): string | null {
  const marker = `{{${targetBlankIndex}}}`;
  if (!passage.includes(marker)) return null;

  // Replace other blanks with their answers first
  let resolved = passage;
  for (const b of allBlanks) {
    if (b.index !== targetBlankIndex) {
      resolved = resolved.replace(`{{${b.index}}}`, b.answer);
    }
  }

  // Split into sentences conservatively on ". " / "? " / "! "
  const sentences = resolved.split(/(?<=[.!?])\s+/);
  const found = sentences.find((s) => s.includes(marker));
  if (!found) return null;
  return found.replace(marker, '______');
}

/**
 * Collects ALL distinct sentence sources for a target lemma across all sets and parts,
 * then rotates based on prior review count so the user never memorizes just one fixed sentence.
 */
export function buildQuickReviewDeck(params: {
  targetLemmas: string[];
  allSets: AnyVocabSetV2[];
  attemptLog: AttemptEvent[];
  seed?: number;
}): QuickReviewCard[] {
  const { targetLemmas, allSets, attemptLog } = params;
  const seed = params.seed ?? Date.now();

  // Build global fallback distractor pool from all words across sets
  const globalWordPool = Array.from(
    new Set(
      allSets.flatMap((s) => [
        ...s.targetWords.map((w) => w.word),
        ...s.part2_nuance.flatMap((g) => g.pool.map((p) => p.word)),
        ...s.part3_collocation.flatMap((g) => g.pool.map((p) => p.word)),
      ]),
    ),
  );

  const cards: QuickReviewCard[] = [];

  targetLemmas.forEach((rawLemma, cardIdx) => {
    const lemma = normalizeWordToken(rawLemma);
    if (!lemma) return;

    const sources: CandidatePromptSource[] = [];
    let metaGloss = '';
    let metaIpa = '';
    let metaPos = '';

    for (const set of allSets) {
      // 1. Target word example sentence
      const entry = set.targetWords.find(
        (w) => normalizeWordToken(w.lemma || w.word) === lemma,
      );
      if (entry) {
        if (!metaGloss) metaGloss = entry.zhGloss;
        if (!metaIpa) metaIpa = entry.ipa;
        if (!metaPos) metaPos = entry.pos;

        const re = new RegExp(`\\b${escapeRegExp(entry.word)}\\b`, 'i');
        if (re.test(entry.example)) {
          sources.push({
            answer: entry.word,
            acceptedForms: [entry.word],
            grammarHint: entry.pos,
            sentenceWithBlank: entry.example.replace(re, '______'),
            sourceLabel: `${set.meta.band.toUpperCase()} · 核心例句`,
            sourceSetId: set.id,
            peerPoolWords: [],
            rationale: `${entry.zhGloss}（${entry.enGloss}）`,
          });
        }
      }

      // 2. Part 2 & Part 3 contrast slots where this word is correctWordId
      for (const grp of [...set.part2_nuance, ...set.part3_collocation]) {
        const poolWord = grp.pool.find((w) => normalizeWordToken(w.word) === lemma);
        if (!poolWord) continue;
        if (!metaGloss) metaGloss = poolWord.zhGloss;
        if (!metaIpa) metaIpa = poolWord.ipa;
        const peers = grp.pool
          .filter((p) => p.id !== poolWord.id)
          .map((p) => p.word);

        for (const slot of grp.slots) {
          if (slot.correctWordId === poolWord.id) {
            const v = slot.verdicts.find((x) => x.wordId === poolWord.id);
            sources.push({
              answer: poolWord.word,
              acceptedForms: [poolWord.word],
              grammarHint: grp.kind === 'collocation' ? 'v.' : metaPos || 'adj.',
              sentenceWithBlank: slot.sentenceWithBlank,
              sourceLabel: `${set.meta.band.toUpperCase()} · ${grp.kind === 'nuance' ? 'Part 2 语境' : 'Part 3 搭配'}`,
              sourceSetId: set.id,
              peerPoolWords: peers,
              rationale: v?.explanation ?? poolWord.zhGloss,
            });
          }
        }
      }

      // 3. Part 4 cloze sentence
      if (set.kind === 'standard') {
        for (const blank of set.part4_cloze.blanks) {
          if (normalizeWordToken(blank.answerLemma) !== lemma) continue;
          const sentence = extractClozeSentenceForBlank(
            set.part4_cloze.passageWithMarkers,
            blank.index,
            set.part4_cloze.blanks,
          );
          if (sentence) {
            sources.push({
              answer: blank.answer,
              acceptedForms: blank.acceptedForms,
              grammarHint: blank.grammarHint,
              sentenceWithBlank: sentence,
              sourceLabel: `${set.meta.band.toUpperCase()} · Part 4 语篇`,
              sourceSetId: set.id,
              peerPoolWords: set.part4_cloze.wordBank
                .filter((w) => normalizeWordToken(w.baseLemma) !== lemma)
                .map((w) => w.word),
              rationale: blank.rationale,
            });
          }
        }
      }
    }

    if (sources.length === 0) return;

    // Rotate sentence across sets & parts using prior quick_review count for this word
    const priorQuickCount = attemptLog.filter(
      (e) => e.part === 'quick_review' && normalizeWordToken(e.targetWord) === lemma,
    ).length;
    const chosen = sources[priorQuickCount % sources.length];

    // Build 4-option choice list (prefer semantic peers from the same contrast pool!)
    const distractorCandidates = [
      ...chosen.peerPoolWords,
      ...deterministicShuffle(globalWordPool, seed + cardIdx * 41),
    ].filter((w) => normalizeWordToken(w) !== lemma && w.toLowerCase() !== chosen.answer.toLowerCase());

    const uniqueDistractors: string[] = [];
    for (const d of distractorCandidates) {
      if (!uniqueDistractors.some((x) => x.toLowerCase() === d.toLowerCase())) {
        uniqueDistractors.push(d);
      }
      if (uniqueDistractors.length === 3) break;
    }

    const choices = deterministicShuffle([chosen.answer, ...uniqueDistractors], seed + cardIdx * 73);

    cards.push({
      id: `qr_${lemma}_${priorQuickCount}_${cardIdx}`,
      word: lemma,
      answer: chosen.answer,
      acceptedForms: chosen.acceptedForms,
      grammarHint: chosen.grammarHint,
      firstLetterHint: generateFirstLetterHint(chosen.answer),
      zhGloss: metaGloss,
      ipa: metaIpa,
      sentenceWithBlank: chosen.sentenceWithBlank,
      sourceLabel: chosen.sourceLabel,
      sourceSetId: chosen.sourceSetId,
      choices,
      rationale: chosen.rationale,
    });
  });

  return cards;
}

export function gradeQuickReviewTyped(
  rawInput: string,
  card: QuickReviewCard,
): 'correct' | 'typo_near' | 'wrong' {
  const clean = rawInput.trim().toLowerCase();
  if (!clean) return 'wrong';
  const accepted = card.acceptedForms.map((f) => f.trim().toLowerCase());
  if (accepted.includes(clean)) return 'correct';
  if (clean === card.word.toLowerCase()) return 'typo_near';
  if (clean.length >= 4) {
    const dist = Math.min(...accepted.map((a) => levenshteinDistance(clean, a)));
    if (dist === 1) return 'typo_near';
  }
  return 'wrong';
}
