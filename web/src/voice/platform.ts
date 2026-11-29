// Pure platform checks (no DOM access at import time), so they can be unit-tested.

export interface NavigatorLike {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  userAgentData?: { mobile?: boolean; platform?: string };
}

/**
 * Phones and tablets let only one client use the microphone. If the page holds it through
 * getUserMedia (our level meter), Android's speech service refuses to start: "Speech Recognition and
 * Synthesis from Google can't record now as Chrome is recording". There, recognition must own the mic.
 */
export function singleMicClient(nav: NavigatorLike | undefined, finePointer = true): boolean {
  if (!nav) return false;
  const ua = nav.userAgent ?? '';
  const touch = nav.maxTouchPoints ?? 0;
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  if (nav.userAgentData?.mobile || /android/i.test(nav.userAgentData?.platform ?? '')) return true;
  // iPadOS reports itself as a Mac, but with a touch screen.
  if (/Macintosh/i.test(ua) && touch > 1) return true;
  // Chrome's "Desktop site" (the default on Android tablets) hides Android: plain Linux with touch.
  if (/X11|Linux/i.test(ua) && !/CrOS/i.test(ua) && (touch > 0 || /arm|aarch/i.test(nav.platform ?? ''))) return true;
  // Any other touch-only device: no mouse, trackpad or pen at all.
  return touch > 0 && !finePointer;
}

/** singleMicClient() for this browser. */
export function detectSingleMic(): boolean {
  if (typeof navigator === 'undefined') return false;
  let fine = true;
  try {
    fine = typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(any-pointer: fine)').matches;
  } catch {
    /* keep the default */
  }
  return singleMicClient(navigator as NavigatorLike, fine);
}

/**
 * Android Chrome may repeat a growing sentence as several "final" results ("36", "36 mein", "36 mein RCT").
 * Joins the finals of one session into the sentence that was said, without the repeats.
 */
export function mergeMobileFinals(parts: string[]): string {
  let out = '';
  for (const raw of parts) {
    const p = raw.replace(/\s+/g, ' ').trim();
    if (!p) continue;
    const a = out.toLowerCase();
    const b = p.toLowerCase();
    if (!out || b === a || b.startsWith(`${a} `)) out = p; // the same sentence, grown
    else if (a.startsWith(`${b} `) || a.endsWith(` ${b}`)) continue; // a shorter repeat
    else out = `${out} ${p}`; // genuinely new words
  }
  return out;
}
