import type { AnyVocabSetV2, ConnotationLevel } from '@/schemas/vocabSet';
import { getLookupCandidates, lemmatizeWord, normalizeWordToken } from '@/lib/lemmatizer';
import { lookupOfflineDict } from '@/lib/offlineDict';
import {
  getCachedAiWordCard,
  getCachedDictEntry,
  getDefaultStores,
  putCachedDictEntry,
  type CachedDictEntry,
  type LexiDbStores,
} from '@/storage/db';

export interface LocalWordLookupResult {
  tier: 'L1_LOCAL';
  queriedWord: string;
  word: string;
  lemma: string;
  ipa: string;
  pos: string;
  zhGloss: string;
  enGloss: string;
  connotationLevel: ConnotationLevel;
  register: string;
  collocations: string[];
  example?: string;
  exampleZh?: string;
  isTargetWord: boolean;
  fromOtherSet?: boolean;
  /** Other lemmas from the same contrast pool (local near-synonym evidence for Wordbook planner). */
  poolPeers: string[];
}

export interface AiCachedWordLookupResult {
  tier: 'L1_AI_CACHED';
  queriedWord: string;
  word: string;
  lemma: string;
  ipa: string;
  pos: string;
  zhGloss: string;
  enGloss: string;
  connotationLevel: ConnotationLevel;
  register: string;
  collocations: string[];
  example?: string;
  exampleZh?: string;
  nuanceNote?: string;
  model?: string;
}

export interface OfflineDictLookupResult {
  tier: 'L1_OFFLINE_DICT';
  queriedWord: string;
  word: string;
  lemma: string;
  ipa: string;
  zhGloss: string;
}

export interface RemoteWordLookupResult {
  tier: 'L2_REMOTE' | 'L2_CACHED';
  queriedWord: string;
  word: string;
  lemma: string;
  ipa: string;
  meanings: {
    partOfSpeech: string;
    definitions: { definition: string; example?: string }[];
  }[];
}

export interface FallbackWordLookupResult {
  tier: 'FALLBACK';
  queriedWord: string;
  lemma: string;
  reason: 'not_found' | 'network_error';
  message: string;
}

export type WordLookupResult =
  | LocalWordLookupResult
  | AiCachedWordLookupResult
  | OfflineDictLookupResult
  | RemoteWordLookupResult
  | FallbackWordLookupResult;

function collectPoolPeersForWord(lemma: string, vocabSet: AnyVocabSetV2): string[] {
  const peers = new Set<string>();
  const allClusters = [...vocabSet.part2_nuance, ...vocabSet.part3_collocation];
  for (const cluster of allClusters) {
    const clusterLemmas = cluster.pool.map((w) => normalizeWordToken(w.word));
    if (clusterLemmas.includes(lemma)) {
      for (const peer of clusterLemmas) {
        if (peer !== lemma) peers.add(peer);
      }
    }
  }
  return Array.from(peers);
}

function searchSingleVocabSet(
  rawWord: string,
  candidates: Set<string>,
  vocabSet: AnyVocabSetV2,
  fromOtherSet: boolean,
): LocalWordLookupResult | null {
  // 1. Check targetWords
  for (const entry of vocabSet.targetWords) {
    const entryNorm = normalizeWordToken(entry.word);
    const lemmaNorm = normalizeWordToken(entry.lemma);
    if (candidates.has(entryNorm) || candidates.has(lemmaNorm)) {
      return {
        tier: 'L1_LOCAL',
        queriedWord: rawWord,
        word: entry.word,
        lemma: lemmaNorm,
        ipa: entry.ipa,
        pos: entry.pos,
        zhGloss: entry.zhGloss,
        enGloss: entry.enGloss,
        connotationLevel: entry.connotationLevel,
        register: entry.register,
        collocations: entry.collocations,
        example: entry.example,
        exampleZh: entry.exampleZh,
        isTargetWord: true,
        fromOtherSet,
        poolPeers: collectPoolPeersForWord(lemmaNorm, vocabSet),
      };
    }
  }

  // 2. Check all Part 2 & Part 3 shared contrast pools
  for (const cluster of [...vocabSet.part2_nuance, ...vocabSet.part3_collocation]) {
    for (const cw of cluster.pool) {
      const cwNorm = normalizeWordToken(cw.word);
      if (candidates.has(cwNorm)) {
        const peers = cluster.pool
          .map((p) => normalizeWordToken(p.word))
          .filter((p) => p !== cwNorm);
        return {
          tier: 'L1_LOCAL',
          queriedWord: rawWord,
          word: cw.word,
          lemma: cwNorm,
          ipa: cw.ipa,
          pos: cluster.kind === 'collocation' ? 'v. / contrast pool' : 'adj. / contrast pool',
          zhGloss: cw.zhGloss,
          enGloss: cw.coreGloss,
          connotationLevel: cw.connotationLevel,
          register: cw.register,
          collocations: cw.goodCollocations,
          isTargetWord: cw.isTarget,
          fromOtherSet,
          poolPeers: peers,
        };
      }
    }
  }

  return null;
}

/**
 * L1 zero-latency lookup: searches active v2 set first, then falls back across allSets (built-in + custom).
 */
export function lookupLocalWord(
  rawWord: string,
  vocabSet?: AnyVocabSetV2 | null,
  allSets?: AnyVocabSetV2[],
): LocalWordLookupResult | null {
  const candidates = new Set(getLookupCandidates(rawWord));
  if (candidates.size === 0) return null;

  if (vocabSet) {
    const activeHit = searchSingleVocabSet(rawWord, candidates, vocabSet, false);
    if (activeHit) return activeHit;
  }

  if (allSets && allSets.length > 0) {
    for (const s of allSets) {
      if (vocabSet && s.id === vocabSet.id) continue;
      const hit = searchSingleVocabSet(rawWord, candidates, s, true);
      if (hit) return hit;
    }
  }

  return null;
}

interface RawFreeDictEntry {
  word: string;
  phonetic?: string;
  phonetics?: { text?: string }[];
  meanings?: {
    partOfSpeech?: string;
    definitions?: { definition?: string; example?: string }[];
  }[];
}

function normalizeRemoteEntry(raw: RawFreeDictEntry): CachedDictEntry {
  const ipa =
    raw.phonetic ||
    raw.phonetics?.find((p) => p.text && p.text.trim().length > 0)?.text ||
    '';

  const meanings = (raw.meanings ?? [])
    .slice(0, 3)
    .map((m) => ({
      partOfSpeech: m.partOfSpeech ?? 'word',
      definitions: (m.definitions ?? [])
        .filter((d) => d.definition)
        .slice(0, 2)
        .map((d) => ({
          definition: d.definition!,
          example: d.example,
        })),
    }))
    .filter((m) => m.definitions.length > 0);

  return {
    word: raw.word,
    ipa,
    meanings,
    fetchedAt: new Date().toISOString(),
  };
}

export async function lookupWord(
  rawWord: string,
  options?: {
    vocabSet?: AnyVocabSetV2 | null;
    allSets?: AnyVocabSetV2[];
    stores?: LexiDbStores;
    fetchImpl?: typeof fetch;
    skipOfflineDict?: boolean;
    remoteTimeoutMs?: number;
  },
): Promise<WordLookupResult> {
  // L1: Active set -> All sets in library
  const localHit = lookupLocalWord(rawWord, options?.vocabSet, options?.allSets);
  if (localHit) return localHit;

  const lemma = lemmatizeWord(rawWord);
  const candidates = getLookupCandidates(rawWord);
  if (candidates.length === 0) {
    return {
      tier: 'FALLBACK',
      queriedWord: rawWord,
      lemma: rawWord,
      reason: 'not_found',
      message: '未识别到有效英文单词。',
    };
  }

  const stores = options?.stores ?? getDefaultStores();

  // L1.2: Permanently cached BYOK structured word cards in IndexedDB (0ms, 0 token on repeat clicks)
  for (const cand of candidates) {
    try {
      const aiCard = await getCachedAiWordCard(cand, stores);
      if (aiCard) {
        return {
          tier: 'L1_AI_CACHED',
          queriedWord: rawWord,
          word: aiCard.word,
          lemma: aiCard.lemma,
          ipa: aiCard.ipa,
          pos: aiCard.pos,
          zhGloss: aiCard.zhGloss,
          enGloss: aiCard.enGloss,
          connotationLevel: aiCard.connotationLevel,
          register: aiCard.register,
          collocations: aiCard.collocations,
          example: aiCard.example,
          exampleZh: aiCard.exampleZh,
          nuanceNote: aiCard.nuanceNote,
          model: aiCard.model,
        };
      }
    } catch {
      // Ignore AI cache read error
    }
  }

  // L1.5: Lazy-loaded built-in offline EN-ZH reading dictionary (100% offline, Mainland-ready)
  if (!options?.skipOfflineDict) {
    const offlineHit = await lookupOfflineDict(candidates);
    if (offlineHit) {
      return {
        tier: 'L1_OFFLINE_DICT',
        queriedWord: rawWord,
        word: offlineHit.word,
        lemma: offlineHit.word,
        ipa: offlineHit.ipa,
        zhGloss: offlineHit.zhGloss,
      };
    }
  }

  // L2 Cache: IndexedDB
  for (const cand of candidates) {
    try {
      const cached = await getCachedDictEntry(cand, stores);
      if (cached) {
        return {
          tier: 'L2_CACHED',
          queriedWord: rawWord,
          word: cached.word,
          lemma: cand,
          ipa: cached.ipa,
          meanings: cached.meanings,
        };
      }
    } catch {
      // Ignore cache read error
    }
  }

  // L2 Remote: Free Dictionary API with strict 3.5s abort timeout so Mainland networks never hang
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options?.remoteTimeoutMs ?? 3500;
  let hadNetworkFailure = false;

  for (const cand of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetchFn(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cand)}`,
        { signal: controller.signal },
      );
      if (!resp.ok) continue;
      const json = (await resp.json()) as RawFreeDictEntry[];
      if (Array.isArray(json) && json.length > 0) {
        const normalized = normalizeRemoteEntry(json[0]);
        if (normalized.meanings.length > 0) {
          try {
            await putCachedDictEntry(cand, normalized, stores);
          } catch {
            // Best-effort cache write
          }
          return {
            tier: 'L2_REMOTE',
            queriedWord: rawWord,
            word: normalized.word,
            lemma: cand,
            ipa: normalized.ipa,
            meanings: normalized.meanings,
          };
        }
      }
    } catch {
      hadNetworkFailure = true;
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    tier: 'FALLBACK',
    queriedWord: rawWord,
    lemma,
    reason: hadNetworkFailure ? 'network_error' : 'not_found',
    message: hadNetworkFailure
      ? `暂未连上公开词典，已保留原形 “${lemma}”，可点下方外链查义或收藏。`
      : `本地词库未收录 “${lemma}”，可点下方外链查义或收藏。`,
  };
}
