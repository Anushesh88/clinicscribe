// Prescription parsing: drug (exact or fuzzy), dose, frequency, duration, self-corrections.
import { FORM_WORDS, matchDrugExact, matchDrugFuzzy, type DrugMatch } from './drugs.ts';
import { CORRECTION_MARKERS, addKnownWords, isNumberToken, type Norm } from './normalize.ts';

export interface RxAttrs {
  dose?: string;
  doseValue?: number;
  doseUnit?: string;
  frequency?: string;
  duration?: string;
  /** Value replaced by a self-correction inside the segment. */
  previous?: string;
  /** Dose read from a bare small number before "din mein …": must be confirmed. */
  doseGuess?: boolean;
}

export interface RxHit extends RxAttrs {
  match: DrugMatch;
  /** Display label, e.g. "Hexidine mouthwash". */
  drug: string;
  start: number;
  end: number;
}

const DOSE_UNITS = new Set(['mg', 'ml', 'g', 'mcg']);
const COUNT_UNITS = new Set(['tablet', 'goli', 'capsule']);
const TIME_UNITS = new Set(['din', 'days', 'day', 'baar', 'times', 'time', 'hafte', 'week', 'weeks', 'mahine', 'month', 'months', 'ghante', 'hours', 'hour', 'saal', 'years']);
const FREQ_HINTS = new Set(['baar', 'bd', 'bid', 'od', 'tds', 'tid', 'qid', 'qds', 'sos', 'hs', 'daily', 'twice', 'once', 'thrice', 'subah', 'shaam', 'raat', 'din', 'days', 'mg', 'ml', 'tablet', 'capsule', 'goli', 'roz']);

addKnownWords(['bd', 'bid', 'od', 'tds', 'tid', 'qid', 'qds', 'sos', 'hs', 'twice', 'thrice', 'once']);

function hasNumericContext(tokens: string[], from: number, span = 3): boolean {
  for (let k = from; k < Math.min(tokens.length, from + span); k++) {
    const t = tokens[k];
    if (isNumberToken(t) || /^\d-\d-\d$/.test(t) || FREQ_HINTS.has(t) || FORM_WORDS.has(t)) return true;
  }
  return false;
}

/** All drug mentions in the segment, in order. */
export function findDrugs(norm: Norm): DrugMatch[] {
  const tokens = norm.tokens;
  const out: DrugMatch[] = [];
  let i = 0;
  while (i < tokens.length) {
    const exact = matchDrugExact(tokens, i);
    if (exact) {
      const short = exact.heard.replace(/\s/g, '').length <= 3;
      if (!short || hasNumericContext(tokens, exact.end)) {
        out.push(exact);
        i = exact.end;
        continue;
      }
    } else {
      const fuzzy = matchDrugFuzzy(tokens[i], i, norm.translit);
      if (fuzzy && (hasNumericContext(tokens, i + 1) || (fuzzy.fuzzy === false))) {
        out.push(fuzzy);
        i = fuzzy.end;
        continue;
      }
    }
    i++;
  }
  return out;
}

function hasMarkerBetween(tokens: string[], a: number, b: number): boolean {
  for (let k = a; k < b; k++) {
    if (CORRECTION_MARKERS.has(tokens[k])) return true;
    if (tokens[k] === 'i' && tokens[k + 1] === 'mean') return true;
  }
  return false;
}

interface Found { value: string; idx: number; num?: number; unit?: string }

function pick(list: Found[], tokens: string[]): { chosen?: Found; previous?: Found } {
  if (!list.length) return {};
  if (list.length === 1) return { chosen: list[0] };
  const first = list[0];
  const last = list[list.length - 1];
  if (hasMarkerBetween(tokens, first.idx, last.idx) && first.value !== last.value) return { chosen: last, previous: first };
  return { chosen: first };
}

const FREQ_PATTERNS: Array<[RegExp, (m: RegExpExecArray) => string]> = [
  [/\b(\d)-(\d)-(\d)\b/g, (m) => `${m[1]}-${m[2]}-${m[3]}`],
  [/\bsubah (?:aur )?dopahar (?:aur )?shaam\b/g, () => 'Three times daily'],
  [/\b(?:tds|tid|thrice)\b/g, () => 'Three times daily'],
  [/\b3 (?:baar|times)\b/g, () => 'Three times daily'],
  [/\b(?:qid|qds)\b/g, () => 'Four times daily'],
  [/\b4 (?:baar|times)\b/g, () => 'Four times daily'],
  [/\b(?:bd|bid|twice)\b/g, () => 'Twice daily'],
  [/\b2 (?:baar|times)\b/g, () => 'Twice daily'],
  [/\bsubah (?:aur )?shaam\b/g, () => 'Twice daily'],
  [/\bmorning (?:and )?evening\b/g, () => 'Twice daily'],
  [/\b(?:od|once)\b/g, () => 'Once daily'],
  [/\b1 (?:baar|time|times)\b/g, () => 'Once daily'],
  [/\b(?:har|every) (\d+) (?:ghante|hours?)\b/g, (m) => `Every ${m[1]} hours`],
  [/\b(?:hs|bedtime)\b|\braat (?:ko|mein)\b|\bat night\b|\bsone se pehle\b/g, () => 'Once daily at night'],
  [/\bsos\b|\b(?:when|as|if) (?:needed|required)\b|\bdard (?:hone|ho) (?:par|pe|to)\b|\bzarurat\b|\bjarurat\b/g, () => 'SOS (when needed)'],
];

/** Parse dose / frequency / duration from tokens[from..to). attrStart = first token right after the drug name. */
export function parseRxAttrs(tokens: string[], from: number, to: number, defaultUnit: string, attrStart: number | null): RxAttrs {
  const out: RxAttrs = {};
  // ---- dose
  const doses: Found[] = [];
  for (let k = from; k < to; k++) {
    const t = tokens[k];
    if (!isNumberToken(t)) continue;
    const next = tokens[k + 1];
    const num = Number(t);
    if (next !== undefined && DOSE_UNITS.has(next)) {
      doses.push({ value: `${t} ${next}`, idx: k, num, unit: next });
      continue;
    }
    // "Augmentin 625 din mein do baar": "din mein" means "per day", so 625 is the dose, not 625 days.
    // Speech recognition drops the comma that would separate them.
    const perDay = (next === 'din' || next === 'day') && (tokens[k + 2] === 'mein' || tokens[k + 2] === 'me') && k === attrStart;
    const bigCount = num >= 100 && k === attrStart && next !== undefined && (TIME_UNITS.has(next) || COUNT_UNITS.has(next));
    if ((perDay || bigCount) && defaultUnit) {
      doses.push({ value: `${t} ${defaultUnit}`, idx: k, num, unit: defaultUnit });
      if (num < 50) out.doseGuess = true;
      continue;
    }
    if (next !== undefined && (TIME_UNITS.has(next) || COUNT_UNITS.has(next))) continue;
    const prev = tokens[k - 1];
    const afterMarker = prev !== undefined && (CORRECTION_MARKERS.has(prev) || (prev === ',' && CORRECTION_MARKERS.has(tokens[k - 2] ?? '')));
    if ((k === attrStart || afterMarker || prev === 'dose') && defaultUnit) {
      doses.push({ value: `${t} ${defaultUnit}`, idx: k, num, unit: defaultUnit });
    }
  }
  const d = pick(doses, tokens);
  if (d.chosen) {
    out.dose = d.chosen.value;
    out.doseValue = d.chosen.num;
    out.doseUnit = d.chosen.unit;
    if (d.previous) out.previous = d.previous.value;
  } else {
    // "ek goli" / "1 tablet" when no strength was said
    for (let k = from; k < to; k++) {
      if (isNumberToken(tokens[k]) && COUNT_UNITS.has(tokens[k + 1] ?? '')) {
        const n = Number(tokens[k]);
        out.dose = `${tokens[k]} ${tokens[k + 1] === 'capsule' ? 'capsule' : 'tablet'}${n > 1 ? 's' : ''}`;
        out.doseValue = n;
        out.doseUnit = 'tablet';
        break;
      }
    }
  }
  // ---- frequency (regex over the span with token offsets)
  const spanTokens = tokens.slice(from, to);
  const spanText = spanTokens.join(' ');
  const tokenAt = (charIdx: number) => spanText.slice(0, charIdx).split(' ').length - 1 + from;
  const freqs: Found[] = [];
  const seen = new Set<number>();
  for (const [re, fmt] of FREQ_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(spanText))) {
      const idx = tokenAt(m.index);
      if (seen.has(idx)) continue;
      seen.add(idx);
      freqs.push({ value: fmt(m), idx });
    }
  }
  freqs.sort((a, b) => a.idx - b.idx);
  // drop "subah shaam" inside "subah dopahar shaam" etc.: keep earliest per region
  const f = pick(freqs, tokens);
  if (f.chosen) {
    out.frequency = f.chosen.value;
    if (f.previous && !out.previous) out.previous = f.previous.value;
  } else if (/\b(?:daily|roz)\b/.test(spanText)) {
    out.frequency = 'Once daily';
  }
  if (out.frequency) {
    if (/\b(?:khane|khana khane) (?:ke )?baad\b|\bafter (?:food|meals?|eating)\b/.test(spanText)) out.frequency += ', after food';
    else if (/\bkhane se pehle\b|\bbefore (?:food|meals?)\b|\bkhali pet\b|\bempty stomach\b/.test(spanText)) out.frequency += ', before food';
  }
  // ---- duration
  const durs: Found[] = [];
  const durRe = /\b(\d+) (din|days|day|hafte|weeks|week|mahine|months|month)\b(?! (?:mein|baad|later|after|se|pehle)\b)/g;
  let m: RegExpExecArray | null;
  while ((m = durRe.exec(spanText))) {
    const n = Number(m[1]);
    if (n >= 100 && tokenAt(m.index) === attrStart) continue; // "625 din" right after the drug is the strength
    const unit = /din|day/.test(m[2]) ? 'day' : /hafte|week/.test(m[2]) ? 'week' : 'month';
    durs.push({ value: `${n} ${unit}${n === 1 ? '' : 's'}`, idx: tokenAt(m.index) });
  }
  if (!durs.length) {
    const aw = /\b(?:for )?a week\b/.exec(spanText);
    if (aw) durs.push({ value: '1 week', idx: tokenAt(aw.index) });
  }
  const du = pick(durs, tokens);
  if (du.chosen) {
    out.duration = du.chosen.value;
    if (du.previous && !out.previous) out.previous = du.previous.value;
  }
  return out;
}

/** Prescriptions in a doctor segment, plus attributes said without a drug name (applied to the last Rx). */
export function findPrescriptions(norm: Norm): { hits: RxHit[]; orphan: RxAttrs | null } {
  const tokens = norm.tokens;
  const drugs = findDrugs(norm);
  const hits: RxHit[] = [];
  for (let n = 0; n < drugs.length; n++) {
    const dm = drugs[n];
    const spanEnd = n + 1 < drugs.length ? drugs[n + 1].start : tokens.length;
    let attrStart = dm.end;
    let form: string | undefined;
    if (attrStart < spanEnd && FORM_WORDS.has(tokens[attrStart])) {
      form = tokens[attrStart];
      attrStart++;
    }
    if (!form && dm.entry.form && tokens.slice(dm.end, Math.min(spanEnd, dm.end + 3)).includes(dm.entry.form)) form = dm.entry.form;
    const attrs = parseRxAttrs(tokens, dm.end, spanEnd, dm.entry.unit, attrStart < spanEnd ? attrStart : null);
    const showForm = form && form !== 'tablet' && form !== 'capsule' && !dm.display.toLowerCase().includes(form);
    hits.push({ ...attrs, match: dm, drug: showForm ? `${dm.display} ${form}` : dm.display, start: dm.start, end: spanEnd });
  }
  let orphan: RxAttrs | null = null;
  if (!drugs.length) {
    const a = parseRxAttrs(tokens, 0, tokens.length, '', null);
    if (a.frequency || a.duration || (a.dose && a.doseUnit && DOSE_UNITS.has(a.doseUnit))) orphan = a;
  }
  return { hits, orphan };
}
