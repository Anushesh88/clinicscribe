// Chief complaint: short English summary of what the patient reports.
// "neeche left side mein teen din se bahut dard ho raha hai, thanda pani lagta hai"
//   → "Pain in lower left region for 3 days; sensitivity to cold"
import { capitalize } from './numbers.ts';
import { findRegion } from './teeth.ts';
import type { Norm } from './normalize.ts';

const SYMPTOMS: Array<[string, RegExp]> = [
  ['pain', /\b(?:dard|pain|paining|ache|aching|hurts?|hurting|dukh\w*|peeda|toothache)\b/],
  ['swelling', /\b(?:sujan|swelling|swollen)\b/],
  ['bleeding gums', /\b(?:khoon|blood|bleeding|bleeds?)\b/],
  ['loose tooth', /\b(?:hil|hilta|loose|shaking)\b/],
  ['broken tooth', /\b(?:toot|toota|broken|chipped|cracked)\b/],
  ['sensitivity to cold', /\b(?:thanda|cold|ice|chilled)\b/],
  ['sensitivity to hot', /\b(?:garam|hot)\b/],
  ['sensitivity to sweets', /\b(?:meetha|sweets?|sugar (?:lagt[aie]|lagne|khane|wal[aei]))\b/],
  ['bad breath', /\b(?:badboo|bad breath|smell)\b/],
  ['food lodgement', /\b(?:fasta|fas jata|food stuck|stuck)\b/],
  ['mouth ulcers', /\b(?:chhale|ulcers?)\b/],
];

export const COMPLAINT_WORDS = /\b(?:dard|pain|paining|ache|aching|hurts?|hurting|sujan|swelling|khoon|bleeding|hil|hilta|loose|toot|toota|broken|thanda|cold|garam|meetha|badboo|chhale|ulcer|sensitivity|takleef|problem)\b/;

function durationOf(text: string): string | null {
  const m = /\b(?:since |for |pichhle |last |past )?(\d+) (din|days?|hafte|weeks?|mahine|months?|saal|years?)\b(?: (?:se|ho gaye|hogaye|tak|from))?/.exec(text);
  if (m && (/\b(?:se|since|for|pichhle|last|past|ho gaye|from)\b/.test(m[0]) || /\bse\b/.test(text))) {
    const n = Number(m[1]);
    const unit = /din|day/.test(m[2]) ? 'day' : /hafte|week/.test(m[2]) ? 'week' : /mahine|month/.test(m[2]) ? 'month' : 'year';
    return `for ${n} ${unit}${n === 1 ? '' : 's'}`;
  }
  if (/\bkal se\b|\bsince yesterday\b/.test(text)) return 'since yesterday';
  if (/\baaj (?:subah )?se\b|\bsince (?:this morning|today)\b/.test(text)) return 'since today';
  if (/\bkaafi (?:time|din|samay) se\b|\blong time\b/.test(text)) return 'for a long time';
  return null;
}

/** Mentioned and not denied: "dard nahi hai" / "no pain" is not pain, but "dard nahi ja raha" is. */
function present(re: RegExp, text: string): boolean {
  const g = new RegExp(re.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = g.exec(text))) {
    const after = text.slice(m.index + m[0].length);
    const before = text.slice(0, m.index);
    const denied =
      /^ (?:(?:bhi|to|bilkul|koi|abhi|wala|ka|ki|se|pani|lagta|hota|hoti) ){0,3}nahi(?= (?:hai|hota|hoti|tha|thi|ho raha|ho rahi|hua|lagta|lagti|aata|aati|lekin|aur|bas)\b|$)/.test(after) ||
      /\b(?:no|not|without|nil)(?: any)? $/.test(before);
    if (!denied) return true;
  }
  return false;
}

/** Build a complaint summary from patient speech, or null if no symptom is mentioned. */
export function extractComplaint(norm: Norm): string | null {
  const text = norm.tokens.filter((t) => t !== ',').join(' ');
  const found = SYMPTOMS.filter(([, re]) => present(re, text)).map(([s]) => s);
  if (/\b(?:sensitivity|sensitive|jhanjhanahat)\b/.test(text) && !found.some((s) => s.startsWith('sensitivity'))) found.push('sensitivity');
  if (!found.length) return null;
  const { vertical, side } = findRegion(norm.tokens);
  const back = /\b(?:back|peeche|daadh|molar)\b/.test(text);
  const front = /\b(?:front|aage|saamne)\b/.test(text);
  let location = '';
  const vs = [vertical, side].filter(Boolean).join(' ');
  if (vs) location = back ? `in ${vs} back tooth` : `in ${vs} region`;
  else if (back) location = 'in a back tooth';
  else if (front) location = 'in front teeth';
  const duration = durationOf(text);
  const [primary, ...rest] = found;
  let main = capitalize(primary);
  if (location) main += ` ${location}`;
  if (duration) main += ` ${duration}`;
  const extras = [...rest];
  if (primary === 'pain' && /\braat\b|\bnight\b/.test(text)) extras.push('worse at night');
  if (primary === 'pain' && /\bchabane\b|\bchewing\b|\bbiting\b/.test(text)) extras.push('on chewing');
  return [main, ...extras].join('; ');
}
