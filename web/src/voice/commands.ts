// Client-side voice command parsing: local commands, patient commands, consent and yes/no.
// Pure module (no DOM/React): tested in voice.test.ts under Node's type stripping.
import type { LocalCommand, PatientVoiceCommand } from './types.ts';
import { fold, keySet, parseNumberWords, titleCaseWord, words } from './text.ts';
import { splitWakeWord } from './wake.ts';

// ---------- local commands ----------

// Dropped anywhere: "end the consultation" = "end consultation".
const DROP_ANYWHERE = keySet(['the', 'a', 'an', 'this', 'my']);
const LEAD_FILLERS = keySet([
  'please', 'plz', 'pls', 'ok', 'okay', 'now', 'just', 'hey', 'and', 'then',
  'ab', 'zara', 'jara', 'thoda', 'toh', 'aur', 'अब', 'ज़रा', 'थोड़ा', 'तो', 'और',
]);
// Politeness and verb endings: "pause karo", "save kar do", "cancel it", "ruko na".
const TRAIL_FILLERS = keySet([
  'please', 'plz', 'pls', 'now', 'it', 'abhi', 'jaldi', 'na', 'ji',
  'karo', 'kro', 'kariye', 'kijiye', 'kijie', 'karein', 'karen', 'kardo', 'karde',
  'करो', 'कीजिए', 'कीजिये', 'करिए', 'करिये', 'करें', 'अभी', 'जल्दी', 'ना', 'जी',
]);
const KAR = keySet(['kar', 'कर']);
const KAR_TAIL = keySet(['do', 'de', 'dijiye', 'दो', 'दे', 'दीजिए']);

function canonCommand(text: string): string {
  let ws = words(text).filter((w) => !DROP_ANYWHERE.has(w));
  for (let changed = true; changed && ws.length > 0; ) {
    changed = false;
    while (ws.length > 0 && LEAD_FILLERS.has(ws[0])) {
      ws = ws.slice(1);
      changed = true;
    }
    const n = ws.length;
    if (n >= 2 && KAR.has(ws[n - 2]) && KAR_TAIL.has(ws[n - 1])) {
      ws = ws.slice(0, n - 2);
      changed = true;
    } else if (n >= 2 && (TRAIL_FILLERS.has(ws[n - 1]) || KAR.has(ws[n - 1]))) {
      ws = ws.slice(0, n - 1);
      changed = true;
    }
  }
  return ws.join(' ');
}

const LOCAL_PHRASES: Record<LocalCommand, string[]> = {
  pause: [
    'pause', 'pause karo', 'pause listening', 'pause recording', 'stop', 'stop listening', 'stop recording',
    'hold', 'hold on', 'wait', 'ruko', 'ruk', 'ruk jao', 'rukiye', 'roko',
    'रुको', 'रुकिए', 'रुकिये', 'रुक जाओ', 'रोको', 'पॉज़', 'पॉज', 'पोज़', 'पौज़', 'पॉज़ करो', 'स्टॉप',
  ],
  resume: [
    'resume', 'resume listening', 'resume recording', 'continue', 'carry on', 'go on', 'unpause',
    'start', 'start again', 'start listening', 'start recording',
    'shuru', 'shuru karo', 'chalu', 'chalu karo', 'phir se shuru', 'fir se shuru', 'phir shuru', 'dobara shuru',
    'रिज़्यूम', 'रिज्यूम', 'रेज़्यूम', 'रीज़्यूम', 'कंटिन्यू', 'कन्टिन्यू', 'फिर से शुरू', 'फिर से शुरू करो',
    'शुरू', 'शुरू करो', 'चालू', 'चालू करो', 'स्टार्ट',
  ],
  end: [
    'end', 'end consultation', 'end consult', 'end the consultation', 'end of consultation', 'end visit',
    'end session', 'finish', 'finish consultation', 'consultation end', 'consultation over',
    'consultation done', 'consultation finished', 'consultation khatam', 'stop consultation',
    'khatam', 'khatm', 'khatam karo',
    'खत्म', 'ख़त्म', 'खतम', 'खत्म करो', 'एंड', 'एन्ड', 'एंड कंसल्टेशन', 'एन्ड कंसल्टेशन', 'एंड कन्सल्टेशन',
    'कंसल्टेशन एंड', 'कंसल्टेशन खत्म', 'कंसल्टेशन ख़त्म',
    'और कंसल्टेशन', 'aur consultation', // Chrome hears "end" as "and" and writes और
  ],
  save: [
    'save', 'save karo', 'save it', 'save visit', 'save the visit', 'save record', 'save the record',
    'save note', 'save the note', 'save and close', 'सेव', 'सेव करो', 'सेव कर दो', 'सेव करें',
  ],
  help: [
    'help', 'help me', 'what can i say', 'what should i say', 'what do i say', 'what can i do',
    'commands', 'show commands', 'list commands', 'madad', 'madad karo', 'मदद', 'मदद करो', 'हेल्प',
  ],
  cancel: [
    'cancel', 'cancel it', 'cancel that', 'never mind', 'nevermind', 'forget it',
    'rehne do', 'rahne do', 'chhodo', 'chodo', 'chhod do',
    'रहने दो', 'छोड़ो', 'छोड़ दो', 'कैंसल', 'कैंसिल', 'कैन्सल',
  ],
};

const LOCAL_MAP = new Map<string, LocalCommand>();
for (const cmd of Object.keys(LOCAL_PHRASES) as LocalCommand[]) {
  for (const phrase of LOCAL_PHRASES[cmd]) {
    const key = canonCommand(phrase);
    if (key && !LOCAL_MAP.has(key)) LOCAL_MAP.set(key, cmd);
  }
}

/**
 * Commands the client handles itself (never sent to /api/command). The whole command must be
 * one of the known phrases (politeness like "please" / "karo" / "kar do" is ignored), so
 * "note: patient wants to pause treatment" is not a pause.
 */
export function matchLocalCommand(command: string): LocalCommand | null {
  if (!command) return null;
  const key = canonCommand(command);
  return key ? (LOCAL_MAP.get(key) ?? null) : null;
}

// ---------- patient commands ----------

interface Tok {
  raw: string; // as said (NFC), for the name
  key: string; // folded, for matching
}

function tokenize(text: string): Tok[] {
  // Keep letters, marks, digits, apostrophes and zero-width joiners (Devanagari conjuncts).
  const cleaned = text.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}‌‍'’\s]+/gu, ' ');
  const out: Tok[] = [];
  for (const piece of cleaned.split(/\s+/)) {
    const raw = piece.replace(/['’]s$/i, '').replace(/^['’]+|['’]+$/g, '');
    const key = fold(raw);
    if (key) out.push({ raw, key });
  }
  return out;
}

const NEW_WORDS = keySet([
  'new', 'naya', 'nayaa', 'nayi', 'naye', 'nya', 'add', 'create', 'register',
  'नया', 'नई', 'नयी', 'नए', 'नये', 'न्यू', 'एड', 'ऐड',
]);
const PATIENT_WORDS = keySet([
  'patient', 'patients', 'pesent', 'peshent', 'pashent', 'mareez', 'mariz', 'marij', 'marees',
  'पेशेंट', 'पेशंट', 'पेशेन्ट', 'पेशन्ट', 'पेसेंट', 'पेशेंट्स', 'मरीज़', 'मरीज',
]);
const PATIENT_LEAD = keySet(['please', 'ok', 'okay', 'hey', 'a', 'an', 'ek', 'one', 'एक']);
const NAME_LEAD = keySet(['name', 'naam', 'is', 'hai', 'ka', 'ki', 'called', 'named', 'नाम', 'है', 'का', 'की']);
const AGE_MARKERS = keySet(['age', 'aged', 'umar', 'umr', 'umra', 'umer', 'उम्र', 'उमर', 'आयु', 'एज']);
const AGE_LEAD = keySet(['is', 'of', 'hai', 'है']);
const UNITS = keySet([
  'saal', 'sal', 'years', 'year', 'yrs', 'yr', 'varsh', 'baras', 'साल', 'वर्ष', 'बरस', 'ईयर', 'ईयर्स', 'इयर्स',
]);
const TRAIL_NOISE = keySet([
  'hai', 'hain', 'ka', 'ki', 'ke', 'old', 'please', 'ji', 'sir', 'madam', 'and', 'aur', 'the',
  'male', 'female', 'man', 'woman', 'boy', 'girl', 'purush', 'mahila', 'aadmi', 'aurat',
  'है', 'हैं', 'का', 'की', 'के', 'जी', 'और', 'पुरुष', 'महिला', 'लड़का', 'लड़की',
]);

function stripLead(t: Tok[], set: Set<string>): Tok[] {
  let i = 0;
  while (i < t.length && set.has(t[i].key)) i++;
  return t.slice(i);
}

function stripTrail(t: Tok[], set: Set<string>): Tok[] {
  let n = t.length;
  while (n > 0 && set.has(t[n - 1].key)) n--;
  return t.slice(0, n);
}

const GLUED_AGE = /^(\d{1,3})\s?(?:yrs?|years?|y|साल)$/;

/** Splits "Ramesh Kumar 42 saal" into name tokens and an age (null when none or implausible). */
function splitNameAge(input: Tok[]): { name: Tok[]; age: number | null } {
  let t = stripLead(input, NAME_LEAD);
  let age: number | null = null;
  const marker = t.findIndex((x) => AGE_MARKERS.has(x.key));
  if (marker >= 0) {
    // "Ramesh Kumar, age 42" / "Ramesh Kumar umar 42 saal"
    const after = stripLead(t.slice(marker + 1), AGE_LEAD).map((x) => x.key);
    const glued = after.length > 0 ? GLUED_AGE.exec(after[0]) : null;
    if (glued) age = Number(glued[1]);
    else {
      for (let k = Math.min(4, after.length); k >= 1 && age === null; k--) {
        age = parseNumberWords(after.slice(0, k), { hindiDevanagari: true, hindiLatin: true });
      }
    }
    t = t.slice(0, marker);
  } else {
    t = stripTrail(t, TRAIL_NOISE);
    let hasUnit = false;
    if (t.length > 0 && UNITS.has(t[t.length - 1].key)) {
      t = stripTrail(t.slice(0, -1), TRAIL_NOISE);
      hasUnit = true;
    }
    const glued = t.length > 0 ? GLUED_AGE.exec(t[t.length - 1].key) : null;
    if (glued) {
      age = Number(glued[1]);
      t = t.slice(0, -1);
    } else {
      // Longest tail that is a number. Latin Hindi words ("das") only next to a unit: they are surnames too.
      for (let k = Math.min(4, t.length); k >= 1; k--) {
        const v = parseNumberWords(
          t.slice(-k).map((x) => x.key),
          { hindiDevanagari: true, hindiLatin: hasUnit },
        );
        if (v !== null) {
          age = v;
          t = t.slice(0, -k);
          break;
        }
      }
    }
  }
  t = stripLead(stripTrail(t, TRAIL_NOISE), NAME_LEAD).filter((x) => !/^\d+$/.test(x.key));
  if (age !== null && (age < 1 || age > 120)) age = null;
  return { name: t, age };
}

function joinName(t: Tok[]): string {
  return t.map((x) => titleCaseWord(x.raw)).join(' ');
}

const OPEN_PREFIX = keySet([
  'open', 'kholo', 'khol', 'kholiye', 'find', 'search', 'ओपन', 'खोलो', 'खोल', 'खोलिए', 'सर्च', 'फाइंड',
]);
const OPEN_SUFFIX = keySet([
  'open', 'kholo', 'kholiye', 'kholna', 'khol', 'kholen', 'dikhao', 'dikhaiye',
  'ओपन', 'खोलो', 'खोलिए', 'खोलिये', 'खोलें', 'खोल', 'दिखाओ', 'दिखाइए',
]);
// Words between the verb and the name, or around the name: "open patient Ramesh", "Ramesh ki file kholo".
const OPEN_NOISE = keySet([
  'karo', 'the', 'patient', 'patients', 'mareez', 'file', 'record', 'details', 'chart', 'history',
  'of', 'for', 'ko', 'ka', 'ki', 'ke', 'wala', 'wali', 'please', 'ji',
  'करो', 'पेशेंट', 'मरीज़', 'फ़ाइल', 'फाइल', 'रिकॉर्ड', 'रिकार्ड', 'को', 'का', 'की', 'के', 'वाला', 'वाली', 'जी',
]);
const VERB_TAIL = keySet([
  'karo', 'kro', 'kijiye', 'kariye', 'please', 'na', 'do', 'de', 'dijiye', 'zara', 'jara',
  'करो', 'कीजिए', 'करिए', 'ना', 'दो', 'दे', 'दीजिए', 'ज़रा',
]);
const OPEN_TAIL = new Set([...OPEN_NOISE, ...OPEN_SUFFIX]);
const OPEN_LEAD = keySet(['please', 'ok', 'okay', 'hey', 'now', 'zara', 'jara', 'ज़रा']);
// "muh kholiye" (open your mouth) is not a patient called Muh.
const NOT_NAMES = keySet([
  'muh', 'munh', 'mouth', 'door', 'darwaza', 'window', 'app', 'plan', 'review', 'consent', 'history',
  'मुंह', 'मुँह', 'मुह', 'दरवाज़ा', 'दरवाजा',
]);

function finishOpen(nameToks: Tok[]): PatientVoiceCommand | null {
  const t = stripTrail(stripLead(nameToks, OPEN_NOISE), OPEN_TAIL);
  const { name, age } = splitNameAge(t);
  const cleaned = stripTrail(stripLead(name, OPEN_NOISE), OPEN_NOISE);
  if (cleaned.length === 0 || cleaned.length > 5) return null;
  if (cleaned.length === 1 && NOT_NAMES.has(cleaned[0].key)) return null;
  const fullName = joinName(cleaned);
  return age !== null ? { kind: 'open', name: fullName, age } : { kind: 'open', name: fullName };
}

/**
 * "New patient, Ramesh Kumar, 42" / "Naya patient Ramesh Kumar 42 saal" / "नया पेशेंट रमेश कुमार 42 साल"
 * -> { kind: 'new', name, age }; "Open Ramesh" / "Ramesh ko kholo" / "रमेश खोलो" -> { kind: 'open', name }.
 * Latin names are Title Cased; Devanagari names are kept as said. Age is optional (digits,
 * English number words, Hindi number words). Returns null when it is neither, or the name is empty.
 * A leading wake word ("Scribe, new patient ...") is ignored.
 */
export function parsePatientCommand(text: string): PatientVoiceCommand | null {
  if (!text) return null;
  const wake = splitWakeWord(text);
  const body = wake.isCommand ? (wake.command ?? '') : text;
  const toks = tokenize(body);
  if (toks.length === 0) return null;

  // New patient: [lead…] new-word [a] patient-word NAME [AGE]
  for (let p = 1; p < Math.min(toks.length, 5); p++) {
    if (!PATIENT_WORDS.has(toks[p].key)) continue;
    const before = toks.slice(0, p);
    const hasNew = before.some((x) => NEW_WORDS.has(x.key));
    const allLead = before.every((x) => NEW_WORDS.has(x.key) || PATIENT_LEAD.has(x.key));
    if (!hasNew || !allLead) continue;
    const { name, age } = splitNameAge(toks.slice(p + 1));
    if (name.length === 0 || name.length > 6) return null;
    return { kind: 'new', name: joinName(name), age };
  }

  const t = stripLead(toks, OPEN_LEAD);
  if (t.length === 0) return null;

  // Open, verb first: "open Ramesh", "open patient Ramesh Kumar", "ओपन रमेश"
  if (t.length >= 2 && OPEN_PREFIX.has(t[0].key)) return finishOpen(t.slice(1));

  // Open, verb last: "Ramesh ko kholo", "रमेश खोलो", "Ramesh ki file open karo", "Ramesh khol do"
  let u = t;
  while (u.length > 1 && VERB_TAIL.has(u[u.length - 1].key)) {
    u = u.slice(0, -1);
    if (u.length > 1 && KAR.has(u[u.length - 1].key)) u = u.slice(0, -1);
  }
  if (u.length >= 2 && OPEN_SUFFIX.has(u[u.length - 1].key)) return finishOpen(u.slice(0, -1));
  return null;
}

// ---------- consent and yes / no ----------

type Polarity = 'yes' | 'no' | 'weakYes' | 'weakNo' | 'filler';

// "No problem" and "koi baat nahi" mean yes, so they are matched before the "no" words.
const NEUTRAL_YES = [
  'no problem', 'not a problem', 'no issue', 'no issues', 'why not',
  'koi baat nahi', 'koi baat nahin', 'koi dikkat nahi', 'koi dikkat nahin', 'koi problem nahi',
  'कोई बात नहीं', 'कोई दिक्कत नहीं', 'कोई प्रॉब्लम नहीं', 'नो प्रॉब्लम',
];
const NO_WORDS = [
  'mat karo', 'mat kijiye', 'nahi chahiye', 'nahin chahiye', 'nahi karna', 'nahin karna',
  'do not', "don't", 'dont', 'not okay', 'not ok', 'not correct', 'no thanks', 'no thank you',
  'nahi', 'nahin', 'nahi ji', 'nai', 'nahee', 'no', 'nope', 'nah', 'mat', 'galat', 'wrong', 'incorrect',
  'मत करो', 'मत कीजिए', 'नहीं चाहिए', 'नहीं करना', 'नहीं', 'नही', 'नहि', 'नो', 'गलत', 'ग़लत',
  'illa', 'illai', 'vendam', 'vendaam', 'வேண்டாம்', 'இல்லை', 'இல்ல', 'மாட்டேன்',
];
const YES_WORDS = [
  'theek hai', 'thik hai', 'tik hai', 'theek he', 'of course', 'go ahead', 'yes please', 'haan ji',
  'kar lo', 'kar lijiye', 'kar lijie', 'kar sakte hain', 'kar sakte ho',
  'haan', 'haa', 'ha', 'han', 'haanji', 'hanji', 'yes', 'yeah', 'yea', 'yep', 'yup', 'yah', 'sure',
  'theek', 'thik', 'correct', 'right', 'sahi', 'bilkul', 'absolutely', 'confirm', 'confirmed', 'agreed', 'agree',
  'sari', 'seri', 'aama', 'aamaa', 'aamam',
  'ठीक है', 'ठीक हैं', 'कर लो', 'कर लीजिए', 'हाँ', 'हां', 'हा', 'हाँजी', 'हांजी', 'ठीक', 'सही', 'बिल्कुल', 'बिलकुल', 'यस',
  'சரி', 'ஆமா', 'ஆமாம்', 'ஆம்',
];
// Alone they mean yes/no, but they are also fillers ("nahi ji", "theek hai na").
const WEAK_YES = ['ok', 'okay', 'okk', 'okey', 'ji', 'जी', 'ओके', 'ओक'];
const WEAK_NO = ['na', 'ना'];
// Allowed around a strict yes/no ("haan ji doctor", "yes, that's right").
const FILLERS = [
  'doctor', 'doctor sahab', 'sahab', 'sir', 'madam', 'mam', 'please', "that's", 'thats', 'that', 'is', 'it',
  "it's", 'its', 'hai', 'hain', 'ekdum', 'bhai', 'hmm', 'uh', 'um', 'well', 'so', 'toh', 'aap',
  'है', 'हैं', 'डॉक्टर', 'साहब', 'एकदम', 'तो', 'आप',
];

const PHRASES: Array<{ p: string; pol: Polarity }> = [];
function addPhrases(list: string[], pol: Polarity): void {
  for (const raw of list) {
    const p = fold(raw);
    if (p) PHRASES.push({ p: ` ${p} `, pol });
  }
}
addPhrases(NEUTRAL_YES, 'yes');
addPhrases(NO_WORDS, 'no');
addPhrases(YES_WORDS, 'yes');
// Longest first, so "theek hai" wins over "theek" and "koi baat nahi" over "nahi".
PHRASES.sort((a, b) => b.p.length - a.p.length);
const NEUTRAL_KEYS = new Set(NEUTRAL_YES.map((x) => ` ${fold(x)} `));
const WEAK: Array<{ p: string; pol: Polarity }> = [];
for (const raw of WEAK_YES) WEAK.push({ p: ` ${fold(raw)} `, pol: 'weakYes' });
for (const raw of WEAK_NO) WEAK.push({ p: ` ${fold(raw)} `, pol: 'weakNo' });
const FILLER_PHRASES = FILLERS.map((x) => ` ${fold(x)} `).sort((a, b) => b.length - a.length);

interface Scan {
  yes: number;
  no: number;
  weakYes: number;
  weakNo: number;
  rest: string; // what is left once answers and fillers are removed
}

function removeAll(s: string, phrase: string, onHit: () => void): string {
  let out = s;
  while (out.includes(phrase)) {
    out = out.replace(phrase, ' ');
    onHit();
  }
  return out;
}

function scan(text: string): Scan {
  const r: Scan = { yes: 0, no: 0, weakYes: 0, weakNo: 0, rest: '' };
  let s = ` ${fold(text ?? '')} `;
  // Neutral "no problem" phrases first, then the rest longest-first.
  for (const { p } of PHRASES) if (NEUTRAL_KEYS.has(p)) s = removeAll(s, p, () => r.yes++);
  for (const { p, pol } of PHRASES) {
    if (NEUTRAL_KEYS.has(p)) continue;
    s = removeAll(s, p, () => (pol === 'yes' ? r.yes++ : r.no++));
  }
  for (const { p, pol } of WEAK) s = removeAll(s, p, () => (pol === 'weakYes' ? r.weakYes++ : r.weakNo++));
  for (const p of FILLER_PHRASES) s = removeAll(s, p, () => {});
  r.rest = s.trim();
  return r;
}

function decide(r: Scan): 'yes' | 'no' | null {
  if (r.yes > 0 && r.no === 0) return 'yes';
  if (r.no > 0 && r.yes === 0) return 'no';
  if (r.yes > 0 || r.no > 0) return null; // both: "haan… nahi" is unclear
  if (r.weakYes > 0 && r.weakNo === 0) return 'yes';
  if (r.weakNo > 0 && r.weakYes === 0) return 'no';
  return null;
}

/**
 * Consent answers, lenient: the answer can sit inside a longer sentence ("Haan, theek hai, kar
 * lijiye"). yes = haan / yes / ok / theek hai / sure / sari / சரி / ஆமா / हाँ / ठीक है / जी;
 * no = nahi / no / mat karo / नहीं / வேண்டாம் / இல்லை. Mixed or no answer -> null.
 */
export function parseConsent(text: string): 'yes' | 'no' | null {
  return decide(scan(text));
}

/**
 * Answers to a Review question that the client can resolve alone, strict: the utterance must
 * be only a yes/no (plus fillers like "ji", "doctor", "please"). "nahi, 37" or "fifteen" -> null,
 * so the Frontend sends them to /api/command with the focus item.
 */
export function parseYesNo(text: string): 'yes' | 'no' | null {
  const r = scan(text);
  if (r.rest !== '') return null;
  return decide(r);
}
