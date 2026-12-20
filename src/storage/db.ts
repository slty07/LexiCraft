import { clear, createStore, del, entries, get, set, type UseStore } from 'idb-keyval';
import type { AnyVocabSetV2 } from '@/schemas/vocabSet';

export type AttemptOutcome = 'correct' | 'typo_near' | 'wrong';

export interface AttemptEvent {
  id: string;
  timestamp: string;
  setId: string;
  targetWord: string;
  part: 'part1' | 'part2' | 'part3' | 'part4' | 'quick_review';
  questionId: string;
  mode: 'choice' | 'typed';
  outcome: AttemptOutcome;
  submittedValue: string;
}

export interface CachedDictEntry {
  word: string;
  ipa: string;
  meanings: {
    partOfSpeech: string;
    definitions: { definition: string; example?: string }[];
  }[];
  fetchedAt: string;
}

export interface LexiDbStores {
  sets: UseStore;
  attempts: UseStore;
  dictCache: UseStore;
}

let defaultStores: LexiDbStores | null = null;

export function getDefaultStores(): LexiDbStores {
  if (!defaultStores) {
    defaultStores = {
      sets: createStore('lexicraft-sets-db-v2', 'sets'),
      attempts: createStore('lexicraft-attempts-db', 'attempts'),
      dictCache: createStore('lexicraft-dict-db', 'dict-cache'),
    };
  }
  return defaultStores;
}

export function createIsolatedStores(prefix: string): LexiDbStores {
  return {
    sets: createStore(`${prefix}-sets-db`, 'sets'),
    attempts: createStore(`${prefix}-attempts-db`, 'attempts'),
    dictCache: createStore(`${prefix}-dict-db`, 'dict-cache'),
  };
}

export async function getAllStoredSets(
  stores: LexiDbStores = getDefaultStores(),
): Promise<AnyVocabSetV2[]> {
  const rows = await entries<string, AnyVocabSetV2>(stores.sets);
  return rows
    .map(([, value]) => value)
    .filter((v) => v && v.schemaVersion === 2)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function putStoredSet(
  vocabSet: AnyVocabSetV2,
  stores: LexiDbStores = getDefaultStores(),
): Promise<void> {
  await set(vocabSet.id, vocabSet, stores.sets);
}

export async function deleteStoredSet(
  setId: string,
  stores: LexiDbStores = getDefaultStores(),
): Promise<void> {
  await del(setId, stores.sets);
}

export async function appendAttemptEvent(
  event: AttemptEvent,
  stores: LexiDbStores = getDefaultStores(),
): Promise<void> {
  await set(event.id, event, stores.attempts);
}

export async function appendAttemptEventsBatch(
  events: AttemptEvent[],
  stores: LexiDbStores = getDefaultStores(),
): Promise<void> {
  await Promise.all(events.map((ev) => set(ev.id, ev, stores.attempts)));
}

export async function getAllAttemptEvents(
  stores: LexiDbStores = getDefaultStores(),
): Promise<AttemptEvent[]> {
  const rows = await entries<string, AttemptEvent>(stores.attempts);
  return rows
    .map(([, value]) => value)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export async function getCachedDictEntry(
  lemma: string,
  stores: LexiDbStores = getDefaultStores(),
): Promise<CachedDictEntry | undefined> {
  return get<CachedDictEntry>(lemma.toLowerCase(), stores.dictCache);
}

export async function putCachedDictEntry(
  lemma: string,
  entry: CachedDictEntry,
  stores: LexiDbStores = getDefaultStores(),
): Promise<void> {
  await set(lemma.toLowerCase(), entry, stores.dictCache);
}

export async function clearAllLocalStores(
  stores: LexiDbStores = getDefaultStores(),
): Promise<void> {
  await Promise.all([
    clear(stores.sets),
    clear(stores.attempts),
    clear(stores.dictCache),
  ]);
}
