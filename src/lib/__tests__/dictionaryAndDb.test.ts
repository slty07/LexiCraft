import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { BAND1_URBAN_SET, BAND3_FLAGSHIP_SET, BUILTIN_DEMO_SETS } from '@/data/demoSets';
import { areCognatesOrSameWord, lemmatizeWord } from '@/lib/lemmatizer';
import { lookupWord } from '@/lib/dictionary';
import { generateStructuredWordCardWithLlm } from '@/lib/llmClient';
import {
  appendAttemptEvent,
  clearAllLocalStores,
  createIsolatedStores,
  getAllAttemptEvents,
  getAllStoredSets,
  getCachedAiWordCard,
  getCachedDictEntry,
  putCachedAiWordCard,
  putCachedDictEntry,
  putStoredSet,
} from '@/storage/db';

describe('lemmatizer & cognate guard', () => {
  it('lemmatizes inflected forms cleanly without corrupting -ous/-is words', () => {
    expect(lemmatizeWord('bolstered')).toBe('bolster');
    expect(lemmatizeWord('mitigated')).toBe('mitigate');
    expect(lemmatizeWord('scrutinizing')).toBe('scrutinize');
    expect(lemmatizeWord('policies')).toBe('policy');
    expect(lemmatizeWord('criteria')).toBe('criterion');
    expect(lemmatizeWord('committee’s')).toBe('committee');
    expect(lemmatizeWord('tenuous')).toBe('tenuous');
    expect(lemmatizeWord('crisis')).toBe('crisis');
  });

  it('detects inflectional and derivational cognates via Porter stemming', () => {
    expect(areCognatesOrSameWord('mitigate', 'mitigation')).toBe(true);
    expect(areCognatesOrSameWord('bolstered', 'bolster')).toBe(true);
    expect(areCognatesOrSameWord('pervasive', 'pervade')).toBe(true);
    expect(areCognatesOrSameWord('concise', 'cursory')).toBe(false);
    expect(areCognatesOrSameWord('prestigious', 'pervasive')).toBe(false);
  });
});

describe('3-tier dictionary lookup (v2 pools + poolPeers) & IndexedDB stores', () => {
  it('resolves target words and Part 2/3 contrast pool words at L1 with poolPeers evidence', async () => {
    const stores = createIsolatedStores(`test_l1_${Date.now()}`);
    const hit1 = await lookupWord('mitigated', { vocabSet: BAND3_FLAGSHIP_SET, stores });
    expect(hit1.tier).toBe('L1_LOCAL');
    if (hit1.tier === 'L1_LOCAL') {
      expect(hit1.word).toBe('mitigate');
      expect(hit1.isTargetWord).toBe(true);
      expect(hit1.poolPeers).toEqual(expect.arrayContaining(['shrink', 'abolish', 'subtract']));
    }

    const hit2 = await lookupWord('laconic', { vocabSet: BAND3_FLAGSHIP_SET, stores });
    expect(hit2.tier).toBe('L1_LOCAL');
    if (hit2.tier === 'L1_LOCAL') {
      expect(hit2.word).toBe('laconic');
      expect(hit2.isTargetWord).toBe(false);
      expect(hit2.poolPeers).toEqual(expect.arrayContaining(['concise', 'succinct', 'cursory']));
    }
  });

  it('fetches L2 remote dictionary with lemmatization, caches in IndexedDB, and serves L2_CACHED next time', async () => {
    const stores = createIsolatedStores(`test_l2_${Date.now()}`);
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/scrutinize')) {
        return new Response(
          JSON.stringify([
            {
              word: 'scrutinize',
              phonetic: '/ˈskruːtənaɪz/',
              meanings: [
                {
                  partOfSpeech: 'verb',
                  definitions: [{ definition: 'examine or inspect closely and thoroughly' }],
                },
              ],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    });

    const first = await lookupWord('scrutinizing', {
      vocabSet: BAND3_FLAGSHIP_SET,
      stores,
      fetchImpl: mockFetch,
      skipOfflineDict: true,
    });
    expect(first.tier).toBe('L2_REMOTE');
    if (first.tier === 'L2_REMOTE') {
      expect(first.word).toBe('scrutinize');
    }

    mockFetch.mockClear();
    const second = await lookupWord('scrutinizing', {
      vocabSet: BAND3_FLAGSHIP_SET,
      stores,
      fetchImpl: mockFetch,
      skipOfflineDict: true,
    });
    expect(second.tier).toBe('L2_CACHED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('searches across allSets at L1 before hitting offline dictionary', async () => {
    const stores = createIsolatedStores(`test_allsets_${Date.now()}`);
    const hit = await lookupWord('reluctant', {
      vocabSet: BAND3_FLAGSHIP_SET,
      allSets: BUILTIN_DEMO_SETS,
      stores,
    });
    expect(hit.tier).toBe('L1_LOCAL');
    if (hit.tier === 'L1_LOCAL') {
      expect(hit.word).toBe(BAND1_URBAN_SET.targetWords[0].word);
      expect(hit.fromOtherSet).toBe(true);
    }
  });

  it('resolves ordinary reading words via built-in offline EN-ZH dictionary without network', async () => {
    const stores = createIsolatedStores(`test_offline_zh_${Date.now()}`);
    const mockFetch = vi.fn();
    const hit = await lookupWord('scrutinizing', {
      vocabSet: BAND3_FLAGSHIP_SET,
      stores,
      fetchImpl: mockFetch,
    });
    expect(hit.tier).toBe('L1_OFFLINE_DICT');
    if (hit.tier === 'L1_OFFLINE_DICT') {
      expect(hit.word).toBe('scrutinize');
      expect(hit.zhGloss.length).toBeGreaterThan(0);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('aborts hanging remote L2 fetch via timeout and returns graceful fallback', async () => {
    const stores = createIsolatedStores(`test_timeout_${Date.now()}`);
    const mockFetch = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const res = await lookupWord('zzzzunlistedword', {
      vocabSet: BAND3_FLAGSHIP_SET,
      stores,
      fetchImpl: mockFetch,
      skipOfflineDict: true,
      remoteTimeoutMs: 40,
    });
    expect(res.tier).toBe('FALLBACK');
    if (res.tier === 'FALLBACK') {
      expect(res.reason).toBe('network_error');
    }
  });

  it('returns graceful fallback when offline', async () => {
    const stores = createIsolatedStores(`test_offline_${Date.now()}`);
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const res = await lookupWord('ostensibly', {
      vocabSet: BAND3_FLAGSHIP_SET,
      stores,
      fetchImpl: mockFetch,
      skipOfflineDict: true,
    });
    expect(res.tier).toBe('FALLBACK');
    if (res.tier === 'FALLBACK') {
      expect(res.reason).toBe('network_error');
    }
  });

  it('persists attempt events per-key and custom v2 sets in isolated IndexedDB stores', async () => {
    const stores = createIsolatedStores(`test_repo_${Date.now()}`);
    await putStoredSet(BAND3_FLAGSHIP_SET, stores);
    const sets = await getAllStoredSets(stores);
    expect(sets).toHaveLength(1);
    expect(sets[0].id).toBe(BAND3_FLAGSHIP_SET.id);

    await appendAttemptEvent(
      {
        id: 'att_1',
        timestamp: '2026-12-19T10:00:00.000Z',
        setId: BAND3_FLAGSHIP_SET.id,
        targetWord: 'cursory',
        part: 'part2',
        questionId: 'p2g1_slot_b',
        mode: 'choice',
        outcome: 'correct',
        submittedValue: 'laconic',
      },
      stores,
    );

    const attempts = await getAllAttemptEvents(stores);
    expect(attempts).toHaveLength(1);
    expect(attempts[0].submittedValue).toBe('laconic');
  });

  it('serves permanently cached BYOK structured AI word cards before offline dict with 0 network calls', async () => {
    const stores = createIsolatedStores(`test_ai_card_${Date.now()}`);
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  word: 'scrutinize',
                  ipa: 'ˈskruːtənaɪz',
                  pos: 'v.',
                  zhGloss: '仔细审查；细查',
                  enGloss: 'to examine closely and critically',
                  connotationLevel: '0',
                  register: 'formal',
                  collocations: ['closely scrutinize', 'scrutinize a proposal'],
                  example: 'Auditors closely scrutinized the report.',
                  exampleZh: '审计员仔细审查了这份报告。',
                  nuanceNote: '比 examine 更强调审视与问责意味。',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const card = await generateStructuredWordCardWithLlm(
      {
        providerId: 'openai',
        protocol: 'openai_compat',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4.1-mini',
        apiKey: 'sk-test',
        isReasoningModel: false,
        maxOutputTokens: 4096,
        timeoutSeconds: 30,
        useLocalProxy: false,
        jsonMode: 'auto',
      },
      'scrutinizing',
      'Auditors closely scrutinized the report.',
      mockFetch,
    );

    expect(card.word).toBe('scrutinize');
    expect(card.ipa).toBe('/ˈskruːtənaɪz/');
    expect(card.connotationLevel).toBe(0);
    expect(card.collocations).toEqual(['closely scrutinize', 'scrutinize a proposal']);

    await putCachedAiWordCard(card.lemma, card, stores);
    mockFetch.mockClear();

    const hit = await lookupWord('scrutinizing', {
      vocabSet: BAND3_FLAGSHIP_SET,
      stores,
      fetchImpl: mockFetch,
    });
    expect(hit.tier).toBe('L1_AI_CACHED');
    if (hit.tier === 'L1_AI_CACHED') {
      expect(hit.word).toBe('scrutinize');
      expect(hit.nuanceNote).toContain('examine');
      expect(hit.collocations).toContain('closely scrutinize');
    }
    expect(mockFetch).not.toHaveBeenCalled();

    await clearAllLocalStores(stores);
    expect(await getCachedAiWordCard('scrutinize', stores)).toBeUndefined();
  });

  it('clears sets, attempts, and dictionary cache via clearAllLocalStores', async () => {
    const stores = createIsolatedStores(`test_clear_${Date.now()}`);
    await putStoredSet(BAND3_FLAGSHIP_SET, stores);
    await appendAttemptEvent(
      {
        id: 'att_clear_1',
        timestamp: '2026-12-20T10:00:00.000Z',
        setId: BAND3_FLAGSHIP_SET.id,
        targetWord: 'cursory',
        part: 'part1',
        questionId: 'p1_1',
        mode: 'choice',
        outcome: 'correct',
        submittedValue: 'opt_1',
      },
      stores,
    );
    await putCachedDictEntry(
      'scrutinize',
      {
        word: 'scrutinize',
        ipa: '/ˈskruːtənaɪz/',
        meanings: [],
        fetchedAt: '2026-12-20T10:00:00.000Z',
      },
      stores,
    );

    await clearAllLocalStores(stores);

    expect(await getAllStoredSets(stores)).toEqual([]);
    expect(await getAllAttemptEvents(stores)).toEqual([]);
    expect(await getCachedDictEntry('scrutinize', stores)).toBeUndefined();
  });
});
