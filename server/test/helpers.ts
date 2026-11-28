// Shared test helpers. Importing this file removes any AI keys and blocks the network.
import { emptyNote, type ChangeKind, type DentalNote, type Speaker } from '../../shared/types.ts';
import { extractSegment, runCommand } from '../src/extract/index.ts';

for (const k of ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL']) delete process.env[k];

let calls = 0;
export const blockedFetch = (async () => {
  calls++;
  throw new Error('network disabled in tests');
}) as typeof fetch;
globalThis.fetch = blockedFetch;
export const fetchCalls = (): number => calls;

export async function extract(text: string, note: DentalNote = emptyNote(), opts: { speaker?: Speaker; mode?: 'conversation' | 'dictation'; recent?: string[] } = {}) {
  return extractSegment({ text, note, lang: 'hi-IN', mode: opts.mode ?? 'conversation', speakerHint: opts.speaker, recent: opts.recent });
}

export async function cmd(text: string, note: DentalNote, focus?: { kind: ChangeKind; key: string } | null, phase: 'consult' | 'review' = 'consult') {
  return runCommand({ text, note, phase, lang: 'hi-IN', focus: focus ?? null });
}

/** Demo script from docs/CONTRACT.md. Lines starting with "Scribe," are commands. */
export const DEMO: Array<[Speaker, string]> = [
  ['patient', 'Doctor sahab, neeche left side mein teen din se bahut dard ho raha hai, thanda pani lagta hai.'],
  ['doctor', 'Accha, muh kholiye. Neeche left side ka six, deep caries hai, RCT karna padega.'],
  ['doctor', 'Upar right seven mein filling already hai, woh theek hai.'],
  ['doctor', 'Scribe, mark 46 missing.'],
  ['doctor', 'Augmentin 625, din mein do baar, paanch din.'],
  ['patient', 'Doctor, mujhe penicillin se allergy hai.'],
  ['doctor', 'Scribe, remove Augmentin.'],
  ['doctor', 'Azithral 500 mg, din mein ek baar, teen din.'],
  ['doctor', 'Hexidine mouthwash 15 ml, din mein do baar.'],
  ['doctor', 'Do hafte baad follow up.'],
];

/** Feed demo lines 1..upTo (1-based, inclusive). Commands go to runCommand with the wake word stripped by the server. */
export async function runDemo(upTo = DEMO.length, opts: { hints?: boolean; line2?: string } = {}) {
  let note = emptyNote();
  const recent: string[] = [];
  const log: Array<{ line: number; alerts: string[]; speaker?: Speaker }> = [];
  for (let i = 0; i < upTo; i++) {
    const [speaker, rawText] = DEMO[i];
    const text = i === 1 && opts.line2 ? opts.line2 : rawText;
    if (/^scribe\b/i.test(text)) {
      const r = await cmd(text.replace(/^scribe,?\s*/i, ''), note);
      note = r.note;
      log.push({ line: i + 1, alerts: note.alerts });
    } else {
      const r = await extract(text, note, { speaker: opts.hints === false ? undefined : speaker, recent: [...recent] });
      note = r.note;
      log.push({ line: i + 1, alerts: note.alerts, speaker: r.speaker });
    }
    recent.push(text);
  }
  return { note, log };
}

/** Today + n days in Asia/Kolkata, formatted "12 Dec 2026". */
export function kolkataPlusDays(n: number): string {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dt.getUTCMonth()];
  return `${dt.getUTCDate()} ${mon} ${dt.getUTCFullYear()}`;
}
