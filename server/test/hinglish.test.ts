// What people read is Hinglish; what the rules read is the original speech.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyNote } from '../../shared/types.ts';
import type { DentalNote, Speaker } from '../../shared/types.ts';
import { extractSegment, runCommand } from '../src/extract/index.ts';
import { soundKey, toHinglish, toHinglishName } from '../src/extract/hinglish.ts';

const ex = (text: string, note: DentalNote = emptyNote(), speakerHint?: Speaker) =>
  extractSegment({ text, note, lang: 'hi-IN', mode: 'conversation', speakerHint });

test('Devanagari is shown as Hinglish; translations are never substituted', () => {
  const cases: Array<[string, string]> = [
    ['मेरे नीचे के दांत में दर्द हो रहा है तीन दिन से', 'Mere neeche ke daant mein dard ho raha hai teen din se'],
    ['अच्छा मुंह खोलिए नीचे लेफ्ट साइड का सिक्स डीप कैरीज़ है आरसीटी करना पड़ेगा', 'Accha muh kholiye neeche left side ka six deep caries hai RCT karna padega'],
    ['ऑगमेंटिन 625 एमजी दिन में दो बार पांच दिन', 'Augmentin 625 mg din mein do baar paanch din'],
    ['हेक्सिडीन माउथवॉश १५ एमएल', 'Hexidine mouthwash 15 ml'],
    ['अज़िथ्रल 500 मिलीग्राम, हेक्सादीन 15 मिलीलीटर', 'Azithral 500 mg, hexidine 15 ml'],
    ['गहरा सड़न है इलाज करना होगा', 'Gehra sadan hai ilaaj karna hoga'], // not "deep", "decay", "treatment"
    ['मुझे पेनिसिलिन से एलर्जी है', 'Mujhe penicillin se allergy hai'],
  ];
  for (const [d, h] of cases) assert.equal(toHinglish(d), h);
  for (const t of ['Neeche left six', 'இல்லை', '']) assert.equal(toHinglish(t), t);
});

test('names: romanised, and matched by sound', () => {
  const names: Array<[string, string]> = [
    ['रमेश कुमार', 'Ramesh Kumar'], ['सुनीता देवी', 'Sunita Devi'], ['अनिल शर्मा', 'Anil Sharma'], ['लक्ष्मी अय्यर', 'Lakshmi Iyer'],
    ['विजय सिंह', 'Vijay Singh'], ['कविता राव', 'Kavita Rao'], ['दीपक गुप्ता', 'Deepak Gupta'], ['अर्जुन वर्मा', 'Arjun Verma'],
  ];
  for (const [d, h] of names) assert.equal(toHinglishName(d), h);
  assert.equal(soundKey('Ayyar'), soundKey('Iyer'));
  assert.notEqual(soundKey('Ramesh'), soundKey('Suresh'));
});

test('notes dictated in Hindi are stored in Hinglish', async () => {
  const r = await runCommand({ text: 'नोट पेशेंट को शुगर है', note: emptyNote(), phase: 'consult', lang: 'hi-IN' });
  assert.deepEqual(r.note.notes.map((n) => n.toLowerCase()), ['patient ko sugar hai']);
});

test('reading the Hinglish gives the same clinical result as the original speech', async () => {
  const lines: Array<[string, Speaker]> = [
    ['36 नंबर दांत में कैविटी है', 'doctor'], ['छत्तीस नंबर में कीड़ा लगा है', 'doctor'], ['नीचे लेफ्ट साइड का सिक्स डीप कैरीज़ है आरसीटी करना पड़ेगा', 'doctor'],
    ['ऑगमेंटिन 625 दिन में दो बार पांच दिन', 'doctor'], ['डोलो 650 सुबह शाम खाना खाने के बाद', 'doctor'], ['मुझे पेनिसिलिन से एलर्जी है', 'patient'],
    ['ऑगमेंटिन मत लेना', 'doctor'], ['36 में आरसीटी नहीं करना है', 'doctor'], ['दो हफ्ते बाद फॉलो अप', 'doctor'],
  ];
  for (const [t, s] of lines) {
    const a = await ex(t, emptyNote(), s);
    const b = await ex(toHinglish(t), emptyNote(), s);
    assert.deepEqual(b.changes.map((c) => c.label), a.changes.map((c) => c.label), t);
  }
});

const notesOf = async (t: string, s?: Speaker) => (await ex(t, emptyNote(), s)).note.notes;

test('medical history is noted', async () => {
  assert.deepEqual(await notesOf('मुझे शुगर है'), ['Medical history: Diabetes']);
  assert.deepEqual(await notesOf('mujhe sugar aur BP hai'), ['Medical history: Diabetes', 'Medical history: Blood pressure (BP) problem']);
  assert.deepEqual(await notesOf('मुझे बीपी की प्रॉब्लम है'), ['Medical history: Blood pressure (BP) problem']);
  assert.deepEqual(await notesOf('main tambaku khata hoon'), ['Medical history: Tobacco use']);
  assert.deepEqual(await notesOf('I am pregnant'), ['Medical history: Pregnant']);
  assert.equal((await ex('मुझे शुगर है')).note.chiefComplaint, null); // not "sensitivity to sweets"
});

test('denied, asked or advised history is not recorded as a condition', async () => {
  for (const t of ['mujhe sugar nahi hai', 'sugar hai kya?', 'aapko sugar hai', 'sugar kam khaiye', 'agar bukhar hai to batana', 'sugar free toothpaste hai', 'smoking band kariye', 'mujhe sugar lagta hai', 'BP nahi hai'])
    assert.deepEqual((await notesOf(t)).filter((n) => n.startsWith('Medical history')), [], t);
  assert.deepEqual(await notesOf('sugar nahi hai BP hai'), ['Medical history: Blood pressure (BP) problem (check: I heard a no in that line)']);
});

test('weekday follow-up and spoken ordinals', async () => {
  const r = await ex('सोमवार को आना', emptyNote(), 'doctor');
  assert.match(r.note.nextVisit?.value ?? '', /^Follow-up on Monday \(/);
  const t = await ex('नीचे बाएं तरफ छठा दांत निकालना पड़ेगा', emptyNote(), 'doctor');
  assert.equal(t.note.teeth['36']?.status, 'extraction_planned');
  assert.equal(t.note.teeth['36']?.needsConfirm, true);
  const k = await ex('नीचे बाएं तरफ छठा दांत खराब है', emptyNote(), 'doctor');
  assert.equal(k.changes[0]?.label, '36: damaged');
});
