// Wake word "Scribe" detection. Pure module (no DOM/React): tested in voice.test.ts under Node.
import { trimEdgePunct } from './text.ts';

// Optional lead-in: "hey", "ok", "okay", "o.k." (and the Devanagari spellings hi-IN produces).
const PREFIX = String.raw`(?:(?:okay|o\.?\s?k\.?|hey|हे|ओके)[\s,.!:;-]+)?`;
// "scribe", "skribe", "scrybe", "scrib", "s cribe", "s-cribe".
const LATIN = String.raw`s[\s-]?[ck]r[iy]be?`;
// स्क्राइब, स्क्राईब, स्क्रैब, स्क्राइव (and स्क्राईव / स्क्रैव), optionally with a final virama.
const DEVA = String.raw`स्क्र(?:ा[इई]|ै)[बव]्?`;
const WAKE = `(?:${LATIN}|${DEVA})`;
// The wake word must end the word: "scribes", "scribble" and "scribed" are not it.
const WORD_END = String.raw`(?![\p{L}\p{M}\p{N}])`;
// A wake word must also start a word, so "describe" and "subscribe" never match.
const WORD_START = String.raw`(?<![\p{L}\p{M}\p{N}])`;

// Chrome hi-IN often hears "Scribe" as "scrub" (स्क्रब). Accepted only at the very start of a line.
const SCRUB = 'scrub|स्क्र(?:ा)?ब';
// "Describe" / "subscribe" (डिस्क्राइब, सब्सक्राइब) count only when a command word follows: "describe the pain" does not.
const SOFT = String.raw`(?:(?:de|sub)scribe|(?:डि|सब्)स्क्राइब|सब्सक्राइब)(?=[\s,.:]+(?:end|save|pause|resume|mark|remove|change|एंड|और|सेव|पॉज|रिज्यूम|मार्क|रिमूव|चेंज)${WORD_END})`;
const START_RE = new RegExp(String.raw`^[\s"'“”‘’(\[]*${PREFIX}(?:${WAKE}|${SCRUB}|${SOFT})${WORD_END}`, 'iu');
const ANYWHERE_RE = new RegExp(`${WORD_START}${PREFIX}${WAKE}${WORD_END}`, 'iu');

/**
 * Detects the wake word ("Scribe" and common mis-hearings, Latin or Devanagari) at the start of
 * the text, optionally after "hey" / "ok" / "okay". Returns the rest, trimmed of punctuation.
 * A bare "Scribe" gives `{ isCommand: true, command: '' }`.
 */
export function splitWakeWord(text: string): { isCommand: boolean; command: string | null } {
  const t = (text ?? '').normalize('NFC');
  const m = START_RE.exec(t);
  if (!m) return { isCommand: false, command: null };
  return { isCommand: true, command: trimEdgePunct(t.slice(m[0].length)) };
}

/**
 * Like splitWakeWord, but also finds the wake word in the middle of a result, which Chrome
 * produces when there is no pause before it: "RCT karna padega Scribe mark 46 missing" gives
 * speech "RCT karna padega", wake "Scribe mark 46 missing", command "mark 46 missing".
 * With no wake word: `{ speech: text, wake: null, command: null }`.
 */
export function splitAtWakeWord(text: string): { speech: string; wake: string | null; command: string | null } {
  const t = (text ?? '').normalize('NFC');
  const m = START_RE.exec(t) ?? ANYWHERE_RE.exec(t);
  if (!m) return { speech: t.trim(), wake: null, command: null };
  return {
    speech: trimEdgePunct(t.slice(0, m.index)),
    wake: trimEdgePunct(t.slice(m.index)),
    command: trimEdgePunct(t.slice(m.index + m[0].length)),
  };
}
