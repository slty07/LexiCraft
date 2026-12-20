import { Fragment, type ReactNode } from 'react';
import {
  tokenizeEditorialText,
  type HighlightPhraseSpec,
  type InlineWordToken,
} from '@/lib/tokenizer';
import { useWordLookup } from '@/components/WordPopover';

interface ClickableTextProps {
  text: string;
  highlightPhrases?: HighlightPhraseSpec[];
  contextSentence?: string;
  renderBlank?: (blankIndex: number) => ReactNode;
  renderInlineBlank?: () => ReactNode;
  className?: string;
}

/**
 * Renders English text as strictly safe React nodes (zero dangerouslySetInnerHTML).
 * Every English word is clickable to open the z-50 WordPopover, while respecting
 * drag-to-select text copy interactions.
 */
export function ClickableText({
  text,
  highlightPhrases,
  contextSentence,
  renderBlank,
  renderInlineBlank,
  className,
}: ClickableTextProps) {
  const { openWordLookup } = useWordLookup();
  const tokens = tokenizeEditorialText(text, { highlightPhrases });

  const handleWordClick = (word: string, el: HTMLElement) => {
    // Do not hijack text selection if user dragged to highlight/copy
    const selected = window.getSelection()?.toString().trim();
    if (selected && selected.length > 0) return;
    openWordLookup(word, el, contextSentence ?? text);
  };

  const renderInlineTokens = (children: InlineWordToken[], keyPrefix: string) =>
    children.map((child, idx) => {
      if (child.type === 'separator') {
        return <Fragment key={`${keyPrefix}_s_${idx}`}>{child.text}</Fragment>;
      }
      return (
        <span
          key={`${keyPrefix}_w_${idx}`}
          role="button"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            handleWordClick(child.text, e.currentTarget);
          }}
          className="clickable-word"
        >
          {child.text}
        </span>
      );
    });

  return (
    <span className={className}>
      {tokens.map((token, idx) => {
        switch (token.type) {
          case 'separator':
            return <Fragment key={`sep_${idx}`}>{token.text}</Fragment>;

          case 'word':
            return (
              <span
                key={`word_${idx}`}
                role="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  handleWordClick(token.text, e.currentTarget);
                }}
                className="clickable-word"
              >
                {token.text}
              </span>
            );

          case 'phrase':
            return (
              <mark
                key={`phr_${idx}`}
                className="rounded-sm px-0.5 py-0.5 text-inherit"
                style={
                  token.kind === 'cue'
                    ? {
                        backgroundColor: 'var(--cue-bg)',
                        borderBottom: '1.5px solid var(--cue-underline)',
                      }
                    : {
                        backgroundColor: 'var(--colloc-bg)',
                        borderBottom: '1.5px solid var(--colloc-underline)',
                      }
                }
              >
                {renderInlineTokens(token.children, `phr_${idx}`)}
              </mark>
            );

          case 'blank':
            return (
              <Fragment key={`blk_${token.blankIndex}_${idx}`}>
                {renderBlank ? renderBlank(token.blankIndex) : <span>{token.raw}</span>}
              </Fragment>
            );

          case 'inline_blank':
            return (
              <Fragment key={`iblk_${idx}`}>
                {renderInlineBlank ? (
                  renderInlineBlank()
                ) : (
                  <span
                    className="mx-1 inline-block min-w-[5.5rem] border-b-2 align-baseline"
                    style={{ borderColor: 'var(--ink-primary)' }}
                    aria-label="blank"
                  >
                    &nbsp;
                  </span>
                )}
              </Fragment>
            );
        }
      })}
    </span>
  );
}
