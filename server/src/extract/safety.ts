// Safety rules shared by the rules path and the LLM path: what needs the doctor's confirmation,
// allergy detection and allergy × prescription alerts. Safety never depends on the LLM.
import type { DentalNote, Prescription, ToothEntry } from '../../../shared/types.ts';
import { drugBaseName, findDrugByName, lookupDrug, type DrugClass } from './drugs.ts';
import { capitalize, numberToWords, soundAlike } from './numbers.ts';
import { KNOWN_WORDS, type Norm } from './normalize.ts';
import { CLAUSE_BREAKS, isDoubtAsk, isNegator } from './negation.ts';
import { positionAsk } from './teeth.ts';

// ---------- teeth ----------

const HIGH_STAKES = new Set(['caries', 'rct_planned', 'extraction_planned', 'crown_planned']);

/**
 * A tooth number inferred from position words must be confirmed when a treatment is planned on it
 * (wrong-site RCT / extraction is the real risk). Charting existing state (filled, missing, crown)
 * does not block saving. Explicit FDI numbers (confidence >= 0.9) never need confirmation.
 */
export function applyToothSafety(note: DentalNote, tooth: string, phrase?: string): void {
  const e = note.teeth[tooth];
  if (!e) return;
  const planned = HIGH_STAKES.has(e.status) || note.plan.some((p) => p.tooth === tooth);
  if (planned && e.confidence < 0.9) {
    e.needsConfirm = true;
    e.ask = positionAsk(tooth, phrase);
  } else if (!(e.needsConfirm && isDoubtAsk(e.ask))) {
    // a "no" or a question is only settled by the doctor's answer
    e.needsConfirm = false;
    delete e.ask;
  }
}

// ---------- prescriptions ----------

export function soundAlikeAsk(rx: Prescription): string | null {
  const m = /^(\d+)\s*(\w*)/.exec(rx.dose ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  const alt = soundAlike(n);
  if (alt === null) return null;
  return `${drugBaseName(rx.drug)} ${rx.dose}. ${capitalize(numberToWords(n))} or ${numberToWords(alt)}?`;
}

/** Asks that only the doctor's answer may clear. */
function isStickyAsk(ask: string | undefined): boolean {
  return isDoubtAsk(ask) || !!ask?.startsWith('You said not to give');
}

export const isNoDoseAsk = (ask: string | undefined): boolean => !!ask && ask.includes(': no dose heard.');

export function isDrugAsk(ask: string | undefined): boolean {
  return !!ask && (ask.startsWith('Did you mean') || ask.startsWith('Drug name:'));
}

/** Set needsConfirm/ask on a prescription touched in this turn. */
export function applyRxSafety(rx: Prescription, opts: { fuzzy?: boolean; unknown?: boolean; doseChanged?: boolean; doseGuess?: boolean }): void {
  if (opts.fuzzy) {
    rx.needsConfirm = true;
    rx.confidence = Math.min(rx.confidence, 0.6);
    rx.ask = `Did you mean ${drugBaseName(rx.drug)}?`;
    return;
  }
  if (opts.unknown) {
    rx.needsConfirm = true;
    rx.confidence = Math.min(rx.confidence, 0.5);
    rx.ask = `Drug name: ${rx.drug}. Correct?`;
    return;
  }
  if (rx.needsConfirm && isDrugAsk(rx.ask)) return; // drug still unconfirmed
  if (rx.needsConfirm && isStickyAsk(rx.ask)) return;
  if (opts.doseGuess && rx.dose) {
    rx.needsConfirm = true;
    rx.confidence = Math.min(rx.confidence, 0.7);
    rx.ask = `${drugBaseName(rx.drug)}: is the dose ${rx.dose}?`;
    return;
  }
  // a tablet or liquid with no strength heard (gels and pastes have none)
  if (!rx.dose && rx.confidence < 1 && (lookupDrug(rx.drug)?.unit ?? 'mg')) {
    rx.needsConfirm = true;
    rx.ask = `${drugBaseName(rx.drug)}: no dose heard. Save it without a dose?`;
    return;
  }
  const sa = soundAlikeAsk(rx);
  if (sa && (opts.doseChanged || rx.confidence < 1)) {
    rx.needsConfirm = true;
    rx.confidence = Math.min(rx.confidence, 0.75);
    rx.ask = sa;
    return;
  }
  if (opts.doseChanged || rx.confidence < 1) {
    rx.needsConfirm = false;
    delete rx.ask;
  }
}

// ---------- allergies ----------

interface Allergen { label: string; terms: string[]; classes: DrugClass[]; ingredients?: string[] }

const ALLERGENS: Allergen[] = [
  { label: 'Penicillin', terms: ['penicillin'], classes: ['penicillin'] },
  { label: 'Sulfa', terms: ['sulfa', 'sulfonamide', 'sulphonamide'], classes: ['sulfonamide'] },
  { label: 'NSAIDs', terms: ['nsaid', 'painkiller'], classes: ['nsaid'] },
  { label: 'Aspirin', terms: ['aspirin', 'ecosprin', 'disprin'], classes: ['nsaid'] },
  { label: 'Iodine', terms: ['iodine'], classes: ['iodine'] },
  { label: 'Latex', terms: ['latex'], classes: [] },
  { label: 'Lignocaine', terms: ['lignocaine', 'lidocaine', 'xylocaine', 'anaesthetic', 'anesthetic', 'anaesthesia', 'anesthesia'], classes: ['local_anaesthetic'] },
  { label: 'Cephalosporins', terms: ['cephalosporin', 'cephalosporins'], classes: ['cephalosporin'] },
  { label: 'Sulfa', terms: ['sulpha'], classes: ['sulfonamide'] },
];

const ALLERGY_TRIGGER = /\b(?:allergy|allergic|reaction|rashes|rash)\b|\bsuit nahi\b/;

export interface AllergyResult {
  allergies: string[];
  /** Allergens the speaker said they do NOT react to. */
  denied: string[];
  /** Allergens named in the line, whether or not it was stated (used for questions). */
  mentioned: string[];
  noneKnown: boolean;
}

const ALLERGY_WORDS = new Set(['allergy', 'allergic', 'reaction', 'rash', 'rashes']);

/** Is the drug at tokens[start, end) named as an allergen ("Augmentin se allergy", "allergic to Augmentin")? */
export function isAllergyMention(tokens: string[], start: number, end: number): boolean {
  for (let k = end; k < Math.min(tokens.length, end + 4); k++) {
    if (CLAUSE_BREAKS.has(tokens[k])) break;
    if (ALLERGY_WORDS.has(tokens[k])) return true;
    if (tokens[k] === 'suit' && tokens.slice(k, k + 3).includes('nahi')) return true;
    if (!['se', 'ki', 'ka', 'ke', 'wali', 'bhi', 'mujhe', 'unko', 'inko', 'aapko', 'patient', 'ko', 'koi'].includes(tokens[k])) break;
  }
  const before = tokens.slice(Math.max(0, start - 3), start).join(' ');
  return /\b(?:allergic|allergy|reaction) (?:to|from|of)(?: the)?$/.test(before);
}

/** Only these may stand between an allergen and the "nahi" / "no" that denies it. */
const DENY_AFTER = new Set(['se', 'ki', 'ka', 'ke', 'ko', 'koi', 'bhi', 'allergy', 'allergic', 'reaction', 'mujhe', 'unko', 'inko', 'patient', 'to', 'tak', 'kabhi', 'abhi', 'bilkul', 'wali', 'any', 'known', 'hui', 'hua', 'hoti', 'hota', 'problem', 'dikkat']);
const DENY_BEFORE = new Set(['known', 'drug', 'allergy', 'allergic', 'to', 'from', 'of', 'any', 'the', 'history', 'reaction', 'am', 'is', 'are', 'or']);

/** Clearly "not allergic to it"? When in doubt the allergy is kept: missing one is the dangerous mistake. */
function allergenDenied(tokens: string[], start: number, end: number, others: number[]): boolean {
  const nextOther = Math.min(tokens.length, ...others.filter((o) => o >= end));
  for (let k = end; k < nextOther; k++) {
    if (tokens[k] === 'nahi') return isNegator(tokens, k) && tokens[k - 1] !== 'suit'; // "suit nahi karta" IS a reaction
    if (!DENY_AFTER.has(tokens[k])) break;
  }
  const prevOther = Math.max(-1, ...others.filter((o) => o < start));
  for (let k = start - 1; k > prevOther; k--) {
    const t = tokens[k];
    if (['no', 'not', 'nil', 'without', 'never'].includes(t) || t === 't') return isNegator(tokens, k);
    if (!DENY_BEFORE.has(t)) break;
  }
  return false;
}

export const talksAboutAllergy = (norm: Norm): boolean => ALLERGY_TRIGGER.test(norm.tokens.filter((t) => t !== ',').join(' '));

/** `answering`: the previous line asked about allergies, so a bare "haan, penicillin se" counts. */
export function extractAllergies(norm: Norm, answering = false): AllergyResult {
  const tokens = norm.tokens;
  const text = tokens.filter((t) => t !== ',').join(' ');
  const none: AllergyResult = { allergies: [], denied: [], mentioned: [], noneKnown: false };
  if (!answering && !ALLERGY_TRIGGER.test(text)) return none;
  const items: Array<{ label: string; start: number; end: number }> = [];
  for (let i = 0; i < tokens.length; i++) {
    const a = ALLERGENS.find((x) => x.terms.includes(tokens[i]));
    if (a) {
      items.push({ label: a.label, start: i, end: i + 1 });
      continue;
    }
    // a drug counts only when it is named as the allergen, not when it is prescribed instead
    const d = tokens[i].length > 3 ? findDrugByName(tokens[i]) : null;
    if (d && !d.fuzzy && (answering || isAllergyMention(tokens, i, i + 1))) items.push({ label: d.display, start: i, end: i + 1 });
  }
  if (!items.length) {
    // "X se allergy", "X ki allergy", "allergic to X", "allergy to X"
    const m = /\b(\w+) (?:se|ki|ka|ke|wali) (?:allergy|reaction)\b/.exec(text) ?? /\b(?:allergic|allergy) (?:to|from|of) (\w+)/.exec(text) ?? /\b(\w+) allergy\b/.exec(text);
    const w = m?.[1];
    if (w && w.length >= 3 && /^[a-z]+$/.test(w) && !KNOWN_WORDS.has(w)) {
      const i = tokens.indexOf(w);
      items.push({ label: capitalize(w), start: i, end: i + 1 });
    }
  }
  if (!items.length) {
    const noneKnown = /\b(?:no|koi|nil|without)(?: known)?(?: drug)? allergy\b.*\bnahi\b|\b(?:no|nil|without)(?: known)?(?: drug)? allergy\b|\ballergy nahi\b|\bnot allergic\b|\ballergic nahi\b/.test(text) && !/\b(?:pata|maloom|yaad|ya) nahi\b/.test(text);
    return { ...none, noneKnown };
  }
  const out: AllergyResult = { allergies: [], denied: [], mentioned: [], noneKnown: false };
  const JOIN = new Set(['aur', 'and', 'ya', 'or', ',']);
  let denied = false;
  for (let n = items.length - 1; n >= 0; n--) {
    const it = items[n];
    const next = items[n + 1];
    const others = items.filter((o) => o !== it).map((o) => o.start);
    // "penicillin aur sulfa se allergy nahi hai": joined names share one verdict
    const joined = !!next && next.start > it.end && tokens.slice(it.end, next.start).every((t) => JOIN.has(t));
    denied = (joined && denied) || allergenDenied(tokens, it.start, it.end, others);
    out.mentioned.push(it.label);
    (denied ? out.denied : out.allergies).push(it.label);
  }
  // said both ways in one line ("allergy nahi hai… haan hai"): keep it as an allergy
  out.allergies = [...new Set(out.allergies)];
  out.denied = [...new Set(out.denied)].filter((x) => !out.allergies.includes(x));
  out.mentioned = [...new Set(out.mentioned)];
  return out;
}

function allergenProfile(label: string): { classes: Set<string>; ingredients: Set<string> } {
  const low = label.toLowerCase();
  const a = ALLERGENS.find((x) => x.label.toLowerCase() === low || x.terms.includes(low));
  if (a) return { classes: new Set(a.classes), ingredients: new Set(a.ingredients ?? []) };
  const d = lookupDrug(label) ?? findDrugByName(label)?.entry ?? null;
  if (d) {
    // a specific penicillin or NSAID allergy flags the whole class
    const classes = d.classes.filter((c) => c === 'penicillin' || c === 'nsaid' || c === 'sulfonamide');
    return { classes: new Set(classes), ingredients: new Set(d.ingredients) };
  }
  return { classes: new Set(), ingredients: new Set([low]) };
}

/** Allergy × prescription conflicts, e.g. "Penicillin allergy: Augmentin prescribed". */
export function computeAlerts(note: DentalNote): string[] {
  const out: string[] = [];
  for (const allergy of note.allergies) {
    const prof = allergenProfile(allergy);
    for (const rx of note.prescriptions) {
      const d = lookupDrug(rx.drug) ?? findDrugByName(rx.drug)?.entry ?? null;
      if (!d) continue;
      const classHit = d.classes.some((c) => prof.classes.has(c));
      const ingHit = d.ingredients.some((g) => prof.ingredients.has(g));
      if (classHit || ingHit) out.push(`${allergy} allergy: ${rx.drug} prescribed`);
      else if (prof.classes.has('penicillin') && d.classes.includes('cephalosporin')) {
        out.push(`${allergy} allergy: ${rx.drug} prescribed (cross-reactivity risk)`);
      }
    }
  }
  return [...new Set(out)];
}

export function confirmTooth(e: ToothEntry): void {
  e.needsConfirm = false;
  e.confidence = 1;
  delete e.ask;
}
