import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AnyVocabSetV2, ConnotationLevel, DifficultyBand } from '@/schemas/vocabSet';
import type { EnglishAccent } from '@/lib/speech';
import type { CalibrationReport } from '@/lib/calibration';
import type { PlannedPracticeBatch } from '@/lib/practicePlanner';
import { BUILTIN_DEMO_SETS } from '@/data/demoSets';
import {
  appendAttemptEvent,
  appendAttemptEventsBatch,
  clearAllLocalStores,
  deleteStoredSet,
  getAllAttemptEvents,
  getAllStoredSets,
  putStoredSet,
  type AttemptEvent,
} from '@/storage/db';
import { normalizeWordToken } from '@/lib/lemmatizer';

export interface SavedWordItem {
  lemma: string;
  word: string;
  ipa: string;
  pos: string;
  zhGloss: string;
  enGloss: string;
  connotationLevel?: ConnotationLevel;
  collocations: string[];
  poolPeers?: string[];
  contextSentence?: string;
  savedAt: string;
}

export type ThemeMode = 'light' | 'dark';

export interface LexiCraftBackupPayload {
  backupVersion: 1;
  exportedAt: string;
  currentBand: DifficultyBand;
  calibrationReport: CalibrationReport | null;
  wordbook: SavedWordItem[];
  practiceQueue: PlannedPracticeBatch[];
  customSets: AnyVocabSetV2[];
  attemptLog: AttemptEvent[];
}

interface AppStoreState {
  theme: ThemeMode;
  currentBand: DifficultyBand;
  activeSetId: string;
  preferredAccent: EnglishAccent;
  wordbook: SavedWordItem[];
  calibrationReport: CalibrationReport | null;
  practiceQueue: PlannedPracticeBatch[];

  hydrated: boolean;
  hydrationError: string | null;
  customSets: AnyVocabSetV2[];
  attemptLog: AttemptEvent[];

  hydrateFromIndexedDB: () => Promise<void>;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setCurrentBand: (band: DifficultyBand) => void;
  setActiveSetId: (setId: string) => void;
  setPreferredAccent: (accent: EnglishAccent) => void;
  setCalibrationReport: (report: CalibrationReport) => void;
  setPracticeQueue: (batches: PlannedPracticeBatch[]) => void;
  removePracticeBatch: (batchId: string) => void;
  toggleWordbookItem: (item: Omit<SavedWordItem, 'savedAt' | 'lemma'>) => void;
  removeWordbookItem: (lemma: string) => void;
  recordAttempt: (event: AttemptEvent) => Promise<void>;
  recordAttemptsBatch: (events: AttemptEvent[]) => Promise<void>;
  addCustomSet: (set: AnyVocabSetV2) => Promise<void>;
  removeCustomSet: (setId: string) => Promise<void>;
  getAllSets: () => AnyVocabSetV2[];
  exportBackupData: () => LexiCraftBackupPayload;
  importBackupData: (rawJson: string) => Promise<{ ok: true; summary: string } | { ok: false; error: string }>;
  resetAllLocalData: () => Promise<void>;
}

export const useAppStore = create<AppStoreState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      currentBand: 'band3',
      activeSetId: BUILTIN_DEMO_SETS[0].id,
      preferredAccent: 'en-US',
      wordbook: [],
      calibrationReport: null,
      practiceQueue: [],

      hydrated: false,
      hydrationError: null,
      customSets: [],
      attemptLog: [],

      hydrateFromIndexedDB: async () => {
        if (get().hydrated) return;
        try {
          const [storedSets, storedAttempts] = await Promise.all([
            getAllStoredSets(),
            getAllAttemptEvents(),
          ]);
          set({
            customSets: storedSets,
            attemptLog: storedAttempts,
            hydrated: true,
            hydrationError: null,
          });
        } catch (err) {
          set({
            hydrated: true,
            hydrationError:
              err instanceof Error ? err.message : 'IndexedDB 初始化失败，将仅使用内存会话。',
          });
        }
      },

      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),
      setCurrentBand: (currentBand) => set({ currentBand }),
      setActiveSetId: (activeSetId) => set({ activeSetId }),
      setPreferredAccent: (preferredAccent) => set({ preferredAccent }),

      setCalibrationReport: (report) =>
        set({
          calibrationReport: report,
          currentBand: report.valid ? report.recommendedBand : get().currentBand,
        }),

      setPracticeQueue: (practiceQueue) => set({ practiceQueue }),

      removePracticeBatch: (batchId) =>
        set((s) => ({
          practiceQueue: s.practiceQueue.filter((b) => b.id !== batchId),
        })),

      toggleWordbookItem: (item) => {
        const lemma = normalizeWordToken(item.word);
        const existing = get().wordbook;
        if (existing.some((w) => w.lemma === lemma)) {
          set({ wordbook: existing.filter((w) => w.lemma !== lemma) });
        } else {
          set({
            wordbook: [
              {
                ...item,
                lemma,
                poolPeers: item.poolPeers ?? [],
                savedAt: new Date().toISOString(),
              },
              ...existing,
            ],
          });
        }
      },

      removeWordbookItem: (lemma) =>
        set((s) => ({
          wordbook: s.wordbook.filter((w) => w.lemma !== normalizeWordToken(lemma)),
        })),

      recordAttempt: async (event) => {
        if (!get().hydrated) await get().hydrateFromIndexedDB();
        set((s) => ({ attemptLog: [...s.attemptLog, event] }));
        try {
          await appendAttemptEvent(event);
        } catch {
          // Best-effort IDB write
        }
      },

      recordAttemptsBatch: async (events) => {
        if (events.length === 0) return;
        if (!get().hydrated) await get().hydrateFromIndexedDB();
        set((s) => ({ attemptLog: [...s.attemptLog, ...events] }));
        try {
          await appendAttemptEventsBatch(events);
        } catch {
          // Best-effort IDB write
        }
      },

      addCustomSet: async (vocabSet) => {
        if (!get().hydrated) await get().hydrateFromIndexedDB();
        set((s) => ({
          customSets: [vocabSet, ...s.customSets.filter((x) => x.id !== vocabSet.id)],
          activeSetId: vocabSet.id,
        }));
        try {
          await putStoredSet(vocabSet);
        } catch {
          // Best-effort IDB write
        }
      },

      removeCustomSet: async (setId) => {
        if (!get().hydrated) await get().hydrateFromIndexedDB();
        set((s) => {
          const remaining = s.customSets.filter((x) => x.id !== setId);
          const nextActive =
            s.activeSetId === setId
              ? remaining[0]?.id ?? BUILTIN_DEMO_SETS[0].id
              : s.activeSetId;
          return { customSets: remaining, activeSetId: nextActive };
        });
        try {
          await deleteStoredSet(setId);
        } catch {
          // Best-effort IDB delete
        }
      },

      getAllSets: () => [...get().customSets, ...BUILTIN_DEMO_SETS],

      exportBackupData: () => {
        const s = get();
        return {
          backupVersion: 1,
          exportedAt: new Date().toISOString(),
          currentBand: s.currentBand,
          calibrationReport: s.calibrationReport,
          wordbook: s.wordbook,
          practiceQueue: s.practiceQueue,
          customSets: s.customSets,
          attemptLog: s.attemptLog,
        };
      },

      importBackupData: async (rawJson) => {
        try {
          const parsed = JSON.parse(rawJson) as Partial<LexiCraftBackupPayload>;
          if (parsed.backupVersion !== 1) {
            return { ok: false, error: '不支持的备份版本（期望 backupVersion: 1）。' };
          }
          if (!get().hydrated) await get().hydrateFromIndexedDB();

          const sets = Array.isArray(parsed.customSets) ? parsed.customSets : [];
          const attempts = Array.isArray(parsed.attemptLog) ? parsed.attemptLog : [];
          const wordbook = Array.isArray(parsed.wordbook) ? parsed.wordbook : get().wordbook;
          const queue = Array.isArray(parsed.practiceQueue)
            ? parsed.practiceQueue
            : get().practiceQueue;

          // Merge into IndexedDB
          for (const item of sets) {
            await putStoredSet(item);
          }
          if (attempts.length > 0) {
            await appendAttemptEventsBatch(attempts);
          }

          const mergedSets = [
            ...sets,
            ...get().customSets.filter((old) => !sets.some((n) => n.id === old.id)),
          ];
          const existingAttemptIds = new Set(get().attemptLog.map((a) => a.id));
          const mergedAttempts = [
            ...get().attemptLog,
            ...attempts.filter((a) => !existingAttemptIds.has(a.id)),
          ].sort((a, b) => a.timestamp.localeCompare(b.timestamp));

          set({
            currentBand: parsed.currentBand ?? get().currentBand,
            calibrationReport: parsed.calibrationReport ?? get().calibrationReport,
            wordbook,
            practiceQueue: queue,
            customSets: mergedSets,
            attemptLog: mergedAttempts,
          });

          return {
            ok: true,
            summary: `成功导入 ${sets.length} 套题组、${wordbook.length} 个生词与 ${attempts.length} 条作答日志。`,
          };
        } catch (err) {
          return {
            ok: false,
            error: `备份 JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },

      resetAllLocalData: async () => {
        try {
          await clearAllLocalStores();
        } catch {
          // Best-effort IDB clear
        }
        set({
          currentBand: 'band3',
          activeSetId: BUILTIN_DEMO_SETS[0].id,
          wordbook: [],
          calibrationReport: null,
          practiceQueue: [],
          customSets: [],
          attemptLog: [],
          hydrated: true,
          hydrationError: null,
        });
      },
    }),
    {
      name: 'lexicraft-ui-prefs-v1',
      version: 3,
      migrate: (persistedState: unknown) => {
        const st = (persistedState ?? {}) as Partial<AppStoreState>;
        const activeSetId =
          st.activeSetId === 'builtin_band3_algorithmic_oversight'
            ? BUILTIN_DEMO_SETS[0].id
            : st.activeSetId ?? BUILTIN_DEMO_SETS[0].id;
        return {
          theme: st.theme ?? 'light',
          currentBand: st.currentBand ?? 'band3',
          activeSetId,
          preferredAccent: st.preferredAccent ?? 'en-US',
          wordbook: (st.wordbook ?? []).map(
            (w): SavedWordItem => ({
              ...w,
              poolPeers: w.poolPeers ?? [],
            }),
          ),
          calibrationReport: st.calibrationReport ?? null,
          practiceQueue: st.practiceQueue ?? [],
        };
      },
      partialize: (state) => ({
        theme: state.theme,
        currentBand: state.currentBand,
        activeSetId: state.activeSetId,
        preferredAccent: state.preferredAccent,
        wordbook: state.wordbook,
        calibrationReport: state.calibrationReport,
        practiceQueue: state.practiceQueue,
      }),
    },
  ),
);
