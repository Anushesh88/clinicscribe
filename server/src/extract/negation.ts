// "Don't" must never be recorded as "do".
//
// Policy, in order:
//  1. A clear negation of one thing ("RCT nahi karna hai", "no caries", "Augmentin mat lena") means
//     that thing is NOT recorded.
//  2. Anything else recorded from a line that contains a negation or is a question must be confirmed
//     by the doctor before saving. Asking once too often is fine; guessing is not.
import { addKnownWords, isNumberToken } from './normalize.ts';

/** A negator on the far side of one of these belongs to another clause. */
export const CLAUSE_BREAKS = new Set([',', 'lekin', 'magar', 'but', 'however', 'isliye', 'kyunki', 'because', 'instead']);

/** Words that may stand between a thing and the Hindi negator that follows it. */
const BRIDGE = new Set([
  'ki', 'ka', 'ke', 'ko', 'se', 'mein', 'bhi', 'to', 'koi', 'hi', 'wali', 'wala', 'zaroorat', 'need',
  'karna', 'karni', 'karne', 'karwana', 'karwani', 'lagana', 'lagani', 'lagwana', 'treatment', 'dena', 'deni', 'lena',
  'leni', 'khana', 'khani', 'tablet', 'goli', 'capsule', 'bilkul', 'dikh', 'dikhai',
]);

const DOSE_BRIDGE = new Set([
  'mg', 'ml', 'g', 'mcg', 'din', 'days', 'day', 'baar', 'times', 'daily', 'bd', 'od', 'tds', 'twice', 'once', 'thrice',
  'roz', 'subah', 'shaam', 'raat', 'mouthwash', 'gel', 'syrup',
]);

const NA_VERBS = new Set(['lena', 'leni', 'lo', 'lijiye', 'dena', 'deni', 'do', 'karna', 'karni', 'karo', 'kariye', 'khana', 'lagana']);
const PRE = new Set(['no', 'not', 'without', 'avoid', 'dont', 'never', 'bina', 'stop', 'nil']);
const NOT_AFTER = new Set(['needed', 'need', 'required', 'necessary', 'present', 'indicated', 'advised', 'seen', 'found', 'there', 'visible']);
/** "mat bhulna" / "nahi chhodna": the negator belongs to forgetting or skipping, so the thing still stands. */
const FORGET = new Set(['bhulna', 'bhoolna', 'bhulo', 'bhulen', 'bhuliye', 'bhulein', 'chhodna', 'chodna', 'chhodo', 'forget', 'skip', 'miss', 'rokna', 'band']);
const DO_VERBS = new Set(['karna', 'karni', 'karenge', 'karo', 'padega', 'chahiye', 'kariye', 'kijiye', 'lagana', 'lagani']);

addKnownWords([
  ...CLAUSE_BREAKS, ...BRIDGE, ...NA_VERBS, ...PRE, ...NOT_AFTER, 'mat', 'zaroorat', 'kya', 'denge', 'lenge', 'mana', 'band',
  ...FORGET, 'don', 'doesn', 'isn', 'keep', 'rakho', 'warna', 'pata', 'maloom', 'yaad', 'shayad',
].filter((w) => w !== ','));

/** Is tokens[i] a real negation word (not "or not", "otherwise", "don't know", "tooth no 36")? */
export function isNegator(tokens: string[], i: number): boolean {
  const t = tokens[i];
  const prev = tokens[i - 1];
  const next = tokens[i + 1];
  if (t === 'nahi') {
    if (next === 'to' || prev === 'ya' || prev === 'or') return false; // "nahi to" = otherwise, "ya nahi" = or not
    if (prev === 'pata' || prev === 'maloom' || prev === 'yaad') return false; // "pata nahi" = don't know
    return true;
  }
  if (t === 'mat') return true;
  if (t === 'na') return next !== undefined && NA_VERBS.has(next);
  if (t === 'no') return !(isNumberToken(next) || prev === 'tooth' || prev === 'number');
  if (t === 't') return prev === 'don' || prev === 'doesn' || prev === 'isn';
  return t === 'not' || t === 'without' || t === 'avoid' || t === 'dont' || t === 'never' || t === 'bina' || t === 'nil';
}

/** "ya nahi" / "kya" / "?" / "are you…": the line asks, it does not state. */
export function isQuestion(raw: string, tokens: string[]): boolean {
  if (/[?？]/.test(raw)) return true;
  if (tokens.includes('kya')) return true;
  if (tokens.some((t, i) => t === 'nahi' && (tokens[i - 1] === 'ya' || tokens[i - 1] === 'or'))) return true;
  return /^(?:do|does|did|are|is|have|has|any) (?:you|there|the patient|he|she|any|known|drug|allerg\w*)\b/.test(tokens.filter((t) => t !== ',').join(' '));
}

/**
 * True only when the thing at tokens[start, end) is clearly negated. `barriers` are the starts of other
 * things (findings, drugs, tooth references): a negator beyond one of them is not about this thing.
 */
export function isClearlyNegated(tokens: string[], start: number, end: number, barriers: number[], opts: { drug?: boolean } = {}): boolean {
  // ---- after: "RCT nahi karna", "RCT ki zaroorat nahi", "caries not present", "Augmentin mat lena"
  const nextBarrier = Math.min(tokens.length, ...barriers.filter((b) => b >= end));
  for (let k = end; k < nextBarrier && k < end + (opts.drug ? 14 : 6); k++) {
    const t = tokens[k];
    if (CLAUSE_BREAKS.has(t)) break;
    if ((t === 'nahi' || t === 'mat' || t === 'na') && isNegator(tokens, k)) {
      const rest = tokens.slice(k + 1, k + 4);
      if (isNumberToken(rest[0])) return false; // "500 nahi 625": a correction, not a "don't"
      if (rest.some((w) => FORGET.has(w))) return false; // "lena mat bhulna": do take it
      if (rest.includes('to')) return false; // "RCT nahi karenge to…" = if we don't
      return true;
    }
    if (t === 'not') return NOT_AFTER.has(tokens[k + 1] ?? '');
    if ((t === 'avoid' || t === 'band' || t === 'mana' || t === 'stop') && opts.drug) {
      return !tokens.slice(k + 1, k + 4).some((w) => w === 'mat' || w === 'nahi' || w === 'na' || w === 'not'); // "band mat karna" = keep taking
    }
    if (BRIDGE.has(t) || t === 'is') continue;
    if (opts.drug && (isNumberToken(t) || DOSE_BRIDGE.has(t))) continue;
    break;
  }
  // ---- before: "no caries", "no need for RCT", "don't do RCT", "avoid Augmentin", "bina RCT"
  const prevBarrier = Math.max(-1, ...barriers.filter((b) => b < start));
  for (let k = start - 1; k > prevBarrier && k >= start - 4; k--) {
    const t = tokens[k];
    if (CLAUSE_BREAKS.has(t) || isNumberToken(t)) break;
    const neg = t === 't' ? isNegator(tokens, k) : PRE.has(t) && (t === 'stop' || isNegator(tokens, k));
    if (!neg) continue;
    if (t === 'stop' && !opts.drug) return false;
    // two negatives ("don't stop Augmentin", "don't forget RCT"): not a clear "don't"
    const around = tokens.slice(Math.max(0, k - 3), start).filter((w, n, a) => PRE.has(w) || FORGET.has(w) || (w === 't' && a[n - 1] === 'don'));
    if (around.length > 1) return false;
    // "no RCT karna hai" may be "No, do the RCT": unclear, so it is recorded and must be confirmed
    if (t === 'no' && tokens.slice(end, end + 3).some((w) => DO_VERBS.has(w))) return false;
    return true;
  }
  return false;
}

/** Why items from this line need the doctor's confirmation, or null. */
export function lineDoubt(raw: string, tokens: string[], ignore: Set<number> = new Set()): 'no' | 'question' | null {
  for (let i = 0; i < tokens.length; i++) {
    if (ignore.has(i)) continue;
    if (isNegator(tokens, i) || (tokens[i] === 'band' && /^kar/.test(tokens[i + 1] ?? ''))) return 'no';
  }
  return isQuestion(raw, tokens) ? 'question' : null;
}

export type Doubt = 'no' | 'question';
const DOUBT_LEAD: Record<Doubt, string> = { no: 'I heard a no in that line.', question: 'That sounded like a question.' };
export const doubtAsk = (d: Doubt, what: string): string => `${DOUBT_LEAD[d]} ${what}. Is that right?`;
export const isDoubtAsk = (ask: string | undefined): boolean => !!ask && Object.values(DOUBT_LEAD).some((l) => ask.startsWith(l));
