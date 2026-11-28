// Safety rules shared by the rules path and the LLM path: what needs the doctor's confirmation,
// allergy detection and allergy × prescription alerts. Safety never depends on the LLM.
import type { DentalNote, Prescription, ToothEntry } from '../../../shared/types.ts';
import { drugBaseName, findDrugByName, lookupDrug, type DrugClass } from './drugs.ts';
import { capitalize, numberToWords, soundAlike } from './numbers.ts';
import { KNOWN_WORDS, type Norm } from './normalize.ts';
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
  } else {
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

export function isDrugAsk(ask: string | undefined): boolean {
  return !!ask && (ask.startsWith('Did you mean') || ask.startsWith('Drug name:'));
}

/** Set needsConfirm/ask on a prescription touched in this turn. */
export function applyRxSafety(rx: Prescription, opts: { fuzzy?: boolean; unknown?: boolean; doseChanged?: boolean }): void {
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

export interface AllergyResult { allergies: string[]; noneKnown: boolean }

export function extractAllergies(norm: Norm): AllergyResult {
  const toks = norm.tokens.filter((t) => t !== ',');
  const text = toks.join(' ');
  if (!ALLERGY_TRIGGER.test(text)) return { allergies: [], noneKnown: false };
  if (/\b(?:no|koi|nil|without)(?: known)?(?: drug)? (?:allergy|allergies)\b|\ballergy nahi\b|\bnot allergic\b|\ballergic nahi\b/.test(text)) {
    return { allergies: [], noneKnown: true };
  }
  const found: string[] = [];
  for (const a of ALLERGENS) if (a.terms.some((t) => toks.includes(t))) found.push(a.label);
  // drug names ("allergic to Augmentin" → Augmentin)
  for (let i = 0; i < toks.length; i++) {
    if (ALLERGENS.some((a) => a.terms.includes(toks[i]))) continue;
    const d = findDrugByName(toks[i]);
    if (d && !d.fuzzy && toks[i].length > 3) found.push(d.display);
  }
  if (!found.length) {
    // "X se allergy", "X ki allergy", "allergic to X", "allergy to X"
    const m = /\b(\w+) (?:se|ki|ka|ke|wali) (?:allergy|reaction)\b/.exec(text) ?? /\b(?:allergic|allergy) (?:to|from|of) (\w+)/.exec(text) ?? /\b(\w+) allergy\b/.exec(text);
    const w = m?.[1];
    if (w && w.length >= 3 && /^[a-z]+$/.test(w) && !KNOWN_WORDS.has(w)) found.push(capitalize(w));
  }
  return { allergies: [...new Set(found)], noneKnown: false };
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
