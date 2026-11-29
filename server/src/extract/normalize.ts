// Text normalisation shared by every rule: lowercase Latin tokens, digits for numbers,
// "," for sentence breaks. Handles Latin Hinglish, Devanagari Hinglish and plain English.
import { DEVA_PHRASES, DEVA_WORDS } from './devanagari.ts';
import { combineNumberTokens, EN_TEENS, EN_TENS, EN_UNITS, HI_NUMBERS, has } from './numbers.ts';

export interface Norm {
  raw: string;
  /** Canonical tokens. Numbers are digit strings, sentence breaks are ",". */
  tokens: string[];
  /** tokens joined with single spaces (includes "," separators). */
  text: string;
  /** Tokens that came from rough transliteration of unknown Devanagari words. */
  translit: Set<string>;
}

// ---------- Devanagari ----------

const DEVA_RE = /[ऀ-ॿ]/;

/** Canonical form of a Devanagari word: no nukta, chandrabindu → anusvara, nasal+virama → anusvara. */
export function devaKey(word: string): string {
  return word
    .normalize('NFC')
    .replace(/[​-‍﻿]/g, '')
    .replace(/़/g, '')
    .replace(/ँ/g, 'ं')
    .replace(/[ङञणनम]्(?=[क-ह])/g, 'ं');
}

/** Looser key: vowel length and a few vowel qualities folded, anusvara dropped. */
function devaLoose(key: string): string {
  return key
    .replace(/ी/g, 'ि') // ी → ि
    .replace(/ू/g, 'ु') // ू → ु
    .replace(/ई/g, 'इ') // ई → इ
    .replace(/ऊ/g, 'उ') // ऊ → उ
    .replace(/ॉ/g, 'ो') // ॉ → ो
    .replace(/ऑ/g, 'ओ') // ऑ → ओ
    .replace(/ॅ/g, 'े') // ॅ → े
    .replace(/ै/g, 'े') // ै → े
    .replace(/ए/g, 'ए')
    .replace(/ऐ/g, 'ए') // ऐ → ए
    .replace(/ौ/g, 'ो') // ौ → ो
    .replace(/ं/g, '');
}

const DEVA_EXACT = new Map<string, string>();
const DEVA_LOOSE = new Map<string, string>();
for (const [deva, latin] of DEVA_WORDS) {
  if (deva.includes(' ')) continue;
  const k = devaKey(deva);
  if (!DEVA_EXACT.has(k)) DEVA_EXACT.set(k, latin);
  const l = devaLoose(k);
  if (!DEVA_LOOSE.has(l)) DEVA_LOOSE.set(l, latin);
}
const DEVA_PHRASE_KEYS: Array<[string[], string]> = DEVA_PHRASES.map(([p, l]) => [p.map(devaKey), l]);

/** Spelled-out English letters as Chrome writes them ("आर सी टी" → r c t). Used only in runs of 2+. */
const DEVA_LETTERS = new Map<string, string>(
  ([
    ['ए', 'a'], ['बी', 'b'], ['सी', 'c'], ['डी', 'd'], ['एफ', 'f'], ['जी', 'g'], ['एच', 'h'], ['आई', 'i'], ['जे', 'j'],
    ['एल', 'l'], ['एम', 'm'], ['एन', 'n'], ['ओ', 'o'], ['पी', 'p'], ['क्यू', 'q'], ['आर', 'r'], ['एस', 's'], ['टी', 't'],
    ['यू', 'u'], ['वी', 'v'], ['एक्स', 'x'], ['वाई', 'y'], ['जेड', 'z'],
  ] as Array<[string, string]>).map(([d, l]) => [devaKey(d), l]),
);

const CONS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h',
};
const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
  'ऑ': 'o', 'ऍ': 'e',
};
const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};

/** Rough Devanagari → Latin transliteration with simple schwa deletion ("हेक्सिडीन" → "heksidin"). */
export function transliterate(word: string): string {
  const chars = [...devaKey(word)];
  let out = '';
  let syllables = 0;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (has(CONS, c)) {
      out += CONS[c];
      const next = chars[i + 1];
      if (next !== undefined && has(MATRAS, next)) {
        out += MATRAS[next];
        i++;
        syllables++;
      } else if (next === '्') {
        i++; // virama: no vowel
      } else {
        // inherent "a": dropped at word end, and before a consonant that carries its own vowel sign
        const atEnd = next === undefined || !(has(CONS, next) || has(VOWELS, next) || next === 'ं');
        const nextNext = chars[i + 2];
        const dropMedial = syllables > 0 && next !== undefined && has(CONS, next) && nextNext !== undefined && has(MATRAS, nextNext);
        if (!atEnd && !dropMedial) out += 'a';
        syllables++;
      }
    } else if (has(VOWELS, c)) {
      out += VOWELS[c];
      syllables++;
    } else if (has(MATRAS, c)) {
      out += MATRAS[c];
    } else if (c === 'ं') {
      out += 'n';
    } else if (c === 'ः') {
      out += 'h';
    } else if (/[a-z0-9]/.test(c)) {
      out += c;
    }
  }
  return out;
}

function lookupDeva(token: string): string | null {
  const k = devaKey(token);
  return DEVA_EXACT.get(k) ?? DEVA_LOOSE.get(devaLoose(k)) ?? null;
}

function mapDevanagari(tokens: string[], translit: Set<string>): string[] {
  const out: string[] = [];
  let i = 0;
  outer: while (i < tokens.length) {
    const tok = tokens[i];
    if (!DEVA_RE.test(tok)) {
      out.push(tok);
      i++;
      continue;
    }
    // phrases
    for (const [phrase, latin] of DEVA_PHRASE_KEYS) {
      if (i + phrase.length <= tokens.length && phrase.every((p, j) => devaKey(tokens[i + j]) === p)) {
        out.push(...latin.split(' '));
        i += phrase.length;
        continue outer;
      }
    }
    // spelled-out letters ("आर सी टी")
    let j = i;
    let letters = '';
    while (j < tokens.length && DEVA_LETTERS.has(devaKey(tokens[j]))) {
      letters += DEVA_LETTERS.get(devaKey(tokens[j]));
      j++;
    }
    if (j - i >= 2) {
      out.push(letters);
      i = j;
      continue;
    }
    const mapped = lookupDeva(tok);
    if (mapped !== null) {
      out.push(...mapped.split(' '));
    } else {
      const t = transliterate(tok);
      if (t) {
        translit.add(t);
        out.push(t);
      }
    }
    i++;
  }
  return out;
}

// ---------- Latin ----------

/** Spelling variants → canonical token(s). */
export const LATIN_SYNONYMS: Record<string, string> = {
  // vertical position
  niche: 'neeche', neche: 'neeche', nichey: 'neeche', neechey: 'neeche', nichay: 'neeche', nichhe: 'neeche',
  nicche: 'neeche', nichle: 'neeche', nichla: 'neeche', nichli: 'neeche', neechle: 'neeche', neeche: 'neeche',
  uppar: 'upar', oopar: 'upar', uper: 'upar', upari: 'upar', upri: 'upar', oopri: 'upar', opar: 'upar', upar: 'upar',
  // side
  baayan: 'left', bayan: 'left', baaya: 'left', baya: 'left', baayein: 'left', baayen: 'left', bayen: 'left',
  baye: 'left', baen: 'left', baayi: 'left', bayi: 'left', baain: 'left', bain: 'left', baayaan: 'left',
  daayan: 'right', dayan: 'right', daaya: 'right', daayein: 'right', daayen: 'right', dayen: 'right', daye: 'right',
  daen: 'right', daahine: 'right', dahine: 'right', daayi: 'right', dahina: 'right', daain: 'right', daayaan: 'right',
  // teeth words
  dant: 'daant', daat: 'daant', daanth: 'daant', danth: 'daant', daanto: 'daant', daanton: 'daant', danton: 'daant',
  daad: 'daadh', darh: 'daadh', daarh: 'daadh', dadh: 'daadh', daadh: 'daadh', daar: 'daadh', daadein: 'daadh',
  akkal: 'akal', akl: 'akal', aqal: 'akal', akkl: 'akal',
  // caries
  kida: 'keeda', kira: 'keeda', keera: 'keeda', keede: 'keeda', kide: 'keeda', kidaa: 'keeda', keedha: 'keeda',
  keeda: 'keeda', kidda: 'keeda', cavities: 'cavity', decayed: 'decay', carious: 'caries', karies: 'caries',
  // procedures
  nikaalna: 'nikalna', nikalana: 'nikalna', nikalwana: 'nikalna', nikalwaana: 'nikalna', nikaal: 'nikal',
  nikaalenge: 'nikalenge', nikalni: 'nikalna', nikaalni: 'nikalna', nikalne: 'nikalna', extracted: 'extracted',
  extract: 'extraction', rootcanal: 'root canal', fillings: 'filling', crowns: 'crown', caps: 'cap',
  cleanup: 'cleaning', xrays: 'xray', implants: 'implant',
  // complaint words
  dardh: 'dard', darad: 'dard', thandi: 'thanda', thande: 'thanda', thanda: 'thanda', thandaa: 'thanda',
  garm: 'garam', garmi: 'garam', garama: 'garam', paani: 'pani', khun: 'khoon', khoon: 'khoon', soojan: 'sujan',
  sujaan: 'sujan', soojhan: 'sujan', sooja: 'sujan', suja: 'sujan', soojh: 'sujan', masude: 'masoode',
  masoodon: 'masoode', masudo: 'masoode', masoodo: 'masoode', masudon: 'masoode', masoodhe: 'masoode',
  masooda: 'masoode', masuda: 'masoode', badbu: 'badboo', badbo: 'badboo', meetha: 'meetha', mitha: 'meetha',
  meethi: 'meetha', meethe: 'meetha', hilta: 'hilta', hilti: 'hilta', hilna: 'hilta', toota: 'toota', tooti: 'toota',
  tuta: 'toota', tuti: 'toota', chabane: 'chabane', chabate: 'chabane', chabana: 'chabane',
  // time
  hafta: 'hafte', haftey: 'hafte', hafton: 'hafte', hapte: 'hafte', hafteh: 'hafte', hapta: 'hafte',
  mahina: 'mahine', mahino: 'mahine', mahinon: 'mahine', mahiney: 'mahine', mahena: 'mahine', mahene: 'mahine',
  dino: 'din', dinon: 'din', dinn: 'din', subha: 'subah', subeh: 'subah', sham: 'shaam', shyam: 'shaam',
  dopehar: 'dopahar', dupahar: 'dopahar', khaana: 'khana', khaane: 'khane', aglay: 'agle', agla: 'agle', agli: 'agle',
  agley: 'agle', parso: 'parson', parsoon: 'parson', baad: 'baad', baadh: 'baad', rozana: 'roz', roj: 'roz',
  // grammar / fillers
  acha: 'accha', achha: 'accha', achchha: 'accha', achcha: 'accha', munh: 'muh', mooh: 'muh', moonh: 'muh',
  kholie: 'kholiye', kholo: 'kholiye', kholiyega: 'kholiye', kholiyee: 'kholiye', khole: 'kholiye',
  me: 'mein', mei: 'mein', mien: 'mein', mey: 'mein', nahin: 'nahi', nai: 'nahi', nhi: 'nahi', nahee: 'nahi',
  nahii: 'nahi', nahiin: 'nahi', zarurat: 'zaroorat', jarurat: 'zaroorat', jaroorat: 'zaroorat', zaroorat: 'zaroorat',
  zarurath: 'zaroorat', toh: 'to', donot: 'dont', rakhna: 'rakho', rakhein: 'rakho', rakhiye: 'rakho', rakh: 'rakho', han: 'haan', haa: 'haan', ha: 'haan', haanji: 'haan', hanji: 'haan', haan: 'haan',
  thik: 'theek', theekh: 'theek', thiik: 'theek', tik: 'theek', sahee: 'sahi', parega: 'padega', pdega: 'padega',
  padegi: 'padega', paregi: 'padega', padenge: 'padega', padegaa: 'padega', chaiye: 'chahiye', chahie: 'chahiye',
  chahiyee: 'chahiye', sahab: 'sahab', saheb: 'sahab', sahib: 'sahab', saab: 'sahab', doc: 'doctor', dr: 'doctor',
  doctorji: 'doctor ji', woh: 'woh', wo: 'woh', vo: 'woh', voh: 'woh', yeh: 'yeh', ye: 'yeh', karni: 'karni',
  krna: 'karna', krni: 'karni', karenge: 'karenge', karege: 'karenge', karengey: 'karenge', alredy: 'already',
  allready: 'already', mujhko: 'mujhe', mujhe: 'mujhe', mujhay: 'mujhe', mereko: 'mujhe', muje: 'mujhe',
  // units / forms
  milligram: 'mg', milligrams: 'mg', mgs: 'mg', miligram: 'mg', miligrams: 'mg', milligramme: 'mg',
  milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml', mls: 'ml', mililitre: 'ml', mililiter: 'ml',
  gm: 'g', gms: 'g', grams: 'g', gram: 'g', tablets: 'tablet', tab: 'tablet', tabs: 'tablet', tabeltes: 'tablet',
  capsules: 'capsule', syp: 'syrup', mouthwashes: 'mouthwash', gargles: 'gargle',
  // follow up
  followup: 'follow up', folloup: 'follow up', fallow: 'follow', followups: 'follow up',
  // allergy
  allergies: 'allergy', alergy: 'allergy', elergy: 'allergy', allergi: 'allergy', alergi: 'allergy', allergie: 'allergy',
  alergic: 'allergic', elergic: 'allergic', pencillin: 'penicillin', penicilin: 'penicillin', pencilin: 'penicillin',
  penicillins: 'penicillin', pensilin: 'penicillin', penicilline: 'penicillin', sulpha: 'sulfa', painkillers: 'painkiller',
  nsaids: 'nsaid',
  // weekdays, ordinals, history
  somvaar: 'monday', somvar: 'monday', somwar: 'monday', mangalvaar: 'tuesday', mangalvar: 'tuesday', mangalwar: 'tuesday',
  budhvaar: 'wednesday', budhvar: 'wednesday', budhwar: 'wednesday', guruvaar: 'thursday', guruvar: 'thursday', guruwar: 'thursday',
  shukravaar: 'friday', shukravar: 'friday', shukrawar: 'friday', shanivaar: 'saturday', shanivar: 'saturday', shaniwar: 'saturday',
  ravivaar: 'sunday', ravivar: 'sunday', raviwar: 'sunday', itvaar: 'sunday', itwar: 'sunday',
  chautha: 'fourth', paanchva: 'fifth', panchva: 'fifth', paanchwa: 'fifth', panchwa: 'fifth', chhatha: 'sixth', chhata: 'sixth',
  chatha: 'sixth', saatva: 'seventh', satva: 'seventh', saatwa: 'seventh', aathva: 'eighth', athva: 'eighth', aathwa: 'eighth',
  kharaab: 'kharab', tambakhu: 'tambaku', tambakoo: 'tambaku', bukhaar: 'bukhar', hun: 'hoon', hain: 'hai',
  // commands
  scribe: 'scribe', describe: 'scribe', script: 'scribe', scribes: 'scribe', skribe: 'scribe',
};

/** Multi-token Latin merges. */
const LATIN_PHRASES: Array<[string[], string[]]> = [
  [['r', 'c', 't'], ['rct']],
  [['x', 'ray'], ['xray']],
  [['x', 'rays'], ['xray']],
  [['mouth', 'wash'], ['mouthwash']],
  [['m', 'g'], ['mg']],
  [['m', 'l'], ['ml']],
  [['b', 'd'], ['bd']],
  [['b', 'i', 'd'], ['bid']],
  [['t', 'd', 's'], ['tds']],
  [['t', 'i', 'd'], ['tid']],
  [['q', 'i', 'd'], ['qid']],
  [['o', 'd'], ['od']],
  [['s', 'o', 's'], ['sos']],
  [['o', 'p', 'g'], ['opg']],
  [['i', 'o', 'p', 'a'], ['iopa']],
  [['p', 'c', 'm'], ['pcm']],
  [['wisdom', 'teeth'], ['wisdom', 'tooth']],
  [['tooth', 'paste'], ['toothpaste']],
  [['pain', 'killer'], ['painkiller']],
  [['pain', 'killers'], ['painkiller']],
];

function mergePhrases(tokens: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  outer: while (i < tokens.length) {
    for (const [p, rep] of LATIN_PHRASES) {
      if (i + p.length <= tokens.length && p.every((w, j) => tokens[i + j] === w)) {
        out.push(...rep);
        i += p.length;
        continue outer;
      }
    }
    out.push(tokens[i]);
    i++;
  }
  return out;
}

// ---------- known vocabulary (never fuzzy-matched as drug names) ----------

export const KNOWN_WORDS = new Set<string>([
  'the', 'a', 'an', 'of', 'in', 'on', 'to', 'for', 'with', 'and', 'or', 'is', 'are', 'was', 'were', 'it', 'this', 'that',
  'these', 'those', 'he', 'she', 'i', 'you', 'we', 'they', 'my', 'your', 'his', 'her', 'our', 'their', 'me', 'him', 'them',
  'at', 'by', 'from', 'as', 'be', 'been', 'have', 'has', 'had', 'does', 'did', 'will', 'would', 'should', 'can', 'could',
  'may', 'might', 'must', 'not', 'no', 'yes', 'ok', 'okay', 'please', 'also', 'then', 'than', 'so', 'very', 'much', 'more',
  'less', 'some', 'any', 'all', 'each', 'every', 'after', 'before', 'since', 'until', 'while', 'about', 'into', 'over',
  'under', 'again', 'once', 'twice', 'thrice', 'daily', 'day', 'days', 'week', 'weeks', 'month', 'months', 'year', 'years',
  'morning', 'evening', 'night', 'food', 'water', 'mouth', 'tooth', 'teeth', 'gum', 'gums', 'pain', 'patient', 'doctor',
  'sir', 'madam', 'take', 'give', 'start', 'stop', 'continue', 'prescribe', 'prescribed', 'tablet', 'capsule', 'syrup',
  'gel', 'mouthwash', 'paste', 'toothpaste', 'gargle', 'drops', 'needed', 'need', 'needs', 'required', 'advised', 'plan',
  'follow', 'up', 'review', 'visit', 'next', 'note', 'mark', 'change', 'remove', 'delete', 'add', 'read', 'confirm',
  'correct', 'sorry', 'mean', 'actually', 'upper', 'lower', 'left', 'right', 'front', 'back', 'side', 'region', 'area',
  'deep', 'caries', 'cavity', 'decay', 'filling', 'filled', 'crown', 'extraction', 'missing', 'scaling', 'cleaning',
  'polishing', 'root', 'canal', 'treatment', 'rct', 'already', 'done', 'healthy', 'normal', 'sound', 'fine', 'good',
  'bad', 'breath', 'bleeding', 'swelling', 'sensitivity', 'sensitive', 'cold', 'hot', 'sweet', 'sweets', 'loose',
  'broken', 'fracture', 'fractured', 'mobile', 'mobility', 'abscess', 'pus', 'tender', 'percussion', 'wisdom', 'molar',
  'premolar', 'canine', 'incisor', 'first', 'second', 'third', 'number', 'jaw', 'xray', 'implant', 'bridge', 'denture',
  'allergy', 'allergic', 'reaction', 'times', 'time', 'hours', 'hour', 'minutes', 'when', 'where', 'what', 'which', 'who',
  'how', 'why', 'there', 'here', 'now', 'today', 'tomorrow', 'yesterday', 'since', 'later', 'early', 'open', 'close',
  'wide', 'little', 'bit', 'lot', 'big', 'small', 'old', 'new', 'existing', 'planned', 'plan', 'advice', 'advise',
  'dose', 'dosage', 'frequency', 'duration', 'prescription', 'medicine', 'medicines', 'tablets', 'save', 'end',
  'consultation', 'pause', 'resume', 'help', 'scribe', 'hundred', 'thousand', 'mg', 'ml', 'g', 'checkup', 'consult',
  'complains', 'complaint', 'complaining', 'since', 'having', 'feeling', 'feels', 'hurts', 'hurting', 'ache', 'aching',
  'bleeds', 'stuck', 'chewing', 'eating', 'drinking', 'brushing', 'brush', 'floss', 'rinse', 'warm', 'salt', 'avoid',
  'only', 'just', 'still', 'even', 'well', 'really', 'quite', 'thing', 'things', 'something', 'nothing', 'everything',
  'problem', 'issue', 'started', 'starting', 'getting', 'going', 'coming', 'come', 'came', 'said', 'says', 'tell', 'told',
  'show', 'shows', 'seen', 'see', 'look', 'looks', 'check', 'checked', 'think', 'know', 'want', 'wants', 'like', 'make',
  'made', 'put', 'keep', 'kept', 'get', 'got', 'let', 'lets', 'use', 'used', 'using', 'better', 'worse', 'severe', 'mild',
  'moderate', 'pulpitis', 'periodontitis', 'gingivitis', 'calculus', 'tartar', 'stain', 'stains', 'attrition',
  'abrasion', 'erosion', 'restoration', 'composite', 'amalgam', 'temporary', 'permanent', 'pulpotomy', 'braces',
  'hai', 'tha', 'thi', 'the', 'ka', 'ki', 'ke', 'ko', 'mein', 'main', 'se', 'par', 'aur', 'ya', 'bhi', 'hi', 'nahi', 'na',
  'haan', 'ji', 'theek', 'sahi', 'galat', 'woh', 'yeh', 'isme', 'usme', 'isko', 'usko', 'kar', 'karna', 'karni', 'karne',
  'karenge', 'karo', 'kariye', 'kijiye', 'kiya', 'hua', 'hui', 'hue', 'chuka', 'chuki', 'chuke', 'gaya', 'gayi', 'padega',
  'padta', 'hoga', 'hogi', 'ho', 'raha', 'rahi', 'rahe', 'lagta', 'lagti', 'lagte', 'laga', 'lagi', 'lage', 'lagana',
  'lagani', 'lagega', 'diya', 'dijiye', 'de', 'chahiye', 'baad', 'pehle', 'abhi', 'aaj', 'kal', 'parson', 'agle', 'hafte',
  'din', 'mahine', 'saal', 'baar', 'roz', 'subah', 'shaam', 'raat', 'dopahar', 'sone', 'khana', 'khane', 'khali', 'pet',
  'goli', 'dawai', 'lena', 'lijiye', 'leni', 'bahut', 'zyada', 'thoda', 'accha', 'muh', 'kholiye', 'taraf', 'wala',
  'wale', 'wali', 'pani', 'mujhe', 'mera', 'meri', 'mere', 'maine', 'humein', 'sahab', 'aap', 'aapko', 'aapka', 'aapki',
  'aapke', 'aaiye', 'aana', 'dobara', 'phir', 'dikhane', 'dikhaiye', 'milte', 'tak', 'liye', 'matlab', 'yaani', 'dard',
  'thanda', 'garam', 'meetha', 'khoon', 'masoode', 'sujan', 'badboo', 'hil', 'hilta', 'toot', 'toota', 'chabane',
  'chhale', 'fasta', 'fas', 'daant', 'daadh', 'akal', 'neeche', 'upar', 'aage', 'peeche', 'saamne', 'keeda', 'nikalna',
  'nikal', 'nikalenge', 'nikala', 'gayab', 'cap', 'safai', 'opg', 'iopa', 'bharai', 'badlo', 'hatao', 'padho', 'batao',
  'jodo', 'bilkul', 'karta', 'karti', 'suit', 'kuch', 'koi', 'sab', 'ek', 'apna', 'apni', 'apne', 'hum', 'tum',
  'jab', 'tab', 'kyun', 'kya', 'kaise', 'kahan', 'kitna', 'kitne', 'kitni', 'waise', 'aise', 'bas', 'aur', 'lekin',
  'magar', 'phir', 'fir', 'chaliye', 'chalo', 'dekhiye', 'dekhte', 'dekho', 'batayiye', 'bataiye', 'laga', 'lagaya',
  'mouth', 'wash', 'rinse', 'kulla', 'garare', 'gargle',
]);

for (const v of Object.values(LATIN_SYNONYMS)) for (const w of v.split(' ')) KNOWN_WORDS.add(w);
for (const k of Object.keys(LATIN_SYNONYMS)) KNOWN_WORDS.add(k);
for (const [, v] of DEVA_WORDS) for (const w of v.split(' ')) if (!/^\d+$/.test(w)) KNOWN_WORDS.add(w);
for (const w of [...Object.keys(EN_UNITS), ...Object.keys(EN_TEENS), ...Object.keys(EN_TENS), ...Object.keys(HI_NUMBERS)]) KNOWN_WORDS.add(w);

export function addKnownWords(words: Iterable<string>): void {
  for (const w of words) KNOWN_WORDS.add(w);
}

// ---------- main ----------

export function normalize(raw: string): Norm {
  const translit = new Set<string>();
  let s = String(raw ?? '').normalize('NFC');
  s = s.replace(/[​-‍﻿]/g, '');
  s = s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  // protect "1-0-1" frequencies and decimals
  s = s.replace(/(\d)\s*[-–—]\s*(\d)\s*[-–—]\s*(\d)/g, ' $1§$2§$3 ');
  s = s.replace(/(\d)\.(\d)/g, '$1¤$2');
  // split "500mg" / "pan40"
  s = s.replace(/(\d)([^\d\s¤§.,!?;:…।॥|-])/g, '$1 $2');
  s = s.replace(/([^\d\s¤§])(\d)/g, '$1 $2');
  s = s.toLowerCase();
  s = s.replace(/[.,!?;:…।॥|\n\r]+/g, ' , ');
  s = s.replace(/[^\p{L}\p{M}\p{N}§¤,\s]/gu, ' ');
  s = s.replace(/§/g, '-').replace(/¤/g, '.');
  let tokens = s.split(/\s+/).filter(Boolean);
  tokens = mapDevanagari(tokens, translit);
  tokens = tokens.flatMap((t) => (has(LATIN_SYNONYMS, t) ? LATIN_SYNONYMS[t].split(' ') : [t]));
  tokens = mergePhrases(tokens);
  tokens = combineNumberTokens(tokens);
  // collapse separators
  const clean: string[] = [];
  for (const t of tokens) {
    if (t === ',' && (clean.length === 0 || clean[clean.length - 1] === ',')) continue;
    clean.push(t);
  }
  while (clean.length && clean[clean.length - 1] === ',') clean.pop();
  return { raw: String(raw ?? ''), tokens: clean, text: clean.join(' '), translit };
}

/** Tokens without separators. */
export function words(norm: Norm): string[] {
  return norm.tokens.filter((t) => t !== ',');
}

export function isNumberToken(t: string | undefined): boolean {
  return t !== undefined && /^\d+(\.\d+)?$/.test(t);
}

/** Words that mark a self-correction ("500 mg... nahi, 625"). */
export const CORRECTION_MARKERS = new Set(['nahi', 'no', 'sorry', 'galat', 'matlab', 'actually', 'nope', 'not', 'yaani', 'correction', 'rather', 'mean']);
