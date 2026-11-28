// Text to speech with speechSynthesis. Standalone: works without the useVoice hook (the hook's
// speak() wraps this and also pauses its recogniser).
import type { Lang } from '../../../shared/types.ts';

let voicesCache: SpeechSynthesisVoice[] = [];
let voicesHooked = false;
let runCounter = 0;
let active: { finish: () => void } | null = null;
// Chrome can garbage-collect a playing utterance and then never fire `end`; keep references.
const playing = new Set<SpeechSynthesisUtterance>();

function synth(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  if (typeof SpeechSynthesisUtterance === 'undefined') return null;
  return window.speechSynthesis;
}

function loadVoices(): SpeechSynthesisVoice[] {
  const s = synth();
  if (!s) return [];
  if (!voicesHooked) {
    voicesHooked = true;
    try {
      s.addEventListener('voiceschanged', () => {
        voicesCache = s.getVoices();
      });
    } catch {
      /* old browsers */
    }
  }
  const v = s.getVoices();
  if (v.length > 0) voicesCache = v;
  return voicesCache;
}

/** Chrome fills getVoices() asynchronously on first use. Waits up to `ms` for it. */
function waitForVoices(ms: number): Promise<SpeechSynthesisVoice[]> {
  const now = loadVoices();
  const s = synth();
  if (now.length > 0 || !s) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      s.removeEventListener('voiceschanged', done);
      resolve(loadVoices());
    };
    const timer = setTimeout(done, ms);
    s.addEventListener('voiceschanged', done);
  });
}

// Warm the voice list early so the first speak() can pick a good voice.
if (typeof window !== 'undefined') loadVoices();

function normLang(l: string): string {
  return (l || '').replace(/_/g, '-').toLowerCase();
}

/**
 * Picks a voice for the text. Devanagari text -> hi-IN, Tamil text -> ta-IN. Latin text (all the
 * app's spoken replies) -> an Indian English voice first; then, with lang hi-IN, a Hindi voice
 * (they read English with the same accent) before other English voices; otherwise any English
 * voice before Hindi. Natural / Google voices are preferred over robotic ones.
 */
export function pickVoice(text: string, lang?: Lang, voices: SpeechSynthesisVoice[] = loadVoices()): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  let prefs: string[];
  if (/[ऀ-ॿ]/.test(text)) prefs = ['hi-in', 'hi'];
  else if (/[஀-௿]/.test(text)) prefs = ['ta-in', 'ta'];
  else if (lang === 'hi-IN') prefs = ['en-in', 'hi-in', 'en-gb', 'en-us', 'en'];
  else prefs = ['en-in', 'en-gb', 'en-us', 'en', 'hi-in'];
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const v of voices) {
    const vl = normLang(v.lang);
    const rank = prefs.findIndex((p) => vl === p || (!p.includes('-') && vl.startsWith(`${p}-`)));
    if (rank < 0) continue;
    let score = (prefs.length - rank) * 100;
    if (/natural/i.test(v.name)) score += 30;
    if (/google/i.test(v.name)) score += 15;
    if (/online/i.test(v.name)) score += 5;
    if (v.localService) score += 3;
    if (v.default) score += 1;
    if (score > bestScore) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}

/** Splits long text at sentence ends so no single utterance hits Chrome's ~15 s cut-off. */
function chunk(text: string, max = 180): string[] {
  const sentences = text.match(/[^.!?।]+[.!?।]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > max) {
      out.push(cur.trim());
      cur = '';
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.length > 0 ? out : [text];
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Stops any speech in progress; a pending speak() resolves. */
export function cancelSpeech(): void {
  runCounter++;
  const a = active;
  active = null;
  a?.finish();
  try {
    synth()?.cancel();
  } catch {
    /* ignore */
  }
}

/**
 * Speaks `text` and resolves when it ends, errors, is cancelled by a newer speak(), or after a
 * length-based safety timeout. Any previous utterance is cancelled. Never rejects.
 */
export async function speak(text: string, lang?: Lang): Promise<void> {
  const s = synth();
  const clean = (text ?? '').trim();
  if (!s || !clean) return;
  const busy = s.speaking || s.pending || active !== null;
  cancelSpeech();
  const myRun = runCounter;
  const voices = await waitForVoices(300);
  // Chrome sometimes drops an utterance queued straight after cancel().
  if (busy) await delay(60);
  if (myRun !== runCounter) return; // a newer speak() or cancelSpeech() took over

  const voice = pickVoice(clean, lang, voices);
  const parts = chunk(clean);
  await new Promise<void>((resolve) => {
    let done = false;
    const handle = { finish: () => finish() };
    const timeout = setTimeout(
      () => {
        if (active === handle) {
          active = null;
          try {
            s.cancel();
          } catch {
            /* ignore */
          }
        }
        finish();
      },
      Math.min(30000, 2500 + clean.length * 90),
    );
    function finish(): void {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      if (active === handle) active = null;
      resolve();
    }
    active = handle;
    try {
      s.resume(); // un-stick a queue Chrome left paused
      parts.forEach((part, i) => {
        const u = new SpeechSynthesisUtterance(part);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        } else {
          u.lang = lang ?? 'en-IN';
        }
        u.rate = 1;
        u.pitch = 1;
        u.volume = 1;
        const last = i === parts.length - 1;
        u.onend = () => {
          playing.delete(u);
          if (last) finish();
        };
        u.onerror = () => {
          playing.delete(u);
          finish();
        };
        playing.add(u);
        s.speak(u);
      });
    } catch {
      finish();
    }
  });
}
