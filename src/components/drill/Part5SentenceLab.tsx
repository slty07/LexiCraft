import { useState } from 'react';
import { Check, Copy, Loader2, PenLine, Sparkles } from 'lucide-react';
import type { VocabSetV2 } from '@/schemas/vocabSet';
import { areCognatesOrSameWord } from '@/lib/lemmatizer';
import { callLlmChat } from '@/lib/llmClient';
import { useSecretStore } from '@/store/useSecretStore';

interface Part5SentenceLabProps {
  set: VocabSetV2;
}

/**
 * Optional Part 5 Active Output Lab:
 * Pick 1–2 target words from the set, write an original sentence,
 * verify target usage locally, and optionally get structured BYOK editorial feedback.
 */
export function Part5SentenceLab({ set }: Part5SentenceLabProps) {
  const secretApiKey = useSecretStore((s) => s.apiKey);
  const secretProtocol = useSecretStore((s) => s.protocol);
  const getSecretSnapshot = useSecretStore((s) => s.getSnapshot);

  const hasByokReady = Boolean(secretApiKey.trim()) || secretProtocol === 'ollama_native';

  const [chosenWords, setChosenWords] = useState<string[]>([set.targetWords[0]?.word ?? '']);
  const [sentence, setSentence] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const toggleWord = (word: string) => {
    setChosenWords((prev) => {
      if (prev.includes(word)) {
        return prev.length > 1 ? prev.filter((w) => w !== word) : prev;
      }
      if (prev.length >= 2) {
        return [prev[1], word];
      }
      return [...prev, word];
    });
  };

  // Detect whether each chosen word (or inflected/cognate form) appears in the user's sentence
  const sentenceTokens = sentence.match(/[A-Za-z]+/g) ?? [];
  const wordHitMap = new Map<string, boolean>(
    chosenWords.map((w) => [
      w,
      sentenceTokens.some((tok) => areCognatesOrSameWord(tok, w)),
    ]),
  );

  const buildCritiqueUserPrompt = () => {
    const entries = set.targetWords.filter((e) => chosenWords.includes(e.word));
    const specs = entries
      .map((e) => `${e.word} (${e.pos} ${e.zhGloss}; 搭配: ${e.collocations.join(', ')})`)
      .join('；');
    return `目标词：${specs}\n用户造句："${sentence.trim()}"\n请从以下 4 点给出精炼中文点评（总计不超过 180 字）：\n1. 词义是否准确\n2. 感情色彩（Connotation）是否贴合语境\n3. Collocation 搭配是否地道\n4. 给出一句更符合外刊语感的润色改写。`;
  };

  const handleRequestByokCritique = async () => {
    if (!sentence.trim() || loading) return;
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const reply = await callLlmChat({
        config: getSecretSnapshot(),
        systemPrompt:
          '你是一位外刊写作与高阶词汇教练。请温和、精准、切中要害地批改用户的英文造句，重点看词义精度、connotation 与地道 collocation。',
        userPrompt: buildCritiqueUserPrompt(),
        expectJson: false,
        maxTokensOverride: 600,
      });
      setFeedback(reply);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPrompt = async () => {
    if (!sentence.trim()) return;
    try {
      await navigator.clipboard.writeText(buildCritiqueUserPrompt());
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div
      className="rounded-xl border p-4 sm:p-6 space-y-4"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-hairline)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PenLine className="h-4 w-4" style={{ color: 'var(--cue-text)' }} />
          <div>
            <span
              className="font-mono-code text-[11px] uppercase tracking-wider"
              style={{ color: 'var(--ink-muted)' }}
            >
              Optional Part 05 · Active Output Lab
            </span>
            <h3 className="font-editorial text-xl font-semibold">
              语境造句（选 1–2 词）
            </h3>
          </div>
        </div>
      </div>

      {/* Word selector chips */}
      <div className="flex flex-wrap items-center gap-2">
        {set.targetWords.map((entry) => {
          const selected = chosenWords.includes(entry.word);
          const hit = selected && wordHitMap.get(entry.word);
          return (
            <button
              key={entry.lemma}
              type="button"
              onClick={() => toggleWord(entry.word)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer"
              style={{
                borderColor: selected ? 'var(--ink-primary)' : 'var(--border-hairline)',
                backgroundColor: selected ? 'var(--ink-primary)' : 'var(--bg-paper)',
                color: selected ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
              }}
            >
              <span className="font-editorial text-[15px] font-semibold">{entry.word}</span>
              {hit && <Check className="h-3.5 w-3.5" />}
            </button>
          );
        })}
      </div>

      {/* Reference collocations for chosen words */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
        {set.targetWords
          .filter((e) => chosenWords.includes(e.word))
          .map((e) => (
            <span key={e.lemma}>
              <strong className="font-editorial text-xs" style={{ color: 'var(--ink-secondary)' }}>
                {e.word}
              </strong>{' '}
              参考搭配：{e.collocations.slice(0, 3).join(' · ')}
            </span>
          ))}
      </div>

      {/* Sentence input */}
      <textarea
        rows={3}
        value={sentence}
        onChange={(e) => setSentence(e.target.value)}
        autoCorrect="off"
        spellCheck={false}
        placeholder={`试着用 ${chosenWords.join(' 和 ')} 写一句地道英文…`}
        className="w-full rounded-xl border p-3.5 font-editorial text-base leading-relaxed outline-none"
        style={{
          borderColor: 'var(--border-strong)',
          backgroundColor: 'var(--bg-paper)',
          color: 'var(--ink-primary)',
        }}
      />

      {/* Action row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {chosenWords.map((w) => {
            const used = wordHitMap.get(w);
            return (
              <span
                key={w}
                className="font-mono-code rounded px-2 py-0.5 text-[11px]"
                style={{
                  backgroundColor: used ? 'var(--grade-correct-bg)' : 'var(--bg-subtle)',
                  color: used ? 'var(--grade-correct)' : 'var(--ink-muted)',
                }}
              >
                {used ? `✓ 已用 ${w}` : `待写入 ${w}`}
              </span>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!sentence.trim()}
            onClick={handleCopyPrompt}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium disabled:opacity-40 cursor-pointer"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--ink-secondary)',
            }}
          >
            {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedPrompt ? '已复制批改 Prompt' : '复制批改 Prompt'}</span>
          </button>

          <button
            type="button"
            disabled={!hasByokReady || !sentence.trim() || loading}
            onClick={handleRequestByokCritique}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium disabled:opacity-40 cursor-pointer"
            style={{
              backgroundColor: 'var(--ink-primary)',
              color: 'var(--ink-inverse)',
            }}
            title={hasByokReady ? '使用 BYOK 接口点评词义、色彩与搭配' : '需先配置 BYOK API'}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>{loading ? '正在精批…' : 'AI 语感精批'}</span>
          </button>
        </div>
      </div>

      {error && (
        <p className="text-xs" style={{ color: 'var(--grade-wrong)' }}>
          {error}
        </p>
      )}

      {feedback && (
        <div
          className="rounded-xl border p-4 text-xs zh-rationale whitespace-pre-line space-y-1"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-paper)',
          }}
        >
          <div className="font-mono-code text-[10px]" style={{ color: 'var(--cue-text)' }}>
            BYOK 造句精批
          </div>
          <p>{feedback}</p>
        </div>
      )}
    </div>
  );
}
