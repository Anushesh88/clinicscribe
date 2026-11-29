// User-facing voice messages and tuning constants. Pure module (no DOM), shared by the engine
// and available to the Frontend for its banners.
import type { Lang } from '../../../shared/types.ts';

const LANG_LABEL: Record<Lang, string> = {
  'hi-IN': 'Hindi (hi-IN)',
  'en-IN': 'English (en-IN)',
  'ta-IN': 'Tamil (ta-IN)',
};

export const VOICE_MESSAGES = {
  unclear: "Can't hear clearly. Move the mic closer.",
  notSupported: 'Live voice needs Chrome or Edge. You can still type or run the demo.',
  notAllowed:
    'Microphone access is blocked. Click the lock icon in the address bar, set Microphone to Allow, then press Start again.',
  serviceNotAllowed:
    "Speech recognition isn't allowed here. Click the lock icon in the address bar and allow the microphone, or use Chrome or Edge.",
  insecure: 'The microphone only works on https or localhost. Open the app through localhost or https.',
  noMic: 'No microphone found. Plug one in or check your sound settings, then press Start again.',
  micBusy: "Can't open the microphone. Close other apps or tabs that are using it, then press Start again.",
  micBusyPhone: "Your phone won't let the app use the mic right now.",
  notAllowedPhone: 'The microphone is blocked for this site, or for your phone\'s speech service.',
  stopsPhone: "Your phone's speech service keeps stopping.",
  silentPhone: 'Nothing heard yet.',
  network: 'Speech service unreachable. Check your internet.',
  keepsStopping: 'Speech recognition keeps stopping. Press Start to try again.',
} as const;

export function langNotSupportedMessage(lang: Lang): string {
  return `This browser can't recognise ${LANG_LABEL[lang] ?? lang}. Try English (en-IN), or type instead.`;
}

/** Final results with 0 < confidence < this are marked unclear (CONTRACT: 0.45). */
export const UNCLEAR_CONFIDENCE = 0.45;
