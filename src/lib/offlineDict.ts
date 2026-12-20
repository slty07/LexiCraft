type OfflineDictRow = [word: string, ipa: string, zh: string];
type OfflineDictMap = Map<string, [string, string]>;

let dictPromise: Promise<OfflineDictMap> | null = null;

function loadOfflineDict(): Promise<OfflineDictMap> {
  if (!dictPromise) {
    dictPromise = import('@/data/offlineDict.json').then((mod) => {
      const rows = (mod.default ?? mod) as OfflineDictRow[];
      const map: OfflineDictMap = new Map();
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row && row[0] && row[2]) {
            map.set(row[0], [row[1] ?? '', row[2]]);
          }
        }
      }
      return map;
    });
  }
  return dictPromise;
}

export interface OfflineDictHit {
  word: string;
  ipa: string;
  zhGloss: string;
}

/**
 * Lazy-loaded local EN-ZH core reading dictionary (derived from BSD-3-Clause KyleBing/english-vocabulary).
 * Zero network latency, works 100% offline in Mainland China.
 */
export async function lookupOfflineDict(
  candidates: string[],
): Promise<OfflineDictHit | null> {
  if (candidates.length === 0) return null;
  try {
    const dict = await loadOfflineDict();
    for (const cand of candidates) {
      const key = cand.toLowerCase();
      const entry = dict.get(key);
      if (entry && entry[1]) {
        return {
          word: key,
          ipa: entry[0] ?? '',
          zhGloss: entry[1],
        };
      }
    }
  } catch {
    // Graceful fallback to L2 if offline chunk unavailable
  }
  return null;
}
