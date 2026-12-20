import type { AnyVocabSetV2, ConnotationLevel } from '@/schemas/vocabSet';
import { getLookupCandidates, lemmatizeWord, normalizeWordToken } from '@/lib/lemmatizer';
import {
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
  /** Other lemmas from the same contrast pool (local near-synonym evidence for Wordbook planner). */
  poolPeers: string[];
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

/**
 * L1 zero-latency lookup against the active v2 set (targetWords + all Part 2/3 contrast pools).
 */
export function lookupLocalWord(
  rawWord: string,
  vocabSet?: AnyVocabSetV2 | null,
): LocalWordLookupResult | null {
  if (!vocabSet) return null;
  const candidates = new Set(getLookupCandidates(rawWord));
  if (candidates.size === 0) return null;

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
          poolPeers: peers,
        };
      }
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
    stores?: LexiDbStores;
    fetchImpl?: typeof fetch;
  },
): Promise<WordLookupResult> {
  const localHit = lookupLocalWord(rawWord, options?.vocabSet);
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

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  let hadNetworkFailure = false;

  for (const cand of candidates) {
    try {
      const resp = await fetchFn(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cand)}`,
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
    }
  }

  return {
    tier: 'FALLBACK',
    queriedWord: rawWord,
    lemma,
    reason: hadNetworkFailure ? 'network_error' : 'not_found',
    message: hadNetworkFailure
      ? '当前离线或无法连接公开词典接口，已保留词形还原结果（P1 接入 BYOK 后可按语境精讲）。'
      : `公开词典未收录 “${lemma}”，可收藏至生词本待后续结合上下文精讲。`,
  };
}
