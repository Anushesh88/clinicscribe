// Pure platform checks (no DOM access at import time), so they can be unit-tested.

export interface NavigatorLike {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
}

/**
 * Phones and tablets let only one client use the microphone. If the page holds it through
 * getUserMedia (our level meter), Android's speech service refuses to start: "Speech Recognition and
 * Synthesis from Google can't record now as Chrome is recording". There, recognition must own the mic.
 */
export function singleMicClient(nav: NavigatorLike | undefined): boolean {
  if (!nav) return false;
  const ua = nav.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS reports itself as a Mac, but with a touch screen.
  return /Macintosh/i.test(ua) && (nav.maxTouchPoints ?? 0) > 1;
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
