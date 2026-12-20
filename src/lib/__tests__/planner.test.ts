import { describe, expect, it } from 'vitest';
import { planPracticeQueue, type WordRelationEdge } from '@/lib/practicePlanner';

describe('offline batch practice planner (planPracticeQueue)', () => {
  it('Stage 1a: merges derivational cognates and inflections before routing', () => {
    const res = planPracticeQueue([
      { word: 'mitigate' },
      { word: 'mitigation' },
      { word: 'mitigated' },
      { word: 'cursory' },
    ]);

    expect(res.mergedCognates).toHaveLength(1);
    expect(res.mergedCognates[0].kept).toBe('mitigate');
    expect(res.mergedCognates[0].merged).toEqual(['mitigation']);
    expect(res.batches).toHaveLength(1);
    expect(res.batches[0].template).toBe('standard');
    expect(res.batches[0].words).toEqual(['mitigate', 'cursory']);
    expect(res.batches[0].fillNeeded).toBe(3);
  });

  it('Stage 1b + 2: routes words sharing local poolPeers into a nuance-only batch (Part 2 + Part 3)', () => {
    const res = planPracticeQueue([
      { word: 'cursory', poolPeers: ['concise', 'succinct', 'laconic'] },
      { word: 'laconic', poolPeers: ['concise', 'succinct', 'cursory'] },
      { word: 'bolster', poolPeers: ['inflate', 'erect', 'accumulate'] },
      { word: 'tenuous' },
    ]);

    const nuanceBatch = res.batches.find((b) => b.template === 'nuance');
    const stdBatch = res.batches.find((b) => b.template === 'standard');

    expect(nuanceBatch).toBeDefined();
    expect(nuanceBatch?.words).toEqual(['cursory', 'laconic']);
    expect(nuanceBatch?.poolFillNeeded).toBe(2); // needs 2 peers to form 4-word contrast pool
    expect(nuanceBatch?.fillNeeded).toBe(0);

    expect(stdBatch).toBeDefined();
    expect(stdBatch?.words).toEqual(['bolster', 'tenuous']);
    expect(stdBatch?.fillNeeded).toBe(3);
  });

  it('splits oversized near-synonym clusters (>4 words) cleanly into balanced 2..4 sub-batches', () => {
    const words = [
      { word: 'concise' },
      { word: 'succinct' },
      { word: 'cursory' },
      { word: 'laconic' },
      { word: 'terse' },
    ];
    const edges: WordRelationEdge[] = [
      { a: 'concise', b: 'succinct', relation: 'near_synonym', source: 'llm', sharedSense: 'clear briefness' },
      { a: 'succinct', b: 'laconic', relation: 'near_synonym', source: 'llm', sharedSense: 'few words' },
      { a: 'laconic', b: 'terse', relation: 'near_synonym', source: 'llm', sharedSense: 'blunt brevity' },
      { a: 'terse', b: 'cursory', relation: 'near_synonym', source: 'llm', sharedSense: 'brief treatment' },
    ];

    const res = planPracticeQueue(words, edges);
    expect(res.batches.every((b) => b.template === 'nuance')).toBe(true);
    expect(res.batches.length).toBe(2);
    // Every sub-batch must be between 2 and 4 words (no stranded singleton!)
    for (const batch of res.batches) {
      expect(batch.words.length).toBeGreaterThanOrEqual(2);
      expect(batch.words.length).toBeLessThanOrEqual(4);
    }
    const allWords = res.batches.flatMap((b) => b.words).sort();
    expect(allWords).toEqual(['concise', 'cursory', 'laconic', 'succinct', 'terse']);
  });

  it('separates opposite pairs into different standard batches and respects manual override priority', () => {
    const words = [
      { word: 'mitigate' },
      { word: 'exacerbate' },
      { word: 'bolster' },
      { word: 'undermine' },
      { word: 'pervasive' },
    ];
    const edges: WordRelationEdge[] = [
      { a: 'mitigate', b: 'exacerbate', relation: 'opposite', source: 'llm' },
      { a: 'bolster', b: 'undermine', relation: 'opposite', source: 'llm' },
    ];

    const res = planPracticeQueue(words, edges);
    expect(res.splitOpposites).toHaveLength(2);
    expect(res.batches.length).toBe(2);
    for (const batch of res.batches) {
      expect(batch.template).toBe('standard');
      expect(batch.words.includes('mitigate') && batch.words.includes('exacerbate')).toBe(false);
      expect(batch.words.includes('bolster') && batch.words.includes('undermine')).toBe(false);
    }

    // Manual 'unrelated' override should unlink a local pool_peer edge
    const unlinked = planPracticeQueue(
      [
        { word: 'cursory', poolPeers: ['laconic'] },
        { word: 'laconic', poolPeers: ['cursory'] },
      ],
      [{ a: 'cursory', b: 'laconic', relation: 'unrelated', source: 'manual' }],
    );
    expect(unlinked.batches).toHaveLength(1);
    expect(unlinked.batches[0].template).toBe('standard');
  });

  it('packs 7 independent words into a full 5-word standard batch + a 2-word batch (fillNeeded=3)', () => {
    const res = planPracticeQueue([
      { word: 'alpha' },
      { word: 'bravo' },
      { word: 'charlie' },
      { word: 'delta' },
      { word: 'echo' },
      { word: 'foxtrot' },
      { word: 'golf' },
    ]);

    expect(res.batches).toHaveLength(2);
    expect(res.batches[0].words).toHaveLength(5);
    expect(res.batches[0].fillNeeded).toBe(0);
    expect(res.batches[1].words).toHaveLength(2);
    expect(res.batches[1].fillNeeded).toBe(3);
  });
});
