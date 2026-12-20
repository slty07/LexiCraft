/**
 * Adaptive Web Speech helper:
 * Inspects OS voices dynamically so US/UK toggle is only shown when both accents exist,
 * and pronunciation button hides cleanly when no English voice is installed.
 */

export type EnglishAccent = 'en-US' | 'en-GB';

export interface SpeechCapabilities {
  supported: boolean;
  hasUS: boolean;
  hasUK: boolean;
  hasAnyEnglish: boolean;
}

function getVoicesSafe(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  try {
    return window.speechSynthesis.getVoices() ?? [];
  } catch {
    return [];
  }
}

export function detectSpeechCapabilities(): SpeechCapabilities {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { supported: false, hasUS: false, hasUK: false, hasAnyEnglish: false };
  }
  const voices = getVoicesSafe();
  const hasUS = voices.some((v) => v.lang.toLowerCase().startsWith('en-us'));
  const hasUK = voices.some((v) => v.lang.toLowerCase().startsWith('en-gb'));
  const hasAnyEnglish =
    hasUS || hasUK || voices.some((v) => v.lang.toLowerCase().startsWith('en'));

  return {
    supported: true,
    hasUS,
    hasUK,
    // Even if voices list hasn't asynchronously hydrated yet, speechSynthesis itself exists
    hasAnyEnglish: hasAnyEnglish || voices.length === 0,
  };
}

export function speakEnglishWord(word: string, preferredAccent: EnglishAccent = 'en-US'): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    const voices = getVoicesSafe();
    const preferredPrefix = preferredAccent.toLowerCase();
    const matched =
      voices.find((v) => v.lang.toLowerCase().startsWith(preferredPrefix)) ??
      voices.find((v) => v.lang.toLowerCase().startsWith('en'));

    if (matched) {
      utterance.voice = matched;
      utterance.lang = matched.lang;
    } else {
      utterance.lang = preferredAccent;
    }
    utterance.rate = 0.94;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
