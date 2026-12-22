import {
  LlmStandardSetPayloadSchema,
  hydrateStandardPayloadToV2,
  type VocabSetV2,
} from '@/schemas/vocabSet';
import supplyChainRaw from '../../sets/01-supply-chain-c1.json';
import attentionEconomyRaw from '../../sets/02-attention-economy-b2.json';
import replicationCrisisRaw from '../../sets/03-replication-crisis-c1.json';
import urbanAestheticsRaw from '../../sets/04-urban-aesthetics-c2.json';
import longevityEthicsRaw from '../../sets/05-longevity-ethics-c1.json';

function hydrateBuiltinJson(raw: unknown, id: string, createdAt: string): VocabSetV2 {
  const parsed = LlmStandardSetPayloadSchema.parse(raw);
  return hydrateStandardPayloadToV2(parsed, {
    id,
    createdAt,
    source: 'builtin',
  });
}

export const BAND3_SUPPLY_CHAIN_SET: VocabSetV2 = hydrateBuiltinJson(
  supplyChainRaw,
  'builtin_band3_supply_chain_v2',
  '2026-12-21T04:01:00.000Z',
);

export const BAND2_ATTENTION_SET: VocabSetV2 = hydrateBuiltinJson(
  attentionEconomyRaw,
  'builtin_band2_attention_economy_v2',
  '2026-12-21T04:02:00.000Z',
);

export const BAND3_REPLICATION_SET: VocabSetV2 = hydrateBuiltinJson(
  replicationCrisisRaw,
  'builtin_band3_replication_crisis_v2',
  '2026-12-21T04:03:00.000Z',
);

export const BAND4_URBAN_AESTHETICS_SET: VocabSetV2 = hydrateBuiltinJson(
  urbanAestheticsRaw,
  'builtin_band4_urban_aesthetics_v2',
  '2026-12-21T04:04:00.000Z',
);

export const BAND3_LONGEVITY_SET: VocabSetV2 = hydrateBuiltinJson(
  longevityEthicsRaw,
  'builtin_band3_longevity_ethics_v2',
  '2026-12-21T04:05:00.000Z',
);

export const EDITORIAL_PACK_SETS: VocabSetV2[] = [
  BAND2_ATTENTION_SET,
  BAND3_SUPPLY_CHAIN_SET,
  BAND3_REPLICATION_SET,
  BAND3_LONGEVITY_SET,
  BAND4_URBAN_AESTHETICS_SET,
];
