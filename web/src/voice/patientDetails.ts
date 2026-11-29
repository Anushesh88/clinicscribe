// Patient details said in any order: "Mera naam Sunita Devi hai, umar 35, mobile 98765 43210".
// Pure module (no DOM). Works on Hinglish, so Devanagari is romanised first.
import { soundKey, toHinglish, toHinglishName } from '../../../server/src/extract/hinglish.ts';
import { asciiDigits, HINDI_NUMBER_WORDS, parseNumberWords, titleCaseWord } from './text.ts';

export interface PatientDetails {
  name: string | null;
  age: number | null;
  phone: string | null;
  /** The name came after "naam" / "name is", not just from leftover words. */
  namedClearly: boolean;
}

const set = (s: string): Set<string> => new Set(s.split(/\s+/));

const NAME_MARK = set('naam nam name named called');
const AGE_MARK = set('age aged umar umr umra umer aayu');
const PHONE_MARK = set('phone mobile contact number no whatsapp');
const AGE_UNIT = set('saal sal years year yrs yr varsh baras');
const STOP = set('hai hain hoon hu hun he aur and meri mera mere uski uska unki unka iski iska ki ka ke , . is with');
const FILLER = set(
  `hai hain hoon hu hun he aur and ka ki ke ko mera meri mere my the a an patient patients mareez new naya nayi naye add jodo register
  create please ji is i am main mai woh yeh ye old wala wali se iska iski uska uski unka unki inka inki apna apni sir madam doctor sahab
  karo kar do kijiye kariye kro likho likhiye details detail hello hi namaste ok okay haan one ek male female purush mahila aadmi aurat
  ladka ladki of for name naam nam age umar umr number mobile phone contact no saal sal years year yrs yr , .`,
);
/** Ordinary words that are never a name: their presence means this is a sentence, not a bare name. */
const NOT_NAME = set(
  `mujhe mujhko aap aapko dard daant daanton mein nahi nahin kya pain tooth teeth problem bahut raha rahi rahe hota hoti neeche upar
  left right open kholo close start stop save cancel help allergy dawai tablet bukhar fever treatment rct filling cavity what how who
  where when you can this that today tomorrow aaj kal din hafte bolo sun suno chalo check test testing mic record recording consult
  consultation sakte sakta kaise kahan kyun yahan wahan karna karni chahiye hua hui gaya`,
);
const DIGIT_WORDS: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', oh: '0',
  shunya: '0', shoonya: '0', ek: '1', do: '2', teen: '3', tin: '3', char: '4', chaar: '4', paanch: '5', panch: '5', chhe: '6', chhah: '6', che: '6',
  saat: '7', sat: '7', aath: '8', ath: '8', nau: '9',
};

/** Romanised Hindi numbers ("bayalis" → 42). Only used next to an age or inside a phone number. */
const HINDI_NUM = new Map<string, number>(HINDI_NUMBER_WORDS.map(([w, n]) => [toHinglish(w).toLowerCase(), n]));

function tokenize(text: string): string[] {
  return asciiDigits(toHinglish(text))
    .toLowerCase()
    .replace(/\+?\b91[\s-]+(?=\d)/g, ' ')
    .replace(/(\d)[-–](?=\d)/g, '$1 ')
    .replace(/([,.])/g, ' $1 ')
    .replace(/[^\p{L}\p{M}\p{N}'’,.\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Removes a 10-digit mobile number (any grouping, digits or digit words) and returns it. */
function takePhone(t: string[]): { rest: string[]; phone: string | null } {
  const digitOf = (w: string): string | null => {
    if (/^\d+$/.test(w)) return w;
    const n = HINDI_NUM.get(w);
    return DIGIT_WORDS[w] ?? (n !== undefined && n < 10 ? String(n) : null);
  };
  for (let i = 0; i < t.length; i++) {
    let s = '';
    let j = i;
    while (j < t.length && s.length < 10) {
      const d = digitOf(t[j]);
      if (d === null) break;
      s += d;
      j++;
    }
    if (s.length === 12 && s.startsWith('91')) s = s.slice(2);
    if (s.length === 11 && s.startsWith('0')) s = s.slice(1);
    if (s.length === 10 && /^[6-9]/.test(s)) {
      // drop "mobile number" just before it
      let k = i;
      while (k > 0 && (PHONE_MARK.has(t[k - 1]) || STOP.has(t[k - 1]))) k--;
      return { rest: [...t.slice(0, k), ',', ...t.slice(j)], phone: s };
    }
  }
  return { rest: t, phone: null };
}

function plausible(n: number | null): n is number {
  return n !== null && n >= 1 && n <= 120;
}

function takeAge(t: string[], allowBare: boolean): { rest: string[]; age: number | null } {
  const num = (a: string[]): number | null =>
    parseNumberWords(a, { hindiDevanagari: true, hindiLatin: true }) ?? (a.length === 1 ? (HINDI_NUM.get(a[0]) ?? null) : null);
  // "umar 42", "age is forty two"
  for (let i = 0; i < t.length; i++) {
    if (!AGE_MARK.has(t[i])) continue;
    let j = i + 1;
    while (j < t.length && STOP.has(t[j])) j++;
    for (let k = Math.min(4, t.length - j); k >= 1; k--) {
      const n = num(t.slice(j, j + k));
      if (plausible(n)) {
        let e = j + k;
        while (e < t.length && (AGE_UNIT.has(t[e]) || t[e] === 'old')) e++;
        return { rest: [...t.slice(0, i), ',', ...t.slice(e)], age: n };
      }
    }
  }
  // "42 saal", "thirty five years old"
  for (let i = 0; i < t.length; i++) {
    if (!AGE_UNIT.has(t[i])) continue;
    for (let k = Math.min(4, i); k >= 1; k--) {
      const n = num(t.slice(i - k, i));
      if (plausible(n)) return { rest: [...t.slice(0, i - k), ',', ...t.slice(t[i + 1] === 'old' ? i + 2 : i + 1)], age: n };
    }
  }
  // "Ramesh Kumar 42"
  if (allowBare) {
    const i = t.findIndex((w) => /^\d{1,3}$/.test(w) && plausible(Number(w)));
    if (i >= 0 && t.filter((w) => /^\d+$/.test(w)).length === 1) return { rest: [...t.slice(0, i), ',', ...t.slice(i + 1)], age: Number(t[i]) };
  }
  return { rest: t, age: null };
}

const titled = (ws: string[]): string | null => (ws.length ? ws.map(titleCaseWord).join(' ') : null);
const nameWord = (w: string): boolean => /^[\p{L}\p{M}'’]+$/u.test(w) && !FILLER.has(w) && !NOT_NAME.has(w);

function takeName(t: string[]): { name: string | null; clear: boolean } {
  // "naam Sunita Devi hai", "my name is Anil", "Sunita naam hai"
  for (let i = 0; i < t.length; i++) {
    if (!NAME_MARK.has(t[i])) continue;
    let j = i + 1;
    while (j < t.length && (STOP.has(t[j]) || FILLER.has(t[j])) && t[j] !== 'aur' && t[j] !== 'and') j++;
    const out: string[] = [];
    while (j < t.length && out.length < 4 && nameWord(t[j])) out.push(t[j++]);
    if (out.length) return { name: titled(out), clear: true };
    const before: string[] = [];
    let b = i - 1;
    while (b >= 0 && before.length < 4 && nameWord(t[b])) before.unshift(t[b--]);
    if (before.length) return { name: titled(before), clear: true };
  }
  // "I am Anil Sharma", "main Anil hoon"
  for (let i = 0; i < t.length; i++) {
    const iam = t[i] === 'i' && t[i + 1] === 'am';
    if (!iam && t[i] !== 'main') continue;
    let j = i + (iam ? 2 : 1);
    const out: string[] = [];
    while (j < t.length && out.length < 4 && nameWord(t[j])) out.push(t[j++]);
    if (out.length && (iam || t[j] === 'hoon' || t[j] === 'hu' || t[j] === 'hun')) return { name: titled(out), clear: true };
  }
  if (t.some((w) => NOT_NAME.has(w))) return { name: null, clear: false };
  const left = t.filter((w) => !FILLER.has(w) && !/^\d+$/.test(w));
  return left.length >= 1 && left.length <= 4 && left.every(nameWord) ? { name: titled(left), clear: false } : { name: null, clear: false };
}

/** Name, age and mobile number found in one sentence; null for whatever was not said. */
export function parsePatientDetails(text: string): PatientDetails {
  const p = takePhone(tokenize(text));
  const a = takeAge(p.rest, !p.rest.some((w) => NOT_NAME.has(w)));
  const n = takeName(a.rest);
  return { name: n.name, age: a.age, phone: p.phone, namedClearly: n.clear };
}

/** "naya patient", "add new patient" with no details: just open the form. */
export function asksForNewPatient(text: string): boolean {
  const t = tokenize(text).filter((w) => w !== ',' && w !== '.');
  return t.some((w) => /^(?:new|naya|nayi|naye|add|jodo|register|create)$/.test(w)) && t.some((w) => /^(?:patient|patients|mareez|mariz)$/.test(w));
}

export type FormAnswer = 'add' | 'cancel' | null;

/** A short answer while the new-patient form is open: "add", "save karo", "haan" / "cancel". */
export function formAnswer(text: string): FormAnswer {
  const t = tokenize(text).filter((w) => !/^(?:,|\.|karo|kar|do|kijiye|kariye|please|ji|it|hai|patient|and|aur)$/.test(w));
  if (!t.length || t.length > 3) return null;
  if (t.every((w) => /^(?:add|save|haan|han|yes|theek|thik|sahi|ok|okay|done|start|consult|consultation|jodo|correct)$/.test(w))) return 'add';
  if (t.every((w) => /^(?:cancel|nahi|nahin|no|rehne|close|hatao|band|delete)$/.test(w))) return 'cancel';
  return null;
}

/** Patients whose name sounds like what was said ("Lakshmi Ayyar" ~ "Lakshmi Iyer"). Every said word must match a name word. */
export function soundsLike<T extends { name: string }>(said: string, list: T[]): T[] {
  const want = toHinglishName(said).split(/\s+/).map(soundKey).filter((k) => k.length > 0);
  if (!want.length) return [];
  return list.filter((p) => {
    const have = p.name.split(/\s+/).map(soundKey);
    return want.every((w) => have.includes(w));
  });
}

export { toHinglishName };
