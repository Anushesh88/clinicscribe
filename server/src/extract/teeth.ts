// Tooth references: explicit FDI numbers ("36", "tooth 36", "thirty six", "छत्तीस") and
// position phrases ("neeche left side ka six", "upper right wisdom tooth") → FDI via quadrants.
import { numberToWords, wordValue } from './numbers.ts';
import { addKnownWords } from './normalize.ts';

export type Vertical = 'upper' | 'lower';
export type Side = 'left' | 'right';

export const VERTICAL: Record<string, Vertical> = {
  upper: 'upper', upar: 'upper', top: 'upper', maxillary: 'upper',
  lower: 'lower', neeche: 'lower', bottom: 'lower', mandibular: 'lower',
};
export const SIDE: Record<string, Side> = { left: 'left', right: 'right' };

/** Words after a number that mean it is not a tooth ("15 ml", "3 din", "2 baar"). */
export const UNIT_WORDS = new Set([
  'mg', 'ml', 'g', 'mcg', 'din', 'day', 'days', 'baar', 'times', 'time', 'hafte', 'week', 'weeks', 'mahine', 'month',
  'months', 'saal', 'year', 'years', 'ghante', 'hours', 'hour', 'minute', 'minutes', 'tablet', 'goli', 'capsule',
  'percent', 'tak', 'baje', 'tarikh', 'date',
]);

/** Words that may sit inside a position phrase ("neeche left side ka six"). */
const FILLERS = new Set([
  'side', 'ka', 'ke', 'ki', 'mein', 'wala', 'wale', 'wali', 'taraf', 'jaw', 'tooth', 'teeth', 'daant', 'daadh', 'the',
  'of', 'in', 'on', 'at', 'region', 'back', 'peeche', 'number', 'no', 'jo', 'wale', 'quadrant', 'arch', 'se', 'waala',
]);

addKnownWords([...Object.keys(VERTICAL), ...Object.keys(SIDE), ...FILLERS, ...UNIT_WORDS]);

const QUADRANT: Record<string, string> = { 'upper right': '1', 'upper left': '2', 'lower left': '3', 'lower right': '4' };
const QUADRANT_WORDS: Record<string, string> = { '1': 'upper right', '2': 'upper left', '3': 'lower left', '4': 'lower right' };

export function isValidFdi(s: string): boolean {
  return /^[1-4][1-8]$/.test(s);
}

export function fdiFromPosition(v: Vertical, s: Side, n: number): string {
  return QUADRANT[`${v} ${s}`] + String(n);
}

/** "36" → "lower left six". */
export function positionPhrase(tooth: string): string {
  const q = QUADRANT_WORDS[tooth[0]];
  const n = Number(tooth[1]);
  return `${q} ${numberToWords(n)}`;
}

/** The spoken check for a position-derived tooth: "You said lower left six. Tooth 36?" */
export function positionAsk(tooth: string, phrase?: string): string {
  return `You said ${phrase ?? positionPhrase(tooth)}. Tooth ${tooth}?`;
}

export interface ToothRef {
  tooth: string;
  explicit: boolean;
  start: number;
  end: number; // exclusive
  /** e.g. "lower left six" (position refs only) */
  phrase?: string;
}

/** Only inside a position phrase ("neeche left ka chhatha daant"). */
const PLACE_ORDINALS: Record<string, number> = { fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8 };
addKnownWords(Object.keys(PLACE_ORDINALS));

const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, '1': 1, '2': 2, '3': 3 };

/** A tooth-number slot inside a position phrase: 1–8, "wisdom tooth", "akal daadh", "first molar"… */
function toothSlot(tokens: string[], j: number): { n: number; end: number; word?: string } | null {
  const t = tokens[j];
  if (t === undefined) return null;
  if (t === 'wisdom') return { n: 8, end: tokens[j + 1] === 'tooth' ? j + 2 : j + 1, word: 'wisdom tooth' };
  if (t === 'akal') {
    let end = j + 1;
    if (tokens[end] === 'ki' || tokens[end] === 'ka') end++;
    if (tokens[end] === 'daadh' || tokens[end] === 'daant') end++;
    return { n: 8, end, word: 'wisdom tooth' };
  }
  if (t === 'canine' || t === 'cuspid') return { n: 3, end: j + 1, word: 'canine' };
  if ((t === 'central' || t === 'lateral') && tokens[j + 1] === 'incisor') {
    return { n: t === 'central' ? 1 : 2, end: j + 2, word: `${t} incisor` };
  }
  // ordinal + molar / premolar ("first molar", "2 nd premolar")
  if (Object.prototype.hasOwnProperty.call(ORDINALS, t)) {
    let k = j + 1;
    if (['st', 'nd', 'rd', 'th'].includes(tokens[k] ?? '')) k++;
    if (tokens[k] === 'molar' || tokens[k] === 'premolar') {
      const ord = ORDINALS[t];
      const n = tokens[k] === 'molar' ? 5 + ord : 3 + ord;
      if (n >= 1 && n <= 8) return { n, end: k + 1, word: `${['', 'first', 'second', 'third'][ord]} ${tokens[k]}` };
    }
  }
  if (Object.prototype.hasOwnProperty.call(PLACE_ORDINALS, t)) return { n: PLACE_ORDINALS[t], end: j + 1 };
  const v = wordValue(t);
  if (v !== null && v >= 1 && v <= 8 && !/^\d{2,}$/.test(t)) {
    const next = tokens[j + 1];
    if (next !== undefined && UNIT_WORDS.has(next)) return null;
    return { n: v, end: j + 1 };
  }
  return null;
}

export interface FindRefsOptions {
  /** true if tokens[i] is part of a drug name (so "Hexidine 15" is not tooth 15). */
  isDrugToken?: (i: number) => boolean;
}

export function findToothRefs(tokens: string[], opts: FindRefsOptions = {}): ToothRef[] {
  const refs: ToothRef[] = [];
  // explicit FDI numbers
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!/^\d{2}$/.test(t) || !isValidFdi(t)) continue;
    const next = tokens[i + 1];
    const prev = tokens[i - 1];
    if (next !== undefined && UNIT_WORDS.has(next)) continue;
    if (prev !== undefined && ['dose', 'dosage', 'mg', 'ml', 'age', 'umar'].includes(prev)) continue;
    if (prev !== undefined && opts.isDrugToken?.(i - 1)) continue;
    if (next === 'saal' || next === 'years') continue;
    refs.push({ tooth: t, explicit: true, start: i, end: i + 1 });
  }
  // position phrases
  for (let i = 0; i < tokens.length; i++) {
    const t0 = tokens[i];
    if (!(Object.prototype.hasOwnProperty.call(VERTICAL, t0) || Object.prototype.hasOwnProperty.call(SIDE, t0))) continue;
    let v: Vertical | null = null;
    let s: Side | null = null;
    let slot: { n: number; end: number; word?: string } | null = null;
    let j = i;
    while (j < tokens.length && j < i + 9) {
      const t = tokens[j];
      if (t === ',') break;
      if (!v && Object.prototype.hasOwnProperty.call(VERTICAL, t)) { v = VERTICAL[t]; j++; continue; }
      if (!s && Object.prototype.hasOwnProperty.call(SIDE, t)) { s = SIDE[t]; j++; continue; }
      if (/^\d{2,}$/.test(t)) break; // explicit number handles itself
      const sl = toothSlot(tokens, j);
      if (sl) { slot = sl; break; }
      if (FILLERS.has(t)) { j++; continue; }
      break;
    }
    if (v && s && slot) {
      const tooth = fdiFromPosition(v, s, slot.n);
      const overlaps = refs.some((r) => r.explicit && r.start < slot!.end && r.end > i);
      if (!overlaps) {
        refs.push({
          tooth,
          explicit: false,
          start: i,
          end: slot.end,
          phrase: `${v} ${s} ${slot.word ?? numberToWords(slot.n)}`,
        });
      }
      i = slot.end - 1;
    }
  }
  refs.sort((a, b) => a.start - b.start);
  return refs;
}

/** Region words without a tooth number ("neeche left side") → "lower left". Used for complaints. */
export function findRegion(tokens: string[]): { vertical: Vertical | null; side: Side | null } {
  let vertical: Vertical | null = null;
  let side: Side | null = null;
  for (const t of tokens) {
    if (!vertical && Object.prototype.hasOwnProperty.call(VERTICAL, t)) vertical = VERTICAL[t];
    if (!side && Object.prototype.hasOwnProperty.call(SIDE, t)) side = SIDE[t];
  }
  return { vertical, side };
}
