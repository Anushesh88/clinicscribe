// A short, words-free log of what the mic did, so a failure on someone's phone can be reported.
// Never put recognised text in here.
import { detectSingleMic } from './platform.ts';

declare const __BUILD__: string | undefined;

/** Short commit id of this build ('local' outside GitHub Actions). */
export const BUILD_ID: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'local';

const MAX = 24;
const t0 = Date.now();
const events: string[] = [];

export function logVoice(event: string): void {
  events.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${event}`);
  if (events.length > MAX) events.shift();
}

/** Plain text the user can copy: version, browser and mic events. No names, no speech. */
export function voiceReport(): string {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return [
    `ClinicScribe ${BUILD_ID}`,
    `Browser: ${nav?.userAgent ?? 'unknown'}`,
    `Phone mode: ${detectSingleMic() ? 'yes' : 'no'}, touch points: ${nav?.maxTouchPoints ?? 0}`,
    ...(events.length ? events : ['No mic events yet.']),
  ].join('\n');
}
