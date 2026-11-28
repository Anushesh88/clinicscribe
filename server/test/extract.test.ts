import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyNote } from '../../shared/types.ts';
import { normalize } from '../src/extract/normalize.ts';
import { extract, kolkataPlusDays } from './helpers.ts';

const nt = (s: string) => normalize(s).text;

// ---------- normalisation ----------

test('number words: English, Hindi-Latin and Devanagari', () => {
  assert.equal(nt('thirty six'), '36');
  assert.equal(nt('three six'), '36');
  assert.equal(nt('छत्तीस'), '36');
  assert.equal(nt('paanch sau mg'), '500 mg');
  assert.equal(nt('पांच सौ एमजी'), '500 mg');
  assert.equal(nt('chhah sau pachchis'), '625');
  assert.equal(nt('six hundred and twenty five'), '625');
  assert.equal(nt('१५ एमएल'), '15 ml');
});

test('"do" is a number only before a unit', () => {
  assert.equal(nt('din mein do baar'), 'din mein 2 baar');
  assert.equal(nt('do hafte baad'), '2 hafte baad');
  assert.equal(nt('hata do'), 'hata do');
});

test('Devanagari Hinglish keywords map to Latin tokens', () => {
  assert.equal(nt('नीचे लेफ्ट साइड का सिक्स डीप कैरीज़ है आरसीटी करना पड़ेगा'), 'neeche left side ka 6 deep caries hai rct karna padega');
  assert.equal(nt('रूट कैनाल फिलिंग'), 'root canal filling');
});

// ---------- teeth ----------

test('explicit FDI number is confident', async () => {
  const r = await extract('Tooth 36 mein deep caries hai', emptyNote(), { speaker: 'doctor' });
  const t = r.note.teeth['36'];
  assert.equal(t.status, 'caries');
  assert.deepEqual(t.findings, ['deep caries']);
  assert.equal(t.needsConfirm, false);
});

test('position phrase with planned treatment needs confirmation', async () => {
  const r = await extract('lower left six RCT needed', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.teeth['36'].needsConfirm, true);
  assert.equal(r.note.teeth['36'].ask, 'You said lower left six. Tooth 36?');
});

test('wisdom tooth / akal daadh = 8, extraction planned', async () => {
  let r = await extract('Upper right wisdom tooth extraction karna padega', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.teeth['18'].status, 'extraction_planned');
  assert.equal(r.note.teeth['18'].ask, 'You said upper right wisdom tooth. Tooth 18?');
  assert.deepEqual(r.note.plan.map((p) => [p.procedure, p.tooth]), [['Extraction', '18']]);
  r = await extract('neeche left akal daadh nikalna padega', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.teeth['38'].status, 'extraction_planned');
});

test('statuses: missing, crown, filling needed, scaling without tooth', async () => {
  const r = await extract('46 missing hai. 26 pe crown lagana hai. 37 mein filling karni hai. Scaling bhi karni hai.', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.teeth['46'].status, 'missing');
  assert.equal(r.note.teeth['26'].status, 'crown_planned');
  assert.equal(r.note.teeth['37'].status, 'caries');
  const plan = r.note.plan.map((p) => [p.procedure, p.tooth ?? null]);
  assert.deepEqual(plan, [['Crown', '26'], ['Filling', '37'], ['Scaling', null]]);
});

test('"woh theek hai" after a status does not wipe it', async () => {
  const r = await extract('36 mein filling already hai, woh theek hai', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.teeth['36'].status, 'filled');
});

test('"15 ml" in a prescription never creates tooth 15', async () => {
  const r = await extract('Hexidine 15 ml din mein do baar', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.teeth['15'], undefined);
});

test('patient speech never creates tooth findings', async () => {
  const r = await extract('mere 36 mein caries hai aur dard ho raha hai', emptyNote(), { speaker: 'patient' });
  assert.deepEqual(r.note.teeth, {});
  assert.deepEqual(r.note.plan, []);
  assert.ok(r.note.chiefComplaint?.value.startsWith('Pain'));
});

// ---------- prescriptions ----------

test('Augmentin 625, din mein do baar, paanch din', async () => {
  const r = await extract('Augmentin 625, din mein do baar, paanch din.', emptyNote(), { speaker: 'doctor' });
  const rx = r.note.prescriptions[0];
  assert.deepEqual([rx.drug, rx.dose, rx.frequency, rx.duration, rx.needsConfirm], ['Augmentin', '625 mg', 'Twice daily', '5 days', false]);
  assert.equal(r.changes[0].label, 'Rx: Augmentin 625 mg, twice daily, 5 days');
});

test('Devanagari dose "पांच सौ एमजी" and drug name', async () => {
  const r = await extract('एज़िथ्रल पांच सौ एमजी दिन में एक बार तीन दिन', emptyNote(), { speaker: 'doctor' });
  const rx = r.note.prescriptions[0];
  assert.deepEqual([rx.drug, rx.dose, rx.frequency, rx.duration], ['Azithral', '500 mg', 'Once daily', '3 days']);
});

test('frequency forms: BD, TDS, OD, 1-0-1, subah shaam; duration one week', async () => {
  const cases: Array<[string, string]> = [
    ['Zerodol 100 mg BD', 'Twice daily'],
    ['Metrogyl 400 mg TDS', 'Three times daily'],
    ['Pan 40 OD', 'Once daily'],
    ['Combiflam 1-0-1', '1-0-1'],
    ['Dolo 650 subah shaam', 'Twice daily'],
  ];
  for (const [text, freq] of cases) {
    const r = await extract(text, emptyNote(), { speaker: 'doctor' });
    assert.equal(r.note.prescriptions[0]?.frequency, freq, text);
  }
  const w = await extract('Brufen 400 mg twice daily for one week', emptyNote(), { speaker: 'doctor' });
  assert.equal(w.note.prescriptions[0].duration, '1 week');
});

test('fuzzy drug name needs confirmation', async () => {
  const r = await extract('Azitral 500 mg once daily', emptyNote(), { speaker: 'doctor' });
  const rx = r.note.prescriptions[0];
  assert.equal(rx.drug, 'Azithral');
  assert.equal(rx.needsConfirm, true);
  assert.equal(rx.ask, 'Did you mean Azithral?');
});

test('sound-alike dose needs confirmation; 625 does not', async () => {
  const r = await extract('Metrogyl 40 mg twice daily', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.prescriptions[0].ask, 'Metrogyl 40 mg. Forty or fourteen?');
  const ok = await extract('Augmentin 625 twice daily', emptyNote(), { speaker: 'doctor' });
  assert.equal(ok.note.prescriptions[0].needsConfirm, false);
});

test('self-correction inside a segment keeps the last dose', async () => {
  const r = await extract('Augmentin 500 mg… nahi, 625 mg, din mein do baar', emptyNote(), { speaker: 'doctor' });
  const rx = r.note.prescriptions[0];
  assert.equal(rx.dose, '625 mg');
  assert.equal(rx.previous, '500 mg');
});

test('correction-only segment applies to the most recent prescription', async () => {
  const first = await extract('Augmentin 500 mg din mein do baar', emptyNote(), { speaker: 'doctor' });
  const r = await extract('sorry, 625', first.note, { speaker: 'doctor', recent: ['Augmentin 500 mg din mein do baar'] });
  assert.equal(r.note.prescriptions[0].dose, '625 mg');
  assert.equal(r.note.prescriptions[0].previous, '500 mg');
});

test('"no, 37" renumbers the tooth just mentioned, plan follows', async () => {
  const first = await extract('36 mein RCT karna padega', emptyNote(), { speaker: 'doctor' });
  const r = await extract('no, 37', first.note, { speaker: 'doctor', recent: ['36 mein RCT karna padega'] });
  assert.equal(r.note.teeth['36'], undefined);
  assert.equal(r.note.teeth['37'].status, 'rct_planned');
  assert.equal(r.note.plan[0].tooth, '37');
});

test('orphan frequency/duration fills in the last prescription', async () => {
  const first = await extract('Augmentin 625', emptyNote(), { speaker: 'doctor' });
  const r = await extract('din mein do baar, paanch din', first.note, { speaker: 'doctor' });
  assert.deepEqual([r.note.prescriptions[0].frequency, r.note.prescriptions[0].duration], ['Twice daily', '5 days']);
});

// ---------- allergies & alerts ----------

test('English allergy plus NSAID alert, recomputed on removal', async () => {
  const a = await extract('I am allergic to ibuprofen', emptyNote(), { speaker: 'patient' });
  assert.deepEqual(a.note.allergies, ['Ibuprofen']);
  const b = await extract('Combiflam 1-0-1 teen din', a.note, { speaker: 'doctor' });
  assert.deepEqual(b.note.alerts, ['Ibuprofen allergy: Combiflam prescribed']);
  assert.ok(b.changes.some((c) => c.kind === 'alert'));
});

test('sulfa allergy × Septran raises an alert', async () => {
  const a = await extract('mujhe sulfa se allergy hai', emptyNote(), { speaker: 'patient' });
  const b = await extract('Septran 480 mg twice daily', a.note, { speaker: 'doctor' });
  assert.deepEqual(b.note.alerts, ['Sulfa allergy: Septran prescribed']);
});

// ---------- complaint, next visit, speaker ----------

test('chief complaint from Devanagari patient speech', async () => {
  const r = await extract('मेरे ऊपर राइट साइड में दो हफ्ते से दर्द है और गरम पानी लगता है', emptyNote());
  assert.equal(r.speaker, 'patient');
  assert.equal(r.note.chiefComplaint?.value, 'Pain in upper right region for 2 weeks; sensitivity to hot');
});

test('next visit: agle hafte, 7 din baad, after two weeks', async () => {
  const a = await extract('agle hafte aaiye', emptyNote(), { speaker: 'doctor' });
  assert.equal(a.note.nextVisit?.value, `Follow-up in 1 week (${kolkataPlusDays(7)})`);
  const b = await extract('7 din baad review', emptyNote(), { speaker: 'doctor' });
  assert.equal(b.note.nextVisit?.value, `Follow-up in 7 days (${kolkataPlusDays(7)})`);
  const c = await extract('follow up after two weeks', emptyNote(), { speaker: 'doctor' });
  assert.equal(c.note.nextVisit?.value, `Follow-up in 2 weeks (${kolkataPlusDays(14)})`);
});

test('dictation mode: every line is the doctor', async () => {
  const r = await extract('mujhe dard ho raha hai', emptyNote(), { mode: 'dictation' });
  assert.equal(r.speaker, 'doctor');
});

test('input note is not mutated and engine is rules without a key', async () => {
  const note = emptyNote();
  const r = await extract('36 missing hai', note, { speaker: 'doctor' });
  assert.deepEqual(note.teeth, {});
  assert.equal(r.engine, 'rules');
  assert.equal(r.warning, undefined);
});
