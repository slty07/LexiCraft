import { useEffect } from 'react';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export interface HotkeyHandlers {
  enabled: boolean;
  onNumberKey?: (num: 1 | 2 | 3 | 4) => void;
  onEnter?: () => void;
  onKeyN?: () => void;
  onEscape?: () => void;
}

/**
 * Context-scoped hotkey listener that automatically suppresses keys when typing
 * inside inputs/textareas/contenteditable regions or holding modifier keys.
 */
export function useScopedHotkeys({
  enabled,
  onNumberKey,
  onEnter,
  onKeyN,
  onEscape,
}: HotkeyHandlers): void {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'Escape') {
        if (onEscape) {
          onEscape();
        }
        return;
      }

      if (isEditableElement(event.target)) return;

      if (event.key === '1' || event.key === '2' || event.key === '3' || event.key === '4') {
        if (onNumberKey) {
          event.preventDefault();
          onNumberKey(Number(event.key) as 1 | 2 | 3 | 4);
        }
        return;
      }

      if (event.key === 'Enter' && onEnter) {
        onEnter();
        return;
      }

      if ((event.key === 'n' || event.key === 'N') && onKeyN) {
        event.preventDefault();
        onKeyN();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, onNumberKey, onEnter, onKeyN, onEscape]);
}
