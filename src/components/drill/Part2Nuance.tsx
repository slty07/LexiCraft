import type { ClusterContrastItem, VocabSetV2 } from '@/schemas/vocabSet';
import type { DrillSessionState } from '@/lib/drillReducer';
import { ContrastItemCard } from '@/components/drill/ContrastItemCard';
import { PartCompleteBanner } from '@/components/drill/PartCompleteBanner';

interface Part2NuanceProps {
  set: VocabSetV2;
  state: DrillSessionState;
  autoAdvanceEnabled: boolean;
  autoAdvancePaused: boolean;
  onSelectSlot: (itemId: string, slotId: string) => void;
  onSelectWord: (itemId: string, wordId: string, slotId?: string) => void;
  onClearSlot: (itemId: string, slotId: string) => void;
  onSubmitItem: (itemId: string) => void;
  onOpenWorkbench?: (item: ClusterContrastItem, slotId?: string) => void;
  onNextPart: () => void;
}

export function Part2Nuance({
  set,
  state,
  autoAdvanceEnabled,
  autoAdvancePaused,
  onSelectSlot,
  onSelectWord,
  onClearSlot,
  onSubmitItem,
  onOpenWorkbench,
  onNextPart,
}: Part2NuanceProps) {
  const firstPendingId =
    set.part2_nuance.find((grp) => !state.contrastSubmitted[grp.id])?.id ?? null;

  const totalSlots = set.part2_nuance.reduce((sum, g) => sum + g.slots.length, 0);
  const completedGroups = set.part2_nuance.filter((g) => state.contrastSubmitted[g.id]).length;
  const allDone = completedGroups === set.part2_nuance.length;

  const correctSlots = set.part2_nuance.reduce((sum, g) => {
    if (!state.contrastSubmitted[g.id]) return sum;
    const res = state.contrastResults[g.id] ?? {};
    return sum + g.slots.filter((s) => res[s.id]?.outcome === 'correct').length;
  }, 0);

  return (
    <section className="space-y-6" aria-label="Part 2 近义词与 Connotation 多空对照">
      <div className="border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <span
              className="font-mono-code text-xs uppercase tracking-widest"
              style={{ color: 'var(--ink-muted)' }}
            >
              Part 02 · Shared-Pool Nuance Contrast
            </span>
            <h2 className="font-editorial mt-1 text-2xl font-semibold tracking-tight">
              近义词 &amp; Connotation 多空对照
            </h2>
          </div>
          <span className="font-mono-code text-xs" style={{ color: 'var(--ink-muted)' }}>
            {completedGroups} / {set.part2_nuance.length} 组（共 {totalSlots} 空）
          </span>
        </div>
      </div>

      <div className="space-y-6">
        {set.part2_nuance.map((grp, idx) => (
          <ContrastItemCard
            key={grp.id}
            item={grp}
            groupIndex={idx}
            orderedPoolIds={state.shuffledPoolIds[grp.id] ?? grp.pool.map((w) => w.id)}
            orderedSlotIds={state.shuffledSlotIds[grp.id] ?? grp.slots.map((s) => s.id)}
            selections={state.contrastSelections[grp.id] ?? {}}
            activeSlotId={state.activeContrastSlot[grp.id] ?? null}
            submitted={Boolean(state.contrastSubmitted[grp.id])}
            results={state.contrastResults[grp.id]}
            isKeyboardTarget={grp.id === firstPendingId}
            onSelectSlot={(slotId) => onSelectSlot(grp.id, slotId)}
            onSelectWord={(wordId, slotId) => onSelectWord(grp.id, wordId, slotId)}
            onClearSlot={(slotId) => onClearSlot(grp.id, slotId)}
            onSubmit={() => onSubmitItem(grp.id)}
            onOpenWorkbench={onOpenWorkbench}
          />
        ))}
      </div>

      {allDone && (
        <PartCompleteBanner
          partTag="Part 02 Complete"
          scoreText={`本节得分 ${correctSlots}/${totalSlots} (${Math.round((correctSlots / totalSlots) * 100)}%)`}
          nextLabel="进入 Part 03"
          autoAdvanceEnabled={autoAdvanceEnabled}
          autoAdvancePaused={autoAdvancePaused}
          delaySeconds={4}
          onNext={onNextPart}
        />
      )}
    </section>
  );
}
