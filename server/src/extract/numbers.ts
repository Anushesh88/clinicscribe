// Number words → digits, for English, Hindi (Latin script) and Devanagari.
// Devanagari number words are mapped to digits in normalize.ts (via DEVA_NUMBERS);
// this module combines runs of Latin number tokens ("thirty six", "paanch sau", "six two five").

export const EN_UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};
export const EN_TEENS: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
export const EN_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** Hindi number words in Latin script (common spellings), 1–99. */
export const HI_NUMBERS: Record<string, number> = {
  ek: 1, ik: 1,
  do: 2, doh: 2,
  teen: 3, tin: 3, tiin: 3,
  char: 4, chaar: 4,
  paanch: 5, panch: 5, paach: 5, panc: 5, paanc: 5,
  chhe: 6, chhah: 6, chha: 6, chhey: 6, chheh: 6, chhai: 6, che: 6, cheh: 6, chah: 6, chhaha: 6,
  saat: 7, sat: 7,
  aath: 8, ath: 8, aat: 8,
  nau: 9, nao: 9,
  das: 10, dus: 10,
  gyarah: 11, gyara: 11, gyaarah: 11,
  barah: 12, bara: 12, baarah: 12,
  terah: 13, tera: 13,
  chaudah: 14, chauda: 14, chodah: 14, choudah: 14,
  pandrah: 15, pandra: 15, pandhra: 15, pandhrah: 15,
  solah: 16, sola: 16,
  satrah: 17, satra: 17, sattrah: 17,
  atharah: 18, athara: 18, attharah: 18,
  unnis: 19, unnees: 19, unees: 19,
  bees: 20, bis: 20,
  ikkis: 21, ikkees: 21,
  bais: 22, baais: 22, baees: 22,
  teis: 23, teyis: 23,
  chaubis: 24, chaubees: 24, choubis: 24,
  pachis: 25, pachchis: 25, pacchis: 25, pachees: 25, pachchees: 25,
  chhabbis: 26, chabbis: 26, chhabbees: 26,
  sattais: 27, sattaees: 27,
  atthais: 28, athais: 28, athaais: 28,
  untis: 29, untees: 29,
  tees: 30, tis: 30,
  iktis: 31, ikattis: 31, iktees: 31,
  battis: 32, battees: 32,
  taintis: 33, tetis: 33, taintees: 33,
  chautis: 34, chauntis: 34, chauntees: 34,
  paintis: 35, pentis: 35, paintees: 35,
  chhattis: 36, chattis: 36, chhatis: 36, chatis: 36, chhattees: 36,
  saintis: 37, sentis: 37, saintees: 37,
  adtis: 38, artis: 38, adtees: 38, adhtis: 38,
  untalis: 39, untalees: 39,
  chalis: 40, chaalis: 40, chalees: 40,
  iktalis: 41, iktalees: 41,
  bayalis: 42, bayalees: 42, byalis: 42,
  taintalis: 43, tentalis: 43, taintalees: 43,
  chavalis: 44, chauvalis: 44, chavalees: 44,
  paintalis: 45, pentalis: 45, paintalees: 45,
  chhiyalis: 46, chiyalis: 46, chhiyalees: 46, chhiyaalis: 46,
  saintalis: 47, sentalis: 47, saintalees: 47,
  adtalis: 48, artalis: 48, adtalees: 48,
  unchas: 49, unchaas: 49,
  pachas: 50, pachaas: 50,
  saath: 60,
  sattar: 70,
  assi: 80,
  nabbe: 90,
};

/** Latin Hindi number words that are also ordinary words ("do" = do/give, "saath" = with, "tera" = your). */
export const AMBIGUOUS_NUMBER_WORDS = new Set(['do', 'doh', 'saath', 'sat', 'tera', 'bara', 'ik', 'aat', 'chah']);

export const MULTIPLIERS: Record<string, number> = {
  hundred: 100, sau: 100,
  thousand: 1000, hazaar: 1000, hazar: 1000, hajar: 1000, hajaar: 1000,
};

/** Tokens after which an ambiguous number word really is a number. */
export const NUMBER_CONTEXT_NEXT = new Set([
  'baar', 'bar', 'din', 'day', 'days', 'hafte', 'week', 'weeks', 'mahine', 'month', 'months', 'saal', 'year', 'years',
  'mg', 'ml', 'g', 'sau', 'hundred', 'hazaar', 'thousand', 'tablet', 'tablets', 'goli', 'capsule', 'capsules',
  'times', 'ghante', 'hours', 'minute', 'minutes', 'chammach',
]);

/** Devanagari number words → digits ("दो" stays a word because it also means "give"). */
export const DEVA_NUMBERS: Array<[string, string]> = [
  ['शून्य', '0'], ['एक', '1'], ['दो', 'do'], ['तीन', '3'], ['चार', '4'], ['पांच', '5'], ['पाँच', '5'], ['पंच', '5'],
  ['छह', '6'], ['छः', '6'], ['छे', '6'], ['छै', '6'], ['सात', '7'], ['आठ', '8'], ['नौ', '9'], ['दस', '10'],
  ['ग्यारह', '11'], ['बारह', '12'], ['तेरह', '13'], ['चौदह', '14'], ['पंद्रह', '15'], ['पन्द्रह', '15'],
  ['सोलह', '16'], ['सत्रह', '17'], ['अठारह', '18'], ['उन्नीस', '19'], ['बीस', '20'], ['इक्कीस', '21'],
  ['बाईस', '22'], ['तेईस', '23'], ['चौबीस', '24'], ['पच्चीस', '25'], ['छब्बीस', '26'], ['सत्ताईस', '27'],
  ['अट्ठाईस', '28'], ['अठाईस', '28'], ['उनतीस', '29'], ['तीस', '30'], ['इकतीस', '31'], ['बत्तीस', '32'],
  ['तैंतीस', '33'], ['तेंतीस', '33'], ['चौंतीस', '34'], ['पैंतीस', '35'], ['छत्तीस', '36'], ['सैंतीस', '37'],
  ['अड़तीस', '38'], ['उनतालीस', '39'], ['चालीस', '40'], ['इकतालीस', '41'], ['बयालीस', '42'], ['तैंतालीस', '43'],
  ['चवालीस', '44'], ['चौवालीस', '44'], ['पैंतालीस', '45'], ['छियालीस', '46'], ['सैंतालीस', '47'], ['अड़तालीस', '48'],
  ['उनचास', '49'], ['पचास', '50'], ['साठ', '60'], ['सत्तर', '70'], ['अस्सी', '80'], ['नब्बे', '90'],
  ['सौ', 'sau'], ['हजार', 'hazaar'], ['हज़ार', 'hazaar'],
  // English number words as Chrome hi-IN writes them
  ['ज़ीरो', 'zero'], ['जीरो', 'zero'], ['वन', 'one'], ['टू', 'to'], ['थ्री', 'three'], ['फोर', 'four'], ['फ़ोर', 'four'],
  ['फाइव', 'five'], ['फ़ाइव', 'five'], ['सिक्स', 'six'], ['सेवन', 'seven'], ['सेवेन', 'seven'], ['एट', 'eight'],
  ['एइट', 'eight'], ['नाइन', 'nine'], ['टेन', 'ten'], ['इलेवन', 'eleven'], ['ट्वेल्व', 'twelve'], ['थर्टीन', 'thirteen'],
  ['फोर्टीन', 'fourteen'], ['फिफ्टीन', 'fifteen'], ['फ़िफ़्टीन', 'fifteen'], ['सिक्सटीन', 'sixteen'],
  ['सेवनटीन', 'seventeen'], ['एटीन', 'eighteen'], ['नाइनटीन', 'nineteen'], ['ट्वेंटी', 'twenty'], ['थर्टी', 'thirty'],
  ['फोर्टी', 'forty'], ['फिफ्टी', 'fifty'], ['फ़िफ़्टी', 'fifty'], ['सिक्सटी', 'sixty'], ['सेवंटी', 'seventy'],
  ['सेवेंटी', 'seventy'], ['एटी', 'eighty'], ['नाइंटी', 'ninety'], ['हंड्रेड', 'hundred'], ['थाउजेंड', 'thousand'],
];

type Kind = 'digits' | 'unit' | 'teen' | 'tens' | 'hindi' | 'hundred' | 'thousand';

export function has<T extends object>(obj: T, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function classify(tok: string, next: string | undefined): { kind: Kind; value: number } | null {
  if (/^\d+(\.\d+)?$/.test(tok)) return { kind: 'digits', value: Number(tok) };
  if (has(EN_UNITS, tok)) return { kind: 'unit', value: EN_UNITS[tok] };
  if (has(EN_TEENS, tok)) return { kind: 'teen', value: EN_TEENS[tok] };
  if (has(EN_TENS, tok)) return { kind: 'tens', value: EN_TENS[tok] };
  if (has(MULTIPLIERS, tok)) {
    return { kind: MULTIPLIERS[tok] === 100 ? 'hundred' : 'thousand', value: MULTIPLIERS[tok] };
  }
  if (has(HI_NUMBERS, tok)) {
    if (AMBIGUOUS_NUMBER_WORDS.has(tok) && !(next !== undefined && NUMBER_CONTEXT_NEXT.has(next))) return null;
    return { kind: 'hindi', value: HI_NUMBERS[tok] };
  }
  return null;
}

/** Value of a single number word or digit token, ignoring context (used for tooth-position slots). */
export function wordValue(tok: string): number | null {
  if (/^\d+$/.test(tok)) return Number(tok);
  if (has(EN_UNITS, tok)) return EN_UNITS[tok];
  if (has(EN_TEENS, tok)) return EN_TEENS[tok];
  if (has(EN_TENS, tok)) return EN_TENS[tok];
  if (has(HI_NUMBERS, tok)) return HI_NUMBERS[tok];
  if (tok === 'to' || tok === 'too') return 2;
  return null;
}

/**
 * Replace runs of number tokens with digit strings.
 * "thirty six" → "36", "three six" → "36", "six twenty five" → "625", "paanch sau" → "500",
 * "5 sau" → "500", "chhah sau pachchis" → "625". Separators (",") and other words break runs.
 */
export function combineNumberTokens(tokens: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const first = classify(tokens[i], tokens[i + 1]);
    if (!first) {
      out.push(tokens[i]);
      i++;
      continue;
    }
    let total = 0;
    let current = 0;
    let last: Kind | null = null;
    let started = false;
    const flush = () => {
      if (started) out.push(formatNumber(total + current));
      total = 0;
      current = 0;
      last = null;
      started = false;
    };
    while (i < tokens.length) {
      const tok = tokens[i];
      // "and" inside "six hundred and twenty five"
      if (tok === 'and' && (last === 'hundred' || last === 'thousand')) {
        const nxt = classify(tokens[i + 1] ?? '', tokens[i + 2]);
        if (nxt && nxt.kind !== 'digits') {
          i++;
          continue;
        }
        break;
      }
      const c = classify(tok, tokens[i + 1]);
      if (!c) break;
      if (!started) {
        started = true;
        if (c.kind === 'hundred') current = 100;
        else if (c.kind === 'thousand') total = 1000;
        else current = c.value;
        last = c.kind;
        i++;
        continue;
      }
      let consumed = true;
      switch (c.kind) {
        case 'digits':
          if (last === 'hundred' && c.value < 100) current += c.value;
          else consumed = false;
          break;
        case 'hundred':
          if (last === 'hundred' || last === 'thousand') consumed = false;
          else current = (current || 1) * 100;
          break;
        case 'thousand':
          total += (current || 1) * 1000;
          current = 0;
          break;
        case 'unit':
          if (last === 'tens' && current % 10 === 0) current += c.value;
          else if (last === 'hundred' || last === 'thousand') current += c.value;
          else if (last === 'unit') current = current * 10 + c.value; // "three six" → 36
          else consumed = false;
          break;
        case 'teen':
          if (last === 'hundred' || last === 'thousand') current += c.value;
          else if (last === 'unit' && current < 10) current = current * 100 + c.value; // "six fifteen"
          else consumed = false;
          break;
        case 'tens':
          if (last === 'hundred' || last === 'thousand') current += c.value;
          else if (last === 'unit' && current < 10) current = current * 100 + c.value; // "six twenty (five)"
          else consumed = false;
          break;
        case 'hindi':
          if (last === 'hundred' || last === 'thousand') current += c.value;
          else consumed = false;
          break;
      }
      if (!consumed) {
        flush();
        continue; // re-read this token as the start of a new number
      }
      last = c.kind;
      i++;
    }
    flush();
  }
  return out;
}

function formatNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

const WORDS_0_19 = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const WORDS_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** English words for 0–999 (used in spoken asks: "Fifteen or fifty?"). */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) return String(n);
  if (n < 20) return WORDS_0_19[n];
  if (n < 100) return WORDS_TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + WORDS_0_19[n % 10] : '');
  const rest = n % 100;
  return WORDS_0_19[Math.floor(n / 100)] + ' hundred' + (rest ? ' ' + numberToWords(rest) : '');
}

/** 13↔30, 14↔40 … 19↔90. Returns the sound-alike partner or null. */
export function soundAlike(n: number): number | null {
  if (n >= 13 && n <= 19) return (n - 10) * 10;
  if (n >= 30 && n <= 90 && n % 10 === 0) return n / 10 + 10;
  return null;
}

export function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
