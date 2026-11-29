// Pure-function tests for the voice module. Run from the repo root:
//   node --test "web/src/voice/voice.test.ts"
// (Node 24 type stripping.) Only DOM-free modules are imported here.
import { splitAtWakeWord, splitWakeWord } from './wake.ts';
import { matchLocalCommand, parseConsent, parsePatientCommand, parseYesNo } from './commands.ts';
import { parseSpokenNumber } from './text.ts';
import { mergeMobileFinals, singleMicClient } from './platform.ts';

// node:test / node:assert are loaded through a computed specifier so this file also passes the
// web tsconfig, which has no @types/node.
interface Assert {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
}
type TestFn = (name: string, fn: () => void) => void;
const load = (id: string): Promise<unknown> => import(/* @vite-ignore */ id);
const { test } = (await load('node:test')) as { test: TestFn };
const assert = ((await load('node:assert/strict')) as { default: Assert }).default;

function cmd(command: string) {
  return { isCommand: true, command };
}
const NOT_CMD = { isCommand: false, command: null };

// ---------- wake word ----------

test('splitWakeWord: Latin wake word and mis-hearings', () => {
  assert.deepEqual(splitWakeWord('Scribe, mark 46 missing.'), cmd('mark 46 missing'));
  assert.deepEqual(splitWakeWord('scribe mark 46 missing'), cmd('mark 46 missing'));
  assert.deepEqual(splitWakeWord('SCRIBE: note: allergic to penicillin.'), cmd('note: allergic to penicillin'));
  assert.deepEqual(splitWakeWord('Skribe end consultation'), cmd('end consultation'));
  assert.deepEqual(splitWakeWord('Scrybe save'), cmd('save'));
  assert.deepEqual(splitWakeWord('S cribe, pause'), cmd('pause'));
  assert.deepEqual(splitWakeWord('scribe. remove Augmentin'), cmd('remove Augmentin'));
  assert.deepEqual(splitWakeWord('  "Scribe!" help  '), cmd('help'));
});

test('splitWakeWord: hey / ok / okay lead-ins', () => {
  assert.deepEqual(splitWakeWord('Hey Scribe, pause'), cmd('pause'));
  assert.deepEqual(splitWakeWord('OK scribe save'), cmd('save'));
  assert.deepEqual(splitWakeWord('Okay, Scribe. Resume.'), cmd('Resume'));
  assert.deepEqual(splitWakeWord('हे स्क्राइब पॉज़'), cmd('पॉज़'));
});

test('splitWakeWord: Devanagari spellings', () => {
  assert.deepEqual(splitWakeWord('स्क्राइब पॉज़ करो'), cmd('पॉज़ करो'));
  assert.deepEqual(splitWakeWord('स्क्राईब, सेव'), cmd('सेव'));
  assert.deepEqual(splitWakeWord('स्क्रैब रिज़्यूम'), cmd('रिज़्यूम'));
  assert.deepEqual(splitWakeWord('स्क्राइव मार्क 46 मिसिंग।'), cmd('मार्क 46 मिसिंग'));
});

test('"Scribe" heard as "scrub" counts only at the start of a line', () => {
  assert.deepEqual(splitWakeWord('स्क्रब मार्क 46 मिसिंग'), cmd('मार्क 46 मिसिंग'));
  assert.deepEqual(splitAtWakeWord('स्क्रब मार्क 46 मिसिंग'), { speech: '', wake: 'स्क्रब मार्क 46 मिसिंग', command: 'मार्क 46 मिसिंग' });
  assert.deepEqual(splitWakeWord('scrub save'), cmd('save'));
  assert.deepEqual(splitWakeWord('डिस्क्राइब एंड कंसल्टेशन'), cmd('एंड कंसल्टेशन'));
  assert.deepEqual(splitWakeWord('सब्सक्राइब सेव'), cmd('सेव'));
  assert.deepEqual(splitWakeWord('Describe the pain and save it'), NOT_CMD);
  assert.deepEqual(splitWakeWord('डिस्क्राइब द पेन'), NOT_CMD);
  assert.equal(splitAtWakeWord('use a soft scrub daily').wake, null);
  assert.equal(splitAtWakeWord('स्क्रबिंग मत करना').wake, null);
  for (const t of ['और कंसल्टेशन', 'aur consultation', 'end consultation']) assert.equal(matchLocalCommand(t), 'end', t);
});

test('splitWakeWord: bare wake word gives an empty command', () => {
  assert.deepEqual(splitWakeWord('Scribe'), cmd(''));
  assert.deepEqual(splitWakeWord('scribe.'), cmd(''));
  assert.deepEqual(splitWakeWord('स्क्राइब'), cmd(''));
});

test('splitWakeWord: not the wake word', () => {
  assert.deepEqual(splitWakeWord('Describe the pain'), NOT_CMD);
  assert.deepEqual(splitWakeWord('subscribe now'), NOT_CMD);
  assert.deepEqual(splitWakeWord('Scribble on the chart'), NOT_CMD);
  assert.deepEqual(splitWakeWord('Scribes are useful'), NOT_CMD);
  assert.deepEqual(splitWakeWord('mark 46 missing scribe'), NOT_CMD);
  assert.deepEqual(splitWakeWord('Neeche left side ka six, deep caries hai'), NOT_CMD);
  assert.deepEqual(splitWakeWord(''), NOT_CMD);
});

test('splitAtWakeWord: wake word in the middle of a result', () => {
  assert.deepEqual(splitAtWakeWord('RCT karna padega Scribe mark 46 missing'), {
    speech: 'RCT karna padega',
    wake: 'Scribe mark 46 missing',
    command: 'mark 46 missing',
  });
  assert.deepEqual(splitAtWakeWord('Scribe, save.'), { speech: '', wake: 'Scribe, save', command: 'save' });
  assert.deepEqual(splitAtWakeWord('theek hai. OK Scribe pause'), {
    speech: 'theek hai',
    wake: 'OK Scribe pause',
    command: 'pause',
  });
  assert.deepEqual(splitAtWakeWord('आरसीटी करना पड़ेगा स्क्राइब सेव'), {
    speech: 'आरसीटी करना पड़ेगा',
    wake: 'स्क्राइब सेव',
    command: 'सेव',
  });
  assert.deepEqual(splitAtWakeWord('please describe the pain'), {
    speech: 'please describe the pain',
    wake: null,
    command: null,
  });
});

// ---------- local commands ----------

test('matchLocalCommand: pause', () => {
  for (const c of ['pause', 'Pause.', 'please pause', 'pause karo', 'ruko', 'रुको', 'पॉज़', 'पॉज़ करो', 'stop listening'])
    assert.equal(matchLocalCommand(c), 'pause', c);
  // decomposed nukta (ज + ़) matches too
  assert.equal(matchLocalCommand('पॉज़'), 'pause');
});

test('matchLocalCommand: resume', () => {
  for (const c of ['resume', 'continue', 'shuru karo', 'chalu', 'chalu karo', 'रिज़्यूम', 'फिर से शुरू', 'फिर से शुरू करो', 'start again'])
    assert.equal(matchLocalCommand(c), 'resume', c);
});

test('matchLocalCommand: end', () => {
  for (const c of [
    'end consultation', 'End the consultation.', 'end', 'consultation end', 'khatam', 'khatam karo',
    'खत्म', 'ख़त्म करो', 'एंड कंसल्टेशन', 'consultation khatam',
  ])
    assert.equal(matchLocalCommand(c), 'end', c);
});

test('matchLocalCommand: save, help, cancel', () => {
  for (const c of ['save', 'save karo', 'Save it.', 'save kar do', 'सेव', 'सेव करो']) assert.equal(matchLocalCommand(c), 'save', c);
  for (const c of ['help', 'What can I say?', 'madad', 'मदद']) assert.equal(matchLocalCommand(c), 'help', c);
  for (const c of ['cancel', 'rehne do', 'रहने दो', 'never mind']) assert.equal(matchLocalCommand(c), 'cancel', c);
});

test('matchLocalCommand: everything else goes to the server', () => {
  for (const c of [
    'mark 46 missing', 'note: patient wants to pause treatment', 'remove Augmentin', 'change 36 to 37',
    'read the plan', 'dose 625 mg', 'add follow-up after two weeks', 'ok', 'please', '',
  ])
    assert.equal(matchLocalCommand(c), null, c);
});

// ---------- patient commands ----------

test('parsePatientCommand: new patient', () => {
  assert.deepEqual(parsePatientCommand('New patient, Ramesh Kumar, 42'), { kind: 'new', name: 'Ramesh Kumar', age: 42 });
  assert.deepEqual(parsePatientCommand('naya patient Ramesh Kumar 42 saal'), { kind: 'new', name: 'Ramesh Kumar', age: 42 });
  assert.deepEqual(parsePatientCommand('नया पेशेंट रमेश कुमार 42 साल'), { kind: 'new', name: 'रमेश कुमार', age: 42 });
  assert.deepEqual(parsePatientCommand('new patient priya SHARMA'), { kind: 'new', name: 'Priya Sharma', age: null });
  assert.deepEqual(parsePatientCommand('New patient Anita Desai, forty two'), { kind: 'new', name: 'Anita Desai', age: 42 });
  assert.deepEqual(parsePatientCommand('new patient Suresh Iyer sixty-seven years old'), { kind: 'new', name: 'Suresh Iyer', age: 67 });
  assert.deepEqual(parsePatientCommand('New patient Ramesh Kumar, age 42.'), { kind: 'new', name: 'Ramesh Kumar', age: 42 });
  assert.deepEqual(parsePatientCommand('naya patient Sunita 67 saal ki'), { kind: 'new', name: 'Sunita', age: 67 });
  assert.deepEqual(parsePatientCommand('नया पेशेंट रमेश कुमार बयालीस साल'), { kind: 'new', name: 'रमेश कुमार', age: 42 });
  assert.deepEqual(parsePatientCommand('naya patient Meena chalis saal'), { kind: 'new', name: 'Meena', age: 40 });
  assert.deepEqual(parsePatientCommand("new patient joseph d'souza 35"), { kind: 'new', name: "Joseph D'Souza", age: 35 });
  assert.deepEqual(parsePatientCommand('Scribe, new patient Kavya Reddy 19'), { kind: 'new', name: 'Kavya Reddy', age: 19 });
  assert.deepEqual(parsePatientCommand('new patient name is Arjun Nair age is 29'), { kind: 'new', name: 'Arjun Nair', age: 29 });
});

test('parsePatientCommand: surnames that are also number words are kept', () => {
  assert.deepEqual(parsePatientCommand('new patient Ramesh Das'), { kind: 'new', name: 'Ramesh Das', age: null });
  assert.deepEqual(parsePatientCommand('new patient Ramesh Das 42'), { kind: 'new', name: 'Ramesh Das', age: 42 });
});

test('parsePatientCommand: open', () => {
  assert.deepEqual(parsePatientCommand('Open Ramesh'), { kind: 'open', name: 'Ramesh' });
  assert.deepEqual(parsePatientCommand('open patient ramesh kumar'), { kind: 'open', name: 'Ramesh Kumar' });
  assert.deepEqual(parsePatientCommand('Ramesh ko kholo'), { kind: 'open', name: 'Ramesh' });
  assert.deepEqual(parsePatientCommand('रमेश खोलो'), { kind: 'open', name: 'रमेश' });
  assert.deepEqual(parsePatientCommand('रमेश को खोलो'), { kind: 'open', name: 'रमेश' });
  assert.deepEqual(parsePatientCommand('रमेश की फाइल खोलो'), { kind: 'open', name: 'रमेश' });
  assert.deepEqual(parsePatientCommand('Ramesh ki file open karo'), { kind: 'open', name: 'Ramesh' });
  assert.deepEqual(parsePatientCommand("Open Ramesh's file"), { kind: 'open', name: 'Ramesh' });
  assert.deepEqual(parsePatientCommand('open Ramesh Kumar 42'), { kind: 'open', name: 'Ramesh Kumar', age: 42 });
  assert.deepEqual(parsePatientCommand('ओपन रमेश'), { kind: 'open', name: 'रमेश' });
});

test('parsePatientCommand: not a patient command', () => {
  for (const t of ['hello doctor', 'new patient', 'open', 'muh kholiye', 'Neeche left side ka six', 'kholo', ''])
    assert.equal(parsePatientCommand(t), null, t);
});

// ---------- consent and yes / no ----------

test('parseConsent: yes', () => {
  for (const t of [
    'Haan, theek hai.', 'haan', 'haa', 'ha', 'yes', 'yeah', 'okay', 'ok', 'theek hai', 'thik hai', 'sure', 'sari',
    'சரி', 'ஆமா', 'हाँ', 'हां', 'ठीक है', 'जी', 'हाँ जी, कर लीजिए', 'no problem', 'koi baat nahi', 'theek hai na',
  ])
    assert.equal(parseConsent(t), 'yes', t);
});

test('parseConsent: no', () => {
  for (const t of ['nahi', 'nahin', 'no', 'No, mat karo', 'mat karo', 'नहीं', 'नही', 'வேண்டாம்', 'இல்லை', 'nahi ji', "I don't want"])
    assert.equal(parseConsent(t), 'no', t);
});

test('parseConsent: unclear', () => {
  for (const t of ['', 'what?', 'haan nahi', 'doctor sahab', 'kitna time lagega']) assert.equal(parseConsent(t), null, t);
});

test('parseYesNo: plain answers', () => {
  for (const t of ['haan', 'Haan ji', 'yes doctor', 'ठीक है', 'correct', "yes, that's right", 'ok']) assert.equal(parseYesNo(t), 'yes', t);
  for (const t of ['no', 'nahi', 'नहीं', 'galat', 'nahi ji']) assert.equal(parseYesNo(t), 'no', t);
});

test('parseYesNo: answers with content go to the server', () => {
  for (const t of ['nahi, 37', 'no, 37', 'haan, 36', 'fifteen', 'change 36 to 37', 'upper right', '']) assert.equal(parseYesNo(t), null, t);
});

// ---------- numbers ----------

test('parseSpokenNumber', () => {
  assert.equal(parseSpokenNumber('42'), 42);
  assert.equal(parseSpokenNumber('forty two'), 42);
  assert.equal(parseSpokenNumber('forty-two'), 42);
  assert.equal(parseSpokenNumber('sixty seven'), 67);
  assert.equal(parseSpokenNumber('one hundred and five'), 105);
  assert.equal(parseSpokenNumber('बयालीस'), 42);
  assert.equal(parseSpokenNumber('सड़सठ'), 67);
  assert.equal(parseSpokenNumber('४२'), 42);
  assert.equal(parseSpokenNumber('Fifteen.'), 15);
  assert.equal(parseSpokenNumber('Ramesh'), null);
  assert.equal(parseSpokenNumber('42 or 67'), null);
});

// ---------- phones ----------

test('singleMicClient: phones and tablets let recognition own the mic', () => {
  const ua = (userAgent: string, maxTouchPoints = 0) => singleMicClient({ userAgent, maxTouchPoints });
  assert.equal(ua('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/142.0.0.0 Mobile Safari/537.36', 5), true);
  assert.equal(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', 5), true);
  assert.equal(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 5), true); // iPad
  assert.equal(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36'), false);
  assert.equal(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Edg/142.0.0.0', 10), false); // touch laptop
  // Chrome's "Desktop site" hides the word Android; tablets use it by default
  assert.equal(ua('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36', 5), true);
  assert.equal(ua('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36'), false); // Linux PC
  assert.equal(ua('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36', 10), false);
  assert.equal(singleMicClient({ userAgent: 'x', userAgentData: { platform: 'Android' } }), true);
  assert.equal(singleMicClient({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 5 }, false), true); // touch only
  assert.equal(singleMicClient(undefined), false);
});

test('mergeMobileFinals: drops Android repeats, keeps new words', () => {
  assert.equal(mergeMobileFinals(['36', '36 mein', '36 mein RCT karna hai']), '36 mein RCT karna hai');
  assert.equal(mergeMobileFinals(['36 mein RCT', '36 mein']), '36 mein RCT');
  assert.equal(mergeMobileFinals(['Augmentin 625', 'din mein do baar']), 'Augmentin 625 din mein do baar');
  assert.equal(mergeMobileFinals(['haan', 'haan']), 'haan');
  assert.equal(mergeMobileFinals(['3', '36']), '3 36'); // not a word-prefix: nothing is thrown away
  assert.equal(mergeMobileFinals(['', '  ']), '');
});
