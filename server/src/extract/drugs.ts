// Drug lexicon for Indian dental practice: brand → generic, drug class, default unit.
// Matching: exact name (1–3 tokens) → confident; edit distance on a phonetic key → needsConfirm.
import { KNOWN_WORDS, addKnownWords } from './normalize.ts';

export type DrugClass =
  | 'penicillin' | 'cephalosporin' | 'macrolide' | 'nitroimidazole' | 'lincosamide' | 'tetracycline'
  | 'fluoroquinolone' | 'sulfonamide' | 'nsaid' | 'analgesic' | 'opioid' | 'ppi' | 'antiseptic' | 'iodine'
  | 'local_anaesthetic' | 'steroid' | 'desensitizer' | 'vitamin' | 'enzyme' | 'antifungal';

export interface DrugEntry {
  key: string;
  generic: string;
  /** Spoken names, brand and generic. The first is the default display name. */
  names: string[];
  classes: DrugClass[];
  ingredients: string[];
  unit: 'mg' | 'ml' | '';
  /** Usual form word, appended when spoken ("Hexidine mouthwash"). */
  form?: string;
}

export const DRUGS: DrugEntry[] = [
  { key: 'amoxicillin', generic: 'Amoxicillin', names: ['Amoxicillin', 'Amoxycillin', 'Amox', 'Mox', 'Novamox', 'Amoxil'], classes: ['penicillin'], ingredients: ['amoxicillin'], unit: 'mg' },
  { key: 'amoxiclav', generic: 'Amoxicillin + Clavulanic acid', names: ['Augmentin', 'Amoxyclav', 'Amoxiclav', 'Clavam', 'Moxclav', 'Moxikind CV', 'Megaclav'], classes: ['penicillin'], ingredients: ['amoxicillin', 'clavulanate'], unit: 'mg' },
  { key: 'ampicillin', generic: 'Ampicillin', names: ['Ampicillin', 'Ampilox', 'Roscillin'], classes: ['penicillin'], ingredients: ['ampicillin'], unit: 'mg' },
  { key: 'azithromycin', generic: 'Azithromycin', names: ['Azithromycin', 'Azithral', 'Azee', 'Zithromax', 'Aziwok'], classes: ['macrolide'], ingredients: ['azithromycin'], unit: 'mg' },
  { key: 'metronidazole', generic: 'Metronidazole', names: ['Metronidazole', 'Metrogyl', 'Flagyl', 'Metron'], classes: ['nitroimidazole'], ingredients: ['metronidazole'], unit: 'mg' },
  { key: 'tinidazole', generic: 'Tinidazole', names: ['Tinidazole', 'Tiniba'], classes: ['nitroimidazole'], ingredients: ['tinidazole'], unit: 'mg' },
  { key: 'clindamycin', generic: 'Clindamycin', names: ['Clindamycin', 'Dalacin C', 'Clindac'], classes: ['lincosamide'], ingredients: ['clindamycin'], unit: 'mg' },
  { key: 'doxycycline', generic: 'Doxycycline', names: ['Doxycycline', 'Doxy 1', 'Doxt', 'Doxy'], classes: ['tetracycline'], ingredients: ['doxycycline'], unit: 'mg' },
  { key: 'cefixime', generic: 'Cefixime', names: ['Cefixime', 'Taxim O', 'Zifi', 'Cefix'], classes: ['cephalosporin'], ingredients: ['cefixime'], unit: 'mg' },
  { key: 'cephalexin', generic: 'Cephalexin', names: ['Cephalexin', 'Cefalexin', 'Phexin', 'Sporidex'], classes: ['cephalosporin'], ingredients: ['cephalexin'], unit: 'mg' },
  { key: 'ciprofloxacin', generic: 'Ciprofloxacin', names: ['Ciprofloxacin', 'Ciplox', 'Cipro'], classes: ['fluoroquinolone'], ingredients: ['ciprofloxacin'], unit: 'mg' },
  { key: 'cotrimoxazole', generic: 'Co-trimoxazole', names: ['Septran', 'Bactrim', 'Cotrimoxazole', 'Co trimoxazole'], classes: ['sulfonamide'], ingredients: ['sulfamethoxazole', 'trimethoprim'], unit: 'mg' },
  { key: 'aceclofenac', generic: 'Aceclofenac', names: ['Aceclofenac', 'Zerodol', 'Hifenac', 'Acenac'], classes: ['nsaid'], ingredients: ['aceclofenac'], unit: 'mg' },
  { key: 'aceclofenac_pcm', generic: 'Aceclofenac + Paracetamol', names: ['Zerodol P', 'Hifenac P'], classes: ['nsaid'], ingredients: ['aceclofenac', 'paracetamol'], unit: 'mg' },
  { key: 'aceclofenac_sp', generic: 'Aceclofenac + Paracetamol + Serratiopeptidase', names: ['Zerodol SP', 'Hifenac SP'], classes: ['nsaid', 'enzyme'], ingredients: ['aceclofenac', 'paracetamol', 'serratiopeptidase'], unit: 'mg' },
  { key: 'ibuprofen', generic: 'Ibuprofen', names: ['Ibuprofen', 'Brufen', 'Ibugesic'], classes: ['nsaid'], ingredients: ['ibuprofen'], unit: 'mg' },
  { key: 'combiflam', generic: 'Ibuprofen + Paracetamol', names: ['Combiflam'], classes: ['nsaid'], ingredients: ['ibuprofen', 'paracetamol'], unit: 'mg' },
  { key: 'paracetamol', generic: 'Paracetamol', names: ['Paracetamol', 'Dolo', 'Calpol', 'Crocin', 'PCM', 'Acetaminophen'], classes: ['analgesic'], ingredients: ['paracetamol'], unit: 'mg' },
  { key: 'ketorolac', generic: 'Ketorolac', names: ['Ketorolac', 'Ketorol DT', 'Ketorol', 'Toradol'], classes: ['nsaid'], ingredients: ['ketorolac'], unit: 'mg' },
  { key: 'diclofenac', generic: 'Diclofenac', names: ['Diclofenac', 'Voveran', 'Voltaren', 'Dynapar', 'Diclo'], classes: ['nsaid'], ingredients: ['diclofenac'], unit: 'mg' },
  { key: 'enzoflam', generic: 'Diclofenac + Paracetamol + Serratiopeptidase', names: ['Enzoflam'], classes: ['nsaid', 'enzyme'], ingredients: ['diclofenac', 'paracetamol', 'serratiopeptidase'], unit: 'mg' },
  { key: 'nimesulide', generic: 'Nimesulide', names: ['Nimesulide', 'Nise', 'Nimulid'], classes: ['nsaid'], ingredients: ['nimesulide'], unit: 'mg' },
  { key: 'mefenamic', generic: 'Mefenamic acid', names: ['Meftal Spas', 'Meftal', 'Mefenamic acid'], classes: ['nsaid'], ingredients: ['mefenamic acid'], unit: 'mg' },
  { key: 'etoricoxib', generic: 'Etoricoxib', names: ['Etoricoxib', 'Etoshine', 'Nucoxia'], classes: ['nsaid'], ingredients: ['etoricoxib'], unit: 'mg' },
  { key: 'aspirin', generic: 'Aspirin', names: ['Aspirin', 'Ecosprin', 'Disprin'], classes: ['nsaid'], ingredients: ['aspirin'], unit: 'mg' },
  { key: 'tramadol', generic: 'Tramadol', names: ['Tramadol', 'Ultracet', 'Tramazac'], classes: ['opioid'], ingredients: ['tramadol'], unit: 'mg' },
  { key: 'pantoprazole', generic: 'Pantoprazole', names: ['Pantoprazole', 'Pan D', 'Pan', 'Pantocid'], classes: ['ppi'], ingredients: ['pantoprazole'], unit: 'mg' },
  { key: 'rabeprazole', generic: 'Rabeprazole', names: ['Rabeprazole', 'Rablet', 'Razo', 'Rabekind'], classes: ['ppi'], ingredients: ['rabeprazole'], unit: 'mg' },
  { key: 'omeprazole', generic: 'Omeprazole', names: ['Omeprazole', 'Omez'], classes: ['ppi'], ingredients: ['omeprazole'], unit: 'mg' },
  { key: 'chlorhexidine', generic: 'Chlorhexidine', names: ['Hexidine', 'Chlorhexidine', 'Rexidine', 'Clohex'], classes: ['antiseptic'], ingredients: ['chlorhexidine'], unit: 'ml', form: 'mouthwash' },
  { key: 'povidone', generic: 'Povidone-iodine', names: ['Betadine', 'Povidone iodine'], classes: ['iodine'], ingredients: ['povidone iodine'], unit: 'ml', form: 'gargle' },
  { key: 'benzocaine', generic: 'Benzocaine / Lignocaine gel', names: ['Mucopain', 'Dologel', 'Anabel', 'Zytee'], classes: ['local_anaesthetic'], ingredients: ['benzocaine', 'lignocaine'], unit: '', form: 'gel' },
  { key: 'triamcinolone', generic: 'Triamcinolone oral paste', names: ['Kenacort', 'Triamcinolone'], classes: ['steroid'], ingredients: ['triamcinolone'], unit: '', form: 'paste' },
  { key: 'desensitizer', generic: 'Potassium nitrate toothpaste', names: ['Sensodyne', 'Senquel', 'Thermoseal'], classes: ['desensitizer'], ingredients: ['potassium nitrate'], unit: '', form: 'toothpaste' },
  { key: 'bcomplex', generic: 'Vitamin B complex', names: ['Becosules', 'B complex'], classes: ['vitamin'], ingredients: ['vitamin b complex'], unit: '' },
  { key: 'chymoral', generic: 'Trypsin + Chymotrypsin', names: ['Chymoral Forte', 'Chymoral'], classes: ['enzyme'], ingredients: ['trypsin', 'chymotrypsin'], unit: '' },
  { key: 'serratiopeptidase', generic: 'Serratiopeptidase', names: ['Serratiopeptidase', 'Serrapeptase'], classes: ['enzyme'], ingredients: ['serratiopeptidase'], unit: 'mg' },
  { key: 'fluconazole', generic: 'Fluconazole', names: ['Fluconazole', 'Forcan'], classes: ['antifungal'], ingredients: ['fluconazole'], unit: 'mg' },
  { key: 'clotrimazole', generic: 'Clotrimazole', names: ['Clotrimazole', 'Candid'], classes: ['antifungal'], ingredients: ['clotrimazole'], unit: '', form: 'mouth paint' },
];

export const FORM_WORDS = new Set(['mouthwash', 'gel', 'syrup', 'paste', 'toothpaste', 'gargle', 'drops', 'ointment', 'cream', 'tablet', 'capsule']);

/** Lowercase tokens for a drug name, matching normalize() output ("Zerodol-SP" → ["zerodol","sp"]). */
export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

interface NameIndexEntry { tokens: string[]; display: string; entry: DrugEntry; phon: string }
const NAME_INDEX: NameIndexEntry[] = [];
for (const entry of DRUGS) {
  for (const display of entry.names) {
    const tokens = nameTokens(display);
    NAME_INDEX.push({ tokens, display, entry, phon: phonetic(tokens.join('')) });
  }
}
NAME_INDEX.sort((a, b) => b.tokens.length - a.tokens.length);

// Drug name tokens are vocabulary too (so the fuzzy matcher never treats them as typos of each other).
const DRUG_TOKENS = new Set<string>();
for (const n of NAME_INDEX) for (const t of n.tokens) if (t.length > 2) DRUG_TOKENS.add(t);

/** Phonetic key for fuzzy matching: x→ks, ph→f, z→j, doubled letters collapsed, final e dropped. */
export function phonetic(s: string): string {
  let p = s.toLowerCase().replace(/[^a-z]/g, '');
  p = p.replace(/ch/g, 'C').replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/q/g, 'k').replace(/ck/g, 'k');
  p = p.replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/C/g, 'ch');
  p = p.replace(/th/g, 't').replace(/dh/g, 'd').replace(/bh/g, 'b').replace(/kh/g, 'k').replace(/gh/g, 'g');
  p = p.replace(/z/g, 'j').replace(/w/g, 'v').replace(/y/g, 'i');
  p = p.replace(/ee|ea|ie/g, 'i').replace(/oo|ou/g, 'u').replace(/au/g, 'o');
  p = p.replace(/(.)\1+/g, '$1');
  p = p.replace(/e$/, '');
  return p;
}

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

export interface DrugMatch {
  entry: DrugEntry;
  /** Display name of the matched brand/generic ("Augmentin"). */
  display: string;
  fuzzy: boolean;
  /** Token span in the input. */
  start: number;
  end: number;
  /** What was actually heard. */
  heard: string;
}

/** Exact match of a drug name starting at token i. */
export function matchDrugExact(tokens: string[], i: number): DrugMatch | null {
  for (const n of NAME_INDEX) {
    if (i + n.tokens.length > tokens.length) continue;
    let ok = true;
    for (let j = 0; j < n.tokens.length; j++) {
      if (tokens[i + j] !== n.tokens[j]) { ok = false; break; }
    }
    if (ok) {
      return { entry: n.entry, display: n.display, fuzzy: false, start: i, end: i + n.tokens.length, heard: n.tokens.join(' ') };
    }
  }
  return null;
}

/**
 * Fuzzy match of a single token. Returns a match only for unknown words of length >= 5
 * whose phonetic key is within edit distance 1 (2 for long names) of a drug name.
 * Transliterated Devanagari tokens with an identical phonetic key count as exact.
 */
export function matchDrugFuzzy(token: string, i: number, translit: Set<string>): DrugMatch | null {
  if (!/^[a-z]+$/.test(token) || token.length < 5) return null;
  const isTranslit = translit.has(token);
  if (!isTranslit && (KNOWN_WORDS.has(token) || DRUG_TOKENS.has(token))) return null;
  const p = phonetic(token);
  if (p.length < 4) return null;
  let best: { n: NameIndexEntry; d: number } | null = null;
  for (const n of NAME_INDEX) {
    if (n.phon.length < 4) continue;
    const max = n.phon.length >= 8 ? 2 : 1;
    if (Math.abs(n.phon.length - p.length) > max) continue;
    const d = editDistance(p, n.phon);
    if (d <= max && (!best || d < best.d)) best = { n, d };
  }
  if (!best) return null;
  const fuzzy = !(isTranslit && best.d === 0);
  return { entry: best.n.entry, display: best.n.display, fuzzy, start: i, end: i + 1, heard: token };
}

/** Find a drug by a spoken or written name (exact first, then fuzzy). Used by commands and the LLM path. */
export function findDrugByName(name: string): DrugMatch | null {
  const toks = nameTokens(name);
  if (!toks.length) return null;
  const exact = matchDrugExact(toks, 0);
  if (exact && exact.end === toks.length) return exact;
  if (exact) return exact;
  for (let i = 0; i < toks.length; i++) {
    const f = matchDrugFuzzy(toks[i], i, new Set());
    if (f) return f;
  }
  return null;
}

/** Lexicon entry for a prescription's drug label ("Hexidine mouthwash" → chlorhexidine). */
export function lookupDrug(label: string): DrugEntry | null {
  const toks = nameTokens(label);
  for (let i = 0; i < toks.length; i++) {
    const m = matchDrugExact(toks, i);
    if (m) return m.entry;
  }
  return null;
}

/** Drug base name without the form word ("Hexidine mouthwash" → "Hexidine"). */
export function drugBaseName(label: string): string {
  const toks = label.split(/\s+/);
  while (toks.length > 1 && FORM_WORDS.has(toks[toks.length - 1].toLowerCase())) toks.pop();
  return toks.join(' ');
}

addKnownWords(FORM_WORDS);
