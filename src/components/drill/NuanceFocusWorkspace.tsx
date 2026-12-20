import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ClusterContrastItem, NuanceFocusSetV2 } from '@/schemas/vocabSet';
import {
  buildAttemptEvent,
  deterministicShuffle,
  type ContrastSlotResult,
} from '@/lib/drillReducer';
import { ContrastItemCard } from '@/components/drill/ContrastItemCard';
import { useAppStore } from '@/store/useAppStore';

interface NuanceFocusWorkspaceProps {
  set: NuanceFocusSetV2;
  onOpenWorkbench?: (
    item: ClusterContrastItem,
    slotId?: string,
    orderedPoolIds?: string[],
    orderedSlotIds?: string[],
  ) => void;
}

/**
 * Dedicated Part 2 + Part 3 workspace for Nuance-Focused Drill sets (kind="nuance")
 * generated from near-synonym clusters in the Wordbook Batch Planner.
 */
export function NuanceFocusWorkspace({ set, onOpenWorkbench }: NuanceFocusWorkspaceProps) {
  const recordAttemptsBatch = useAppStore((s) => s.recordAttemptsBatch);
  const [seed, setSeed] = useState(() => Date.now());
  const [selections, setSelections] = useState<Record<string, Record<string, string>>>({});
  const [activeSlots, setActiveSlots] = useState<Record<string, string | null>>({});
  const [submitted, setSubmitted] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<Record<string, Record<string, ContrastSlotResult>>>({});

  const allItems = useMemo(
    () => [...set.part2_nuance, ...set.part3_collocation],
    [set.part2_nuance, set.part3_collocation],
  );

  const shuffles = useMemo(() => {
    const poolIds: Record<string, string[]> = {};
    const slotIds: Record<string, string[]> = {};
    allItems.forEach((item, idx) => {
      poolIds[item.id] = deterministicShuffle(
        item.pool.map((w) => w.id),
        seed + idx * 31,
      );
      slotIds[item.id] = deterministicShuffle(
        item.slots.map((s) => s.id),
        seed + idx * 97 + 13,
      );
    });
    return { poolIds, slotIds };
  }, [allItems, seed]);

  const handleSelectWord = (itemId: string, wordId: string, explicitSlotId?: string) => {
    if (submitted[itemId]) return;
    const ordered = shuffles.slotIds[itemId] ?? [];
    setSelections((prev) => {
      const cur = { ...(prev[itemId] ?? {}) };
      const targetSlot =
        explicitSlotId ??
        activeSlots[itemId] ??
        ordered.find((sId) => !cur[sId]) ??
        ordered[0];
      if (!targetSlot) return prev;

      if (cur[targetSlot] === wordId) {
        delete cur[targetSlot];
        setActiveSlots((a) => ({ ...a, [itemId]: targetSlot }));
      } else {
        for (const [k, v] of Object.entries(cur)) {
          if (v === wordId) delete cur[k];
        }
        cur[targetSlot] = wordId;
        const nextEmpty = ordered.find((sId) => !cur[sId]) ?? null;
        setActiveSlots((a) => ({ ...a, [itemId]: nextEmpty }));
      }
      return { ...prev, [itemId]: cur };
    });
  };

  const handleClearSlot = (itemId: string, slotId: string) => {
    if (submitted[itemId]) return;
    setSelections((prev) => {
      const cur = { ...(prev[itemId] ?? {}) };
      delete cur[slotId];
      return { ...prev, [itemId]: cur };
    });
    setActiveSlots((a) => ({ ...a, [itemId]: slotId }));
  };

  const handleSubmit = (itemId: string) => {
    const item = allItems.find((i) => i.id === itemId);
    if (!item || submitted[itemId]) return;
    const sel = selections[itemId] ?? {};
    if (!item.slots.every((s) => Boolean(sel[s.id]))) return;

    const poolMap = new Map(item.pool.map((w) => [w.id, w.word]));
    const resMap: Record<string, ContrastSlotResult> = {};
    const events = item.slots.map((slot) => {
      const selectedWordId = sel[slot.id];
      const outcome: 'correct' | 'wrong' =
        selectedWordId === slot.correctWordId ? 'correct' : 'wrong';
      resMap[slot.id] = { selectedWordId, outcome };
      return buildAttemptEvent({
        setId: set.id,
        targetWord: poolMap.get(slot.correctWordId) ?? item.anchorWord,
        part: item.kind === 'nuance' ? 'part2' : 'part3',
        questionId: slot.id,
        mode: 'choice',
        outcome,
        submittedValue: poolMap.get(selectedWordId) ?? '',
      });
    });

    setSubmitted((prev) => ({ ...prev, [itemId]: true }));
    setResults((prev) => ({ ...prev, [itemId]: resMap }));
    void recordAttemptsBatch(events);
  };

  const handleReset = () => {
    setSeed(Date.now());
    setSelections({});
    setActiveSlots({});
    setSubmitted({});
    setResults({});
  };

  return (
    <div className="space-y-8">
      <div
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
        style={{ borderColor: 'var(--grade-near-border)', backgroundColor: 'var(--bg-surface)' }}
      >
        <div>
          <span className="font-mono-code text-[11px] uppercase tracking-wider" style={{ color: 'var(--cue-text)' }}>
            Nuance Focus · Part 2 + Part 3
          </span>
          <p className="mt-1 text-sm" style={{ color: 'var(--ink-secondary)' }}>
            共同语义场：<strong>{set.sharedSense}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-secondary)' }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>重洗再练</span>
        </button>
      </div>

      {/* Part 2 section */}
      <section className="space-y-4">
        <h2 className="font-editorial text-2xl font-semibold">Part 02 · 近义语境多空对照</h2>
        {set.part2_nuance.map((grp, idx) => (
          <ContrastItemCard
            key={grp.id}
            item={grp}
            groupIndex={idx}
            orderedPoolIds={shuffles.poolIds[grp.id] ?? grp.pool.map((w) => w.id)}
            orderedSlotIds={shuffles.slotIds[grp.id] ?? grp.slots.map((s) => s.id)}
            selections={selections[grp.id] ?? {}}
            activeSlotId={activeSlots[grp.id] ?? shuffles.slotIds[grp.id]?.[0] ?? null}
            submitted={Boolean(submitted[grp.id])}
            results={results[grp.id]}
            isKeyboardTarget={false}
            onSelectSlot={(sId) => setActiveSlots((a) => ({ ...a, [grp.id]: sId }))}
            onSelectWord={(wId, sId) => handleSelectWord(grp.id, wId, sId)}
            onClearSlot={(sId) => handleClearSlot(grp.id, sId)}
            onSubmit={() => handleSubmit(grp.id)}
            onOpenWorkbench={
              onOpenWorkbench
                ? (item, slotId) =>
                    onOpenWorkbench(
                      item,
                      slotId,
                      shuffles.poolIds[grp.id] ?? grp.pool.map((w) => w.id),
                      shuffles.slotIds[grp.id] ?? grp.slots.map((s) => s.id),
                    )
                : undefined
            }
          />
        ))}
      </section>

      {/* Part 3 section */}
      <section className="space-y-4">
        <h2 className="font-editorial text-2xl font-semibold">Part 03 · 搭配边界多空对照</h2>
        {set.part3_collocation.map((grp, idx) => (
          <ContrastItemCard
            key={grp.id}
            item={grp}
            groupIndex={idx}
            orderedPoolIds={shuffles.poolIds[grp.id] ?? grp.pool.map((w) => w.id)}
            orderedSlotIds={shuffles.slotIds[grp.id] ?? grp.slots.map((s) => s.id)}
            selections={selections[grp.id] ?? {}}
            activeSlotId={activeSlots[grp.id] ?? shuffles.slotIds[grp.id]?.[0] ?? null}
            submitted={Boolean(submitted[grp.id])}
            results={results[grp.id]}
            isKeyboardTarget={false}
            onSelectSlot={(sId) => setActiveSlots((a) => ({ ...a, [grp.id]: sId }))}
            onSelectWord={(wId, sId) => handleSelectWord(grp.id, wId, sId)}
            onClearSlot={(sId) => handleClearSlot(grp.id, sId)}
            onSubmit={() => handleSubmit(grp.id)}
            onOpenWorkbench={
              onOpenWorkbench
                ? (item, slotId) =>
                    onOpenWorkbench(
                      item,
                      slotId,
                      shuffles.poolIds[grp.id] ?? grp.pool.map((w) => w.id),
                      shuffles.slotIds[grp.id] ?? grp.slots.map((s) => s.id),
                    )
                : undefined
            }
          />
        ))}
      </section>
    </div>
  );
}
