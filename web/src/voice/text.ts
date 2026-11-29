// Pure text helpers for the voice parsers. No DOM or React: this module runs under Node's type
// stripping in voice.test.ts, so keep to erasable TypeScript and `.ts` relative imports.

/** Converts Devanagari (०-९) and Tamil (௦-௯) digits to ASCII digits. */
export function asciiDigits(text: string): string {
  return text.replace(/[०-९௦-௯]/g, (d) => {
    const c = d.charCodeAt(0);
    return String(c >= 0x0be6 ? c - 0x0be6 : c - 0x0966);
  });
}

/**
 * Comparison key: NFC, lower case, ASCII digits, zero-width characters removed, nukta dropped
 * (ज़ = ज), chandrabindu folded into anusvara (हाँ = हां), punctuation and symbols turned into
 * spaces, single spaces, trimmed. Combining vowel signs are kept.
 */
export function fold(text: string): string {
  return asciiDigits(text.normalize('NFC'))
    .toLowerCase()
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/़/g, '')
    .replace(/ँ/g, 'ं')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Folded words. */
export function words(text: string): string[] {
  const f = fold(text);
  return f ? f.split(' ') : [];
}

/** A Set of folded keys, so lists can be written in natural spelling. */
export function keySet(list: readonly string[]): Set<string> {
  return new Set(list.map(fold).filter(Boolean));
}

const EDGE_PUNCT = /^[\s.,!?;:।॥…"'“”‘’\-–—]+|[\s.,!?;:।॥…"'“”‘’\-–—]+$/gu;

/** Trims whitespace and sentence punctuation from both ends ("mark 46 missing." -> "mark 46 missing"). */
export function trimEdgePunct(text: string): string {
  return text.replace(EDGE_PUNCT, '');
}

/** Latin words get Title Case ("ramesh" -> "Ramesh", "d'souza" -> "D'Souza"); other scripts are kept. */
export function titleCaseWord(word: string): string {
  if (!/[A-Za-z]/.test(word)) return word;
  return word.toLowerCase().replace(/(^|['’])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

// ---------- numbers ----------

const EN_SMALL = new Map<string, number>([
  ['zero', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6],
  ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10], ['eleven', 11], ['twelve', 12],
  ['thirteen', 13], ['fourteen', 14], ['fifteen', 15], ['sixteen', 16], ['seventeen', 17],
  ['eighteen', 18], ['nineteen', 19],
]);

const EN_TENS = new Map<string, number>([
  ['twenty', 20], ['thirty', 30], ['forty', 40], ['fourty', 40], ['fifty', 50],
  ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90],
]);

/** [value, next index] for a number below 100 starting at ws[i]. */
function below100(ws: string[], i: number): [number, number] | null {
  const w = ws[i];
  if (w === undefined) return null;
  const small = EN_SMALL.get(w);
  if (small !== undefined) return [small, i + 1];
  const tens = EN_TENS.get(w);
  if (tens === undefined) return null;
  const unit = ws[i + 1] === undefined ? undefined : EN_SMALL.get(ws[i + 1]);
  if (unit !== undefined && unit > 0 && unit < 10) return [tens + unit, i + 2];
  return [tens, i + 1];
}

/** English number words, 0..999, every word consumed: "forty two", "one hundred and five". */
export function parseEnglishNumber(ws: string[]): number | null {
  if (ws.length === 0) return null;
  let i = 0;
  let value: number;
  if (ws[0] === 'hundred' || (ws[0] === 'a' && ws[1] === 'hundred')) {
    value = 100;
    i = ws[0] === 'a' ? 2 : 1;
  } else {
    const r = below100(ws, 0);
    if (!r) return null;
    [value, i] = r;
    if (ws[i] !== 'hundred') return i === ws.length ? value : null;
    if (value < 1 || value > 9) return null;
    value *= 100;
    i += 1;
  }
  if (ws[i] === 'and') i += 1;
  if (i === ws.length) return value;
  const rest = below100(ws, i);
  if (!rest || rest[1] !== ws.length) return null;
  return value + rest[0];
}

// Hindi number words 1..100 in Devanagari (index = value; variants separated by "/").
const HI_DEVA: string[] = [
  '',
  'एक', 'दो', 'तीन', 'चार', 'पाँच/पांच', 'छह/छः/छे/छै', 'सात', 'आठ', 'नौ', 'दस',
  'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह/पन्द्रह', 'सोलह', 'सत्रह', 'अठारह/अट्ठारह', 'उन्नीस', 'बीस',
  'इक्कीस', 'बाईस/बाइस', 'तेईस/तेइस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस/सत्ताइस', 'अट्ठाईस/अठाईस', 'उनतीस/उन्तीस', 'तीस',
  'इकतीस/इकत्तीस', 'बत्तीस', 'तैंतीस/तेतीस/तेंतीस', 'चौंतीस/चौतीस', 'पैंतीस/पेंतीस', 'छत्तीस', 'सैंतीस/सेंतीस', 'अड़तीस', 'उनतालीस/उन्तालीस', 'चालीस',
  'इकतालीस', 'बयालीस/बियालीस', 'तैंतालीस/तेंतालीस', 'चवालीस/चौवालीस', 'पैंतालीस/पेंतालीस', 'छियालीस/छयालीस', 'सैंतालीस/सेंतालीस', 'अड़तालीस', 'उनचास/उन्चास', 'पचास',
  'इक्यावन', 'बावन', 'तिरपन/तिरेपन', 'चौवन/चौव्वन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन/अठावन', 'उनसठ', 'साठ',
  'इकसठ', 'बासठ', 'तिरसठ/तिरेसठ', 'चौंसठ/चौसठ', 'पैंसठ/पेंसठ', 'छियासठ', 'सड़सठ/सरसठ', 'अड़सठ', 'उनहत्तर', 'सत्तर',
  'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी/उनासी', 'अस्सी',
  'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी/नव्वासी', 'नब्बे',
  'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पंचानवे/पचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे/निन्यानबे', 'सौ',
];

const HI_DEVA_MAP = new Map<string, number>();
HI_DEVA.forEach((variants, n) => {
  if (!variants) return;
  for (const v of variants.split('/')) HI_DEVA_MAP.set(fold(v), n);
});

/** Every Devanagari number word with its value (1..100). */
export const HINDI_NUMBER_WORDS: ReadonlyArray<readonly [string, number]> = HI_DEVA.flatMap((variants, n) =>
  variants ? variants.split('/').map((v) => [v, n] as const) : [],
);

// Common Hindi number words in Latin script. Several are also ordinary words or surnames
// ("do", "das", "sat"), so callers only accept them next to a unit like "saal".
const HI_LATIN_MAP = new Map<string, number>([
  ['ek', 1], ['do', 2], ['teen', 3], ['tin', 3], ['char', 4], ['chaar', 4], ['paanch', 5], ['panch', 5],
  ['chhe', 6], ['chhah', 6], ['che', 6], ['chah', 6], ['saat', 7], ['sat', 7], ['aath', 8], ['ath', 8],
  ['nau', 9], ['das', 10], ['gyarah', 11], ['gyara', 11], ['barah', 12], ['bara', 12], ['terah', 13],
  ['tera', 13], ['chaudah', 14], ['chauda', 14], ['pandrah', 15], ['pandra', 15], ['solah', 16],
  ['sola', 16], ['satrah', 17], ['satra', 17], ['atharah', 18], ['athara', 18], ['unnis', 19],
  ['unees', 19], ['bees', 20], ['bis', 20], ['pachchis', 25], ['pachees', 25], ['tees', 30], ['tis', 30],
  ['paintees', 35], ['chalis', 40], ['chaalis', 40], ['chalees', 40], ['pachas', 50], ['pachaas', 50],
  ['saath', 60], ['sattar', 70], ['assi', 80], ['nabbe', 90], ['sau', 100],
]);

export interface NumberWordOptions {
  /** Accept Devanagari Hindi number words (बयालीस). Default true. */
  hindiDevanagari?: boolean;
  /** Accept Latin Hindi number words (bayalis, das). Default false: they collide with names. */
  hindiLatin?: boolean;
}

/** Parses folded words that together form one number: "42", "forty two", "बयालीस", "एक सौ". */
export function parseNumberWords(ws: string[], opts: NumberWordOptions = {}): number | null {
  const deva = opts.hindiDevanagari ?? true;
  const latin = opts.hindiLatin ?? false;
  if (ws.length === 0) return null;
  if (ws.length === 1 && /^\d{1,4}$/.test(ws[0])) return Number(ws[0]);
  const en = parseEnglishNumber(ws);
  if (en !== null) return en;
  if (ws.length === 1) {
    if (deva && HI_DEVA_MAP.has(ws[0])) return HI_DEVA_MAP.get(ws[0]) ?? null;
    if (latin && HI_LATIN_MAP.has(ws[0])) return HI_LATIN_MAP.get(ws[0]) ?? null;
  }
  if (ws.length === 2) {
    if (deva && ws[0] === 'एक' && ws[1] === 'सौ') return 100;
    if (latin && ws[0] === 'ek' && ws[1] === 'sau') return 100;
  }
  return null;
}

/**
 * A spoken number on its own: "42", "forty two", "forty-two", "बयालीस", "chalis". Returns null when
 * the text is anything other than a single number (Latin Hindi covers 1-20, the tens and "sau").
 */
export function parseSpokenNumber(text: string): number | null {
  return parseNumberWords(words(text), { hindiDevanagari: true, hindiLatin: true });
}
