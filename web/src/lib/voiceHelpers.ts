// Thin, defensive wrappers around the voice module (web/src/voice, owned by the Voice engineer).
// The voice module is the source of truth; the small fallbacks here only kick in when it returns
// null (or throws), so the typed input and demo mode keep working in every browser.
import type { Lang } from '../../../shared/types.ts';
import { matchLocalCommand, parseConsent, parseYesNo, splitWakeWord } from '../voice/index.ts';
import type { LocalCommand, RecognizedSpeech, UseVoice } from '../voice/index.ts';
import { toHinglish } from '../../../server/src/extract/hinglish.ts';
import { sleep } from './util.ts';

function safe<T>(fn: () => T): T | null {
  try {
    return fn() ?? null;
  } catch {
    return null;
  }
}

function norm(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Strips leading/trailing punctuation: "mark 46 missing." -> "mark 46 missing". */
export function cleanCommand(text: string): string {
  return text
    .trim()
    .replace(/^[\s,.:;!?।-]+/u, '')
    .replace(/[\s,.:;!?।]+$/u, '')
    .trim();
}

const LOCAL_FALLBACK: [RegExp, LocalCommand][] = [
  [/^(pause|pause listening|stop listening|ruko)$/, 'pause'],
  [/^(resume|continue|start listening|start again)$/, 'resume'],
  [/^(end|end consultation|end the consultation|end consult|finish consultation|stop consultation)$/, 'end'],
  [/^(save|save visit|save it|save the visit|save record)$/, 'save'],
  [/^(help|commands|show commands)$/, 'help'],
  [/^(cancel|never mind|nevermind)$/, 'cancel'],
];

/** Commands the client handles itself: voice module first, tiny English fallback second. */
export function localCommand(command: string): LocalCommand | null {
  const real = safe(() => matchLocalCommand(command));
  if (real) return real;
  const t = norm(command);
  for (const [re, cmd] of LOCAL_FALLBACK) if (re.test(t)) return cmd;
  return null;
}

const NO_RE = /(^|\s)(nahi|nahin|nai|no|nope|mat|नहीं|नही|வேண்டாம்|இல்லை)(\s|$)/u;
const YES_RE =
  /(^|\s)(haan|haa|han|yes|yeah|yep|theek|thik|ok|okay|sari|sure|correct|confirm|confirmed|right|हाँ|हां|ठीक|சரி|ஆமா|ஆமாம்)(\s|$)/u;

function basicYesNo(text: string): 'yes' | 'no' | null {
  const t = norm(text);
  if (NO_RE.test(t)) return 'no';
  if (YES_RE.test(t)) return 'yes';
  return null;
}

export function consentAnswer(text: string): 'yes' | 'no' | null {
  return safe(() => parseConsent(text)) ?? basicYesNo(text);
}

export function reviewYesNo(text: string): 'yes' | 'no' | null {
  return safe(() => parseYesNo(text)) ?? basicYesNo(text);
}

/** Wraps a typed or scripted line as if the recogniser had produced it (same pipeline as speech). */
export function typedSpeech(text: string): RecognizedSpeech {
  const t = text.trim();
  const w = safe(() => splitWakeWord(t)) ?? { isCommand: false, command: null };
  return { text: toHinglish(t), raw: t, confidence: null, unclear: false, isCommand: w.isCommand, command: w.command };
}

/**
 * Speaks through the voice hook (which pauses recognition meanwhile) but never blocks the flow:
 * resolves when speech ends or after a length-based timeout (TTS can be silent or missing).
 */
export async function speakSafe(voice: Pick<UseVoice, 'speak'>, text: string, lang: Lang = 'en-IN'): Promise<void> {
  if (!text.trim()) return;
  const limit = Math.min(15000, Math.max(4000, text.length * 130));
  try {
    await Promise.race([
      Promise.resolve()
        .then(() => voice.speak(text, lang))
        .catch(() => undefined),
      sleep(limit),
    ]);
  } catch {
    /* ignore */
  }
}
