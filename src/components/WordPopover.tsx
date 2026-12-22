import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Bookmark, BookmarkCheck, ExternalLink, Loader2, RefreshCw, Sparkles, Volume2, X } from 'lucide-react';
import type { AnyVocabSetV2 } from '@/schemas/vocabSet';
import { lookupWord, type WordLookupResult } from '@/lib/dictionary';
import {
  detectSpeechCapabilities,
  speakEnglishWord,
  type EnglishAccent,
  type SpeechCapabilities,
} from '@/lib/speech';
import { normalizeWordToken } from '@/lib/lemmatizer';
import { generateStructuredWordCardWithLlm } from '@/lib/llmClient';
import { putCachedAiWordCard } from '@/storage/db';
import { useSecretStore } from '@/store/useSecretStore';
import { useAppStore } from '@/store/useAppStore';
import { ConnotationBadge } from '@/components/ConnotationBadge';

interface ActiveLookupAnchor {
  word: string;
  contextSentence?: string;
  rect: DOMRect;
}

interface WordLookupContextValue {
  openWordLookup: (word: string, anchorEl: HTMLElement, contextSentence?: string) => void;
  closeWordLookup: () => void;
  isLookupOpen: boolean;
}

const WordLookupContext = createContext<WordLookupContextValue | null>(null);

export function useWordLookup(): WordLookupContextValue {
  const ctx = useContext(WordLookupContext);
  if (!ctx) {
    throw new Error('useWordLookup must be used inside WordLookupProvider');
  }
  return ctx;
}

export function WordLookupProvider({
  activeSet,
  allSets,
  children,
}: {
  activeSet: AnyVocabSetV2 | null;
  allSets?: AnyVocabSetV2[];
  children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<ActiveLookupAnchor | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WordLookupResult | null>(null);
  const [aiCardLoading, setAiCardLoading] = useState(false);
  const [aiCardError, setAiCardError] = useState<string | null>(null);
  const [speechCaps, setSpeechCaps] = useState<SpeechCapabilities>(() =>
    detectSpeechCapabilities(),
  );
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (!isMobileViewport || anchor === null || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileViewport, anchor]);

  const preferredAccent = useAppStore((s) => s.preferredAccent);
  const setPreferredAccent = useAppStore((s) => s.setPreferredAccent);
  const wordbook = useAppStore((s) => s.wordbook);
  const toggleWordbookItem = useAppStore((s) => s.toggleWordbookItem);
  const secretApiKey = useSecretStore((s) => s.apiKey);
  const secretProtocol = useSecretStore((s) => s.protocol);
  const getSecretSnapshot = useSecretStore((s) => s.getSnapshot);

  const hasByokReady = Boolean(secretApiKey.trim()) || secretProtocol === 'ollama_native';

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refresh = () => setSpeechCaps(detectSpeechCapabilities());
    refresh();
    window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
  }, []);

  const closeWordLookup = useCallback(() => {
    setAnchor(null);
  }, []);

  const openWordLookup = useCallback(
    (word: string, anchorEl: HTMLElement, contextSentence?: string) => {
      const rect = anchorEl.getBoundingClientRect();
      setAnchor({ word, contextSentence, rect });
      setLoading(true);
      setResult(null);
      setAiCardError(null);
      setAiCardLoading(false);

      lookupWord(word, { vocabSet: activeSet, allSets }).then((res) => {
        setResult(res);
        setLoading(false);
      });
    },
    [activeSet, allSets],
  );

  const handleGenerateAiCard = async () => {
    if (!anchor || aiCardLoading) return;
    setAiCardLoading(true);
    setAiCardError(null);
    try {
      const targetWord = result && result.tier !== 'FALLBACK' ? result.word : anchor.word;
      const card = await generateStructuredWordCardWithLlm(
        getSecretSnapshot(),
        targetWord,
        anchor.contextSentence,
      );
      try {
        await putCachedAiWordCard(card.lemma, card);
        const queriedNorm = normalizeWordToken(anchor.word);
        if (queriedNorm && queriedNorm !== card.lemma) {
          await putCachedAiWordCard(queriedNorm, card);
        }
      } catch {
        // Best-effort cache write
      }
      setResult({
        tier: 'L1_AI_CACHED',
        queriedWord: anchor.word,
        word: card.word,
        lemma: card.lemma,
        ipa: card.ipa,
        pos: card.pos,
        zhGloss: card.zhGloss,
        enGloss: card.enGloss,
        connotationLevel: card.connotationLevel,
        register: card.register,
        collocations: card.collocations,
        example: card.example,
        exampleZh: card.exampleZh,
        nuanceNote: card.nuanceNote,
        model: card.model,
      });
    } catch (err) {
      setAiCardError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiCardLoading(false);
    }
  };

  const resolvedLemma = result
    ? normalizeWordToken(result.tier === 'FALLBACK' ? result.lemma : result.word)
    : anchor
      ? normalizeWordToken(anchor.word)
      : '';

  const isSaved = resolvedLemma
    ? wordbook.some((w) => w.lemma === resolvedLemma)
    : false;

  const handleToggleSave = () => {
    if (!result) return;
    if (result.tier === 'L1_LOCAL') {
      toggleWordbookItem({
        word: result.word,
        ipa: result.ipa,
        pos: result.pos,
        zhGloss: result.zhGloss,
        enGloss: result.enGloss,
        connotationLevel: result.connotationLevel,
        collocations: result.collocations,
        poolPeers: result.poolPeers,
        contextSentence: anchor?.contextSentence ?? result.example,
      });
    } else if (result.tier === 'L1_AI_CACHED') {
      toggleWordbookItem({
        word: result.word,
        ipa: result.ipa,
        pos: result.pos,
        zhGloss: result.zhGloss,
        enGloss: result.enGloss,
        connotationLevel: result.connotationLevel,
        collocations: result.collocations,
        contextSentence: anchor?.contextSentence ?? result.example,
      });
    } else if (result.tier === 'L1_OFFLINE_DICT') {
      toggleWordbookItem({
        word: result.word,
        ipa: result.ipa,
        pos: '',
        zhGloss: result.zhGloss.replace(/\n+/g, '；'),
        enGloss: '',
        collocations: [],
        contextSentence: anchor?.contextSentence,
      });
    } else if (result.tier === 'L2_REMOTE' || result.tier === 'L2_CACHED') {
      const firstDef = result.meanings[0]?.definitions[0]?.definition ?? '';
      toggleWordbookItem({
        word: result.word,
        ipa: result.ipa,
        pos: result.meanings[0]?.partOfSpeech ?? 'word',
        zhGloss: '',
        enGloss: firstDef,
        collocations: [],
        contextSentence: anchor?.contextSentence,
      });
    } else {
      toggleWordbookItem({
        word: result.lemma,
        ipa: '',
        pos: '',
        zhGloss: '',
        enGloss: '待结合语境补充释义',
        collocations: [],
        contextSentence: anchor?.contextSentence,
      });
    }
  };

  const handleSpeak = (accent: EnglishAccent = preferredAccent) => {
    if (!result) return;
    const spoken = result.tier === 'FALLBACK' ? result.lemma : result.word;
    speakEnglishWord(spoken, accent);
  };

  const virtualAnchorStyle = anchor
    ? {
        position: 'fixed' as const,
        top: anchor.rect.top,
        left: anchor.rect.left,
        width: anchor.rect.width,
        height: anchor.rect.height,
        pointerEvents: 'none' as const,
      }
    : undefined;

  const lookupCardContent = (
    <>
      {loading && (
        <div className="flex items-center gap-2.5 py-4 text-sm" style={{ color: 'var(--ink-secondary)' }}>
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>
            正在查词 <strong className="font-editorial">{anchor?.word}</strong>…
          </span>
        </div>
      )}

      {!loading && result && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Sticky Header row */}
          <div className="shrink-0 flex items-start justify-between gap-2 pb-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <h4 className="font-editorial text-xl font-semibold tracking-tight">
                  {result.tier === 'FALLBACK' ? result.lemma : result.word}
                </h4>
                {result.tier !== 'FALLBACK' && result.ipa && (
                  <span
                    className="font-mono-code text-xs"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {result.ipa}
                  </span>
                )}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {(result.tier === 'L1_LOCAL' || result.tier === 'L1_AI_CACHED') && (
                  <>
                    <span
                      className="font-mono-code rounded px-1.5 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      {result.pos}
                    </span>
                    <ConnotationBadge level={result.connotationLevel} compact />
                    <span
                      className="inline-flex items-center gap-1 text-[11px]"
                      style={{
                        color:
                          result.tier === 'L1_AI_CACHED'
                            ? 'var(--cue-text)'
                            : 'var(--ink-muted)',
                      }}
                    >
                      {result.tier === 'L1_AI_CACHED' ? (
                        <>
                          <Sparkles className="h-3 w-3" />
                          <span>AI 词卡·已缓存</span>
                        </>
                      ) : result.fromOtherSet ? (
                        '题组库词条'
                      ) : result.isTargetWord ? (
                        '本组目标词'
                      ) : (
                        '本组对照池'
                      )}
                    </span>
                  </>
                )}
                {result.tier === 'L1_OFFLINE_DICT' && (
                  <span
                    className="font-mono-code rounded px-1.5 py-0.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    离线英汉词典
                  </span>
                )}
                {(result.tier === 'L2_REMOTE' || result.tier === 'L2_CACHED') && (
                  <span
                    className="font-mono-code rounded px-1.5 py-0.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    {result.tier === 'L2_CACHED' ? '本地词典缓存' : '英英公开词典'}
                  </span>
                )}
              </div>
            </div>

            {/* Actions: Speak + Bookmark + Close */}
            <div className="flex shrink-0 items-center gap-1">
              {speechCaps.hasAnyEnglish && (
                <button
                  type="button"
                  onClick={() => handleSpeak(preferredAccent)}
                  className="rounded-lg p-2 sm:p-1.5 transition-colors hover:opacity-80 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-primary)',
                  }}
                  title={`朗读 (${preferredAccent === 'en-US' ? '美音' : '英音'})`}
                  aria-label="朗读单词"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleSave}
                className="rounded-lg p-2 sm:p-1.5 transition-colors hover:opacity-80 cursor-pointer"
                style={{
                  backgroundColor: isSaved ? 'var(--ink-primary)' : 'var(--bg-subtle)',
                  color: isSaved ? 'var(--ink-inverse)' : 'var(--ink-primary)',
                }}
                title={isSaved ? '已收藏，点击移出生词本' : '收藏到生词本'}
                aria-label={isSaved ? '移出生词本' : '收藏到生词本'}
              >
                {isSaved ? (
                  <BookmarkCheck className="h-4 w-4" />
                ) : (
                  <Bookmark className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={closeWordLookup}
                className="rounded-lg p-2 sm:p-1.5 transition-colors hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="关闭查词窗口"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y space-y-3 pr-0.5">
            {/* Accent switcher ONLY when OS has BOTH en-US and en-GB */}
            {speechCaps.hasUS && speechCaps.hasUK && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span style={{ color: 'var(--ink-muted)' }}>口音：</span>
                {(['en-US', 'en-GB'] as const).map((acc) => {
                  const active = preferredAccent === acc;
                  return (
                    <button
                      key={acc}
                      type="button"
                      onClick={() => {
                        setPreferredAccent(acc);
                        handleSpeak(acc);
                      }}
                      className="rounded px-1.5 py-0.5 font-mono-code transition-colors cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-subtle)',
                        color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                      }}
                    >
                      {acc === 'en-US' ? 'US' : 'UK'}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Body content by tier */}
            {(result.tier === 'L1_LOCAL' || result.tier === 'L1_AI_CACHED') && (
              <div className="space-y-2.5 border-t pt-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <div>
                  <p className="text-sm font-medium zh-rationale">{result.zhGloss}</p>
                  {result.enGloss && (
                    <p
                      className="font-editorial mt-0.5 text-[15px] italic"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {result.enGloss}
                    </p>
                  )}
                </div>

                {result.collocations.length > 0 && (
                  <div>
                    <div
                      className="mb-1 text-[11px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      常见搭配
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {result.collocations.map((col) => (
                        <span
                          key={col}
                          className="rounded-md border px-2 py-0.5 text-xs font-editorial"
                          style={{
                            borderColor: 'var(--border-hairline)',
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--ink-primary)',
                          }}
                        >
                          {col}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {result.example && (
                  <div
                    className="rounded-lg p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--bg-subtle)' }}
                  >
                    <p className="font-editorial text-[14px] leading-relaxed">
                      “{result.example}”
                    </p>
                    {result.exampleZh && (
                      <p
                        className="mt-1 zh-rationale"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        {result.exampleZh}
                      </p>
                    )}
                  </div>
                )}

                {result.tier === 'L1_AI_CACHED' && result.nuanceNote && (
                  <p
                    className="rounded-lg border px-2.5 py-2 text-xs zh-rationale"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-paper)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <span className="font-medium" style={{ color: 'var(--cue-text)' }}>
                      语感区分：
                    </span>
                    {result.nuanceNote}
                  </p>
                )}
              </div>
            )}

            {result.tier === 'L1_OFFLINE_DICT' && (
              <div
                className="space-y-2 border-t pt-2.5"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {result.queriedWord.toLowerCase() !== result.word.toLowerCase() && (
                  <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    词形还原：{anchor?.word} → <strong>{result.word}</strong>
                  </p>
                )}
                <p className="whitespace-pre-line text-sm zh-rationale">{result.zhGloss}</p>
              </div>
            )}

            {(result.tier === 'L2_REMOTE' || result.tier === 'L2_CACHED') && (
              <div
                className="space-y-2.5 border-t pt-2.5 pr-1"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {result.queriedWord.toLowerCase() !== result.word.toLowerCase() && (
                  <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    已自动词形还原：{anchor?.word} → <strong>{result.word}</strong>
                  </p>
                )}
                {result.meanings.map((m, idx) => (
                  <div key={`${m.partOfSpeech}_${idx}`} className="space-y-1">
                    <span
                      className="font-mono-code text-[11px] font-medium italic"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {m.partOfSpeech}
                    </span>
                    <ul className="space-y-1.5 pl-3 text-[13px] list-disc">
                      {m.definitions.map((d, dIdx) => (
                        <li key={dIdx} className="leading-relaxed">
                          <span className="font-editorial text-[14.5px]">{d.definition}</span>
                          {d.example && (
                            <p
                              className="mt-0.5 font-editorial text-xs italic"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              “{d.example}”
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {result.tier === 'FALLBACK' && (
              <div
                className="rounded-lg border p-3 text-xs zh-rationale"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {result.message}
              </div>
            )}

            {/* Mainland-friendly external dictionary links for non-L1 lookups */}
            {result.tier !== 'L1_LOCAL' && resolvedLemma && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px]"
                style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-muted)' }}
              >
                <div className="flex items-center gap-3">
                  <a
                    href={`https://dict.youdao.com/result?word=${encodeURIComponent(resolvedLemma)}&lang=en`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    <span>有道词典</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={`https://dictionary.cambridge.org/zhs/%E8%AF%8D%E5%85%B8/%E8%8B%B1%E8%AF%AD-%E6%B1%89%E8%AF%AD-%E7%AE%80%E4%BD%93/${encodeURIComponent(resolvedLemma)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    <span>剑桥词典</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                {hasByokReady && result.tier === 'L1_AI_CACHED' && (
                  <button
                    type="button"
                    disabled={aiCardLoading}
                    onClick={handleGenerateAiCard}
                    className="inline-flex items-center gap-1 hover:underline cursor-pointer disabled:opacity-50"
                    style={{ color: 'var(--cue-text)' }}
                    title="结合当前例句重新生成并覆盖缓存"
                  >
                    {aiCardLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )}
                    <span>{aiCardLoading ? '生成中…' : '按当前句重生成'}</span>
                  </button>
                )}
              </div>
            )}

            {/* On-demand BYOK Structured Standard Word Card (only for non-L1, non-cached words) */}
            {hasByokReady && result.tier !== 'L1_LOCAL' && result.tier !== 'L1_AI_CACHED' && (
              <div
                className="border-t pt-2.5 space-y-2"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <button
                  type="button"
                  disabled={aiCardLoading}
                  onClick={handleGenerateAiCard}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-paper)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  {aiCardLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--cue-text)' }} />
                  )}
                  <span>
                    {aiCardLoading
                      ? '正在生成标准词卡…'
                      : 'AI 生成标准词卡（自动缓存）'}
                  </span>
                </button>

                {aiCardError && (
                  <p className="text-[11px]" style={{ color: 'var(--grade-wrong)' }}>
                    {aiCardError}
                  </p>
                )}
              </div>
            )}

            {hasByokReady && result.tier === 'L1_AI_CACHED' && aiCardError && (
              <p className="text-[11px]" style={{ color: 'var(--grade-wrong)' }}>
                {aiCardError}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );

  return (
    <WordLookupContext.Provider
      value={{
        openWordLookup,
        closeWordLookup,
        isLookupOpen: anchor !== null,
      }}
    >
      {children}

      {/* Mobile (<640px): Smooth scrollable bottom sheet so tall AI cards never clip or lock scroll */}
      {isMobileViewport && anchor !== null && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
            onClick={closeWordLookup}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="词卡查义"
            className="relative z-10 flex w-full max-h-[82dvh] flex-col overflow-hidden rounded-t-2xl border-t px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom,0px))] outline-none"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
              color: 'var(--ink-primary)',
            }}
          >
            <div className="mb-2 flex justify-center shrink-0">
              <span
                className="h-1 w-10 rounded-full"
                style={{ backgroundColor: 'var(--border-strong)' }}
                aria-hidden="true"
              />
            </div>
            {lookupCardContent}
          </div>
        </div>
      )}

      {/* Desktop (>=640px): Anchored floating Radix Popover bounded strictly to available viewport height */}
      {!isMobileViewport && (
        <Popover.Root
          open={anchor !== null}
          onOpenChange={(open) => {
            if (!open) closeWordLookup();
          }}
        >
          {anchor && (
            <Popover.Anchor asChild>
              <span style={virtualAnchorStyle} aria-hidden="true" />
            </Popover.Anchor>
          )}
          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="center"
              sideOffset={8}
              collisionPadding={16}
              onEscapeKeyDown={(e) => {
                e.stopPropagation();
              }}
              className="z-50 flex w-[360px] max-w-[calc(100vw-2rem)] max-h-[min(75dvh,var(--radix-popover-content-available-height))] flex-col overflow-hidden rounded-xl border p-4 outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                boxShadow: 'var(--shadow-popover)',
                color: 'var(--ink-primary)',
              }}
            >
              {lookupCardContent}
              <Popover.Arrow
                className="fill-current"
                style={{ color: 'var(--bg-surface)' }}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </WordLookupContext.Provider>
  );
}
