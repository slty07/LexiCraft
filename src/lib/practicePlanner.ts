import { areCognatesOrSameWord, lemmatizeWord, normalizeWordToken } from '@/lib/lemmatizer';

export type WordRelationType = 'near_synonym' | 'opposite' | 'unrelated';
export type EdgeSource = 'pool_peer' | 'llm' | 'manual';

export interface WordRelationEdge {
  a: string;
  b: string;
  relation: WordRelationType;
  source: EdgeSource;
  sharedSense?: string;
}

export interface PlannerWordInput {
  word: string;
  lemma?: string;
  poolPeers?: string[];
}

export interface MergedCognateGroup {
  kept: string;
  merged: string[];
}

export interface PlannedPracticeBatch {
  id: string;
  template: 'standard' | 'nuance';
  words: string[];
  /** For standard batches: how many words still need to be filled to reach 5. */
  fillNeeded: number;
  /** For nuance batches: how many extra distractors are needed to form a 4-word contrast pool. */
  poolFillNeeded: number;
  sharedSense?: string;
  reason: string;
}

export interface PracticePlanResult {
  batches: PlannedPracticeBatch[];
  mergedCognates: MergedCognateGroup[];
  effectiveEdges: WordRelationEdge[];
  splitOpposites: [string, string][];
}

function canonicalPairKey(a: string, b: string): string {
  return a < b ? `${a}||${b}` : `${b}||${a}`;
}

class DisjointSet {
  private parent = new Map<string, string>();

  constructor(items: string[]) {
    for (const item of items) {
      this.parent.set(item, item);
    }
  }

  find(x: string): string {
    const p = this.parent.get(x);
    if (!p || p === x) return x;
    const root = this.find(p);
    this.parent.set(x, root);
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      // Deterministic root choice (lexicographically smaller)
      if (ra < rb) {
        this.parent.set(rb, ra);
      } else {
        this.parent.set(ra, rb);
      }
    }
  }
}

/**
 * Splits a near-synonym cluster with size > 4 into balanced sub-clusters of size 2..4,
 * preferring edges' sharedSense labels when available so no singleton gets stranded.
 */
function splitOversizedNuanceCluster(
  members: string[],
  synonymEdges: WordRelationEdge[],
): { words: string[]; sharedSense?: string }[] {
  if (members.length <= 4) {
    const sense = synonymEdges.find(
      (e) => members.includes(e.a) && members.includes(e.b) && e.sharedSense,
    )?.sharedSense;
    return [{ words: members, sharedSense: sense }];
  }

  // Try grouping by sharedSense first if edges carry distinct sense labels
  const senseBuckets = new Map<string, Set<string>>();
  for (const edge of synonymEdges) {
    if (!edge.sharedSense) continue;
    if (!members.includes(edge.a) || !members.includes(edge.b)) continue;
    const key = edge.sharedSense.trim().toLowerCase();
    if (!senseBuckets.has(key)) senseBuckets.set(key, new Set());
    senseBuckets.get(key)!.add(edge.a);
    senseBuckets.get(key)!.add(edge.b);
  }

  const assigned = new Set<string>();
  const result: { words: string[]; sharedSense?: string }[] = [];

  if (senseBuckets.size >= 2) {
    const orderedBuckets = Array.from(senseBuckets.entries()).sort(
      (a, b) => b[1].size - a[1].size,
    );
    for (const [senseKey, setMembers] of orderedBuckets) {
      const fresh = Array.from(setMembers).filter((w) => !assigned.has(w));
      if (fresh.length >= 2 && fresh.length <= 4) {
        fresh.forEach((w) => assigned.add(w));
        result.push({ words: fresh.sort(), sharedSense: senseKey });
      }
    }
  }

  const remaining = members.filter((w) => !assigned.has(w)).sort();
  if (remaining.length === 0) return result;

  // If 1 leftover remains after sense-splitting, attach it to a sub-group of size < 4 if possible
  if (remaining.length === 1 && result.length > 0) {
    const spot = result.find((g) => g.words.length < 4);
    if (spot) {
      spot.words.push(remaining[0]);
      spot.words.sort();
      return result;
    }
  }

  // Balanced chunking into sizes 2..4 (e.g., 5 -> 3+2, 6 -> 3+3, 7 -> 4+3, 8 -> 4+4)
  const chunks: string[][] = [];
  let idx = 0;
  while (idx < remaining.length) {
    const left = remaining.length - idx;
    if (left === 5) {
      chunks.push(remaining.slice(idx, idx + 3));
      chunks.push(remaining.slice(idx + 3, idx + 5));
      break;
    } else if (left === 6) {
      chunks.push(remaining.slice(idx, idx + 3));
      chunks.push(remaining.slice(idx + 3, idx + 6));
      break;
    } else if (left <= 4) {
      chunks.push(remaining.slice(idx));
      break;
    } else {
      chunks.push(remaining.slice(idx, idx + 4));
      idx += 4;
    }
  }

  for (const chunk of chunks) {
    const sense = synonymEdges.find(
      (e) => chunk.includes(e.a) && chunk.includes(e.b) && e.sharedSense,
    )?.sharedSense;
    result.push({ words: chunk, sharedSense: sense });
  }

  return result;
}

/**
 * Offline deterministic batch practice planner:
 * Stage 1a: Lemmatize & merge derivational cognates (e.g. mitigate + mitigation -> mitigate)
 * Stage 1b: Harvest local poolPeers evidence as strong near_synonym edges
 * Stage 1c: Merge external (LLM / manual) relation edges with priority manual > llm > pool_peer
 * Stage 2:  Union-Find clustering for near-synonyms (Part 2 + Part 3 nuance template)
 *           and conflict-aware bin packing (cap 5) for independent words (splitting opposites).
 */
export function planPracticeQueue(
  inputWords: PlannerWordInput[],
  externalEdges: WordRelationEdge[] = [],
): PracticePlanResult {
  // --- Stage 1a: Preprocess & Cognate Merge ---
  const canonicals: string[] = [];
  const mergedMap = new Map<string, string[]>();
  const aliasToCanonical = new Map<string, string>();
  const peersByCanonical = new Map<string, Set<string>>();

  for (const item of inputWords) {
    const rawNorm = normalizeWordToken(item.lemma || item.word);
    if (!rawNorm) continue;
    const lemma = lemmatizeWord(rawNorm);

    // Check exact match or cognate match against already-accepted canonicals
    const existing = canonicals.find((c) => areCognatesOrSameWord(c, lemma));
    if (existing) {
      if (lemma !== existing) {
        const list = mergedMap.get(existing) ?? [];
        if (!list.includes(item.word)) list.push(item.word);
        mergedMap.set(existing, list);
      }
      aliasToCanonical.set(rawNorm, existing);
      aliasToCanonical.set(lemma, existing);
      const peerSet = peersByCanonical.get(existing) ?? new Set<string>();
      for (const p of item.poolPeers ?? []) {
        const pLemma = lemmatizeWord(p);
        if (pLemma) peerSet.add(pLemma);
      }
      peersByCanonical.set(existing, peerSet);
    } else {
      canonicals.push(lemma);
      aliasToCanonical.set(rawNorm, lemma);
      aliasToCanonical.set(lemma, lemma);
      const peerSet = new Set<string>();
      for (const p of item.poolPeers ?? []) {
        const pLemma = lemmatizeWord(p);
        if (pLemma) peerSet.add(pLemma);
      }
      peersByCanonical.set(lemma, peerSet);
    }
  }

  const mergedCognates: MergedCognateGroup[] = Array.from(mergedMap.entries()).map(
    ([kept, merged]) => ({ kept, merged }),
  );

  // --- Stage 1b + 1c: Edge Merging (priority: manual > llm > pool_peer) ---
  const sourcePriority: Record<EdgeSource, number> = {
    pool_peer: 1,
    llm: 2,
    manual: 3,
  };
  const edgeMap = new Map<string, WordRelationEdge>();

  const registerEdge = (edge: WordRelationEdge) => {
    const a = aliasToCanonical.get(lemmatizeWord(edge.a)) ?? aliasToCanonical.get(normalizeWordToken(edge.a));
    const b = aliasToCanonical.get(lemmatizeWord(edge.b)) ?? aliasToCanonical.get(normalizeWordToken(edge.b));
    if (!a || !b || a === b) return;
    const [u, v] = a < b ? [a, b] : [b, a];
    const key = canonicalPairKey(u, v);
    const prev = edgeMap.get(key);
    if (!prev || sourcePriority[edge.source] >= sourcePriority[prev.source]) {
      edgeMap.set(key, {
        a: u,
        b: v,
        relation: edge.relation,
        source: edge.source,
        sharedSense: edge.sharedSense ?? prev?.sharedSense,
      });
    }
  };

  // Local poolPeers evidence
  for (let i = 0; i < canonicals.length; i++) {
    for (let j = i + 1; j < canonicals.length; j++) {
      const u = canonicals[i];
      const v = canonicals[j];
      const uPeers = peersByCanonical.get(u);
      const vPeers = peersByCanonical.get(v);
      if (uPeers?.has(v) || vPeers?.has(u)) {
        registerEdge({
          a: u,
          b: v,
          relation: 'near_synonym',
          source: 'pool_peer',
          sharedSense: '历史同选项池辨析词',
        });
      }
    }
  }

  // Merge external LLM / manual edges
  for (const edge of externalEdges) {
    registerEdge(edge);
  }

  const effectiveEdges = Array.from(edgeMap.values());
  const synonymEdges = effectiveEdges.filter((e) => e.relation === 'near_synonym');
  const oppositeEdges = effectiveEdges.filter((e) => e.relation === 'opposite');

  // --- Stage 2: Union-Find clustering for near-synonyms ---
  const dsu = new DisjointSet(canonicals);
  for (const edge of synonymEdges) {
    dsu.union(edge.a, edge.b);
  }

  const components = new Map<string, string[]>();
  for (const w of canonicals) {
    const root = dsu.find(w);
    const list = components.get(root) ?? [];
    list.push(w);
    components.set(root, list);
  }

  const batches: PlannedPracticeBatch[] = [];
  const independentWords: string[] = [];
  let batchSeq = 1;

  for (const members of components.values()) {
    if (members.length >= 2) {
      const subGroups = splitOversizedNuanceCluster(members.sort(), synonymEdges);
      for (const sub of subGroups) {
        batches.push({
          id: `plan_nuance_${batchSeq++}`,
          template: 'nuance',
          words: sub.words,
          fillNeeded: 0,
          poolFillNeeded: Math.max(0, 4 - sub.words.length),
          sharedSense: sub.sharedSense,
          reason: sub.sharedSense
            ? `近义词群（${sub.sharedSense}）：仅生成语境辨析与搭配两类题，避免释义与完形互扰`
            : '近义词群：仅生成语境辨析与搭配两类题，专注微差辨析',
        });
      }
    } else {
      independentWords.push(members[0]);
    }
  }

  // --- Conflict-aware bin packing (cap 5) for independent words: split opposites ---
  const oppositeAdj = new Map<string, Set<string>>();
  const splitOpposites: [string, string][] = [];
  for (const edge of oppositeEdges) {
    if (!independentWords.includes(edge.a) || !independentWords.includes(edge.b)) continue;
    if (!oppositeAdj.has(edge.a)) oppositeAdj.set(edge.a, new Set());
    if (!oppositeAdj.has(edge.b)) oppositeAdj.set(edge.b, new Set());
    oppositeAdj.get(edge.a)!.add(edge.b);
    oppositeAdj.get(edge.b)!.add(edge.a);
    splitOpposites.push([edge.a, edge.b]);
  }

  const standardBins: string[][] = [];
  for (const word of independentWords) {
    const forbidden = oppositeAdj.get(word);
    let placed = false;
    for (const bin of standardBins) {
      if (bin.length >= 5) continue;
      const hasOpposite = forbidden ? bin.some((m) => forbidden.has(m)) : false;
      if (!hasOpposite) {
        bin.push(word);
        placed = true;
        break;
      }
    }
    if (!placed) {
      standardBins.push([word]);
    }
  }

  for (const bin of standardBins) {
    const fillNeeded = Math.max(0, 5 - bin.length);
    batches.push({
      id: `plan_std_${batchSeq++}`,
      template: 'standard',
      words: bin,
      fillNeeded,
      poolFillNeeded: 0,
      reason:
        fillNeeded === 0
          ? '5 个彼此独立词汇：生成完整 4 阶标准题组'
          : `${bin.length} 个独立词汇：自动按当前档位/到期词补足 ${fillNeeded} 词后生成标准 4 阶题组`,
    });
  }

  return {
    batches,
    mergedCognates,
    effectiveEdges,
    splitOpposites,
  };
}
