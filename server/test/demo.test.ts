import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingConfirmations } from '../../shared/types.ts';
import { cmd, fetchCalls, kolkataPlusDays, runDemo } from './helpers.ts';

test('demo script reaches the exact expected note after line 10', async () => {
  const { note } = await runDemo();
  assert.equal(note.chiefComplaint?.value, 'Pain in lower left region for 3 days; sensitivity to cold');
  const t36 = note.teeth['36'];
  assert.equal(t36.status, 'rct_planned');
  assert.deepEqual(t36.findings, ['deep caries']);
  assert.equal(t36.needsConfirm, true);
  assert.equal(t36.ask, 'You said lower left six. Tooth 36?');
  assert.equal(note.teeth['17'].status, 'filled');
  assert.equal(note.teeth['17'].needsConfirm, false);
  assert.equal(note.teeth['46'].status, 'missing');
  assert.deepEqual(Object.keys(note.teeth).sort(), ['17', '36', '46']);
  assert.deepEqual(note.plan.map((p) => [p.procedure, p.tooth]), [['Root canal treatment', '36']]);
  assert.equal(note.prescriptions.length, 2);
  const [az, hx] = note.prescriptions;
  assert.deepEqual([az.drug, az.dose, az.frequency, az.duration, az.needsConfirm], ['Azithral', '500 mg', 'Once daily', '3 days', false]);
  assert.deepEqual([hx.drug, hx.dose, hx.frequency, hx.duration], ['Hexidine mouthwash', '15 ml', 'Twice daily', undefined]);
  assert.equal(hx.needsConfirm, true);
  assert.equal(hx.ask, 'Hexidine 15 ml. Fifteen or fifty?');
  assert.deepEqual(note.allergies, ['Penicillin']);
  assert.deepEqual(note.alerts, []);
  assert.equal(note.nextVisit?.value, `Follow-up in 2 weeks (${kolkataPlusDays(14)})`);
  assert.equal(pendingConfirmations(note).length, 2);
  assert.equal(fetchCalls(), 0);
});

test('line 11: end consultation reports 2 items to check', async () => {
  const { note } = await runDemo();
  const r = await cmd('end consultation', note);
  assert.equal(r.reply, 'Done. 2 items need your check.');
});

test('alert is raised after line 6 and cleared after line 7', async () => {
  const { log } = await runDemo(7);
  assert.deepEqual(log[4].alerts, []);
  assert.deepEqual(log[5].alerts, ['Penicillin allergy: Augmentin prescribed']);
  assert.deepEqual(log[6].alerts, []);
});

test('speaker inference labels the demo correctly without hints', async () => {
  const { log } = await runDemo(10, { hints: false });
  const speakers = log.filter((l) => l.speaker).map((l) => [l.line, l.speaker]);
  assert.deepEqual(speakers, [[1, 'patient'], [2, 'doctor'], [3, 'doctor'], [5, 'doctor'], [6, 'patient'], [8, 'doctor'], [9, 'doctor'], [10, 'doctor']]);
});

test('Devanagari variant of line 2 gives the same teeth and plan', async () => {
  const { note } = await runDemo(2, { line2: 'अच्छा मुंह खोलिए नीचे लेफ्ट साइड का सिक्स डीप कैरीज़ है आरसीटी करना पड़ेगा' });
  assert.equal(note.teeth['36'].status, 'rct_planned');
  assert.deepEqual(note.teeth['36'].findings, ['deep caries']);
  assert.equal(note.teeth['36'].ask, 'You said lower left six. Tooth 36?');
  assert.deepEqual(note.plan.map((p) => [p.procedure, p.tooth]), [['Root canal treatment', '36']]);
});

test('review: "Haan" confirms 36, "Fifteen" confirms 15 ml, then nothing is pending', async () => {
  let { note } = await runDemo();
  const hx = note.prescriptions[1];
  let r = await cmd('Haan', note, { kind: 'tooth', key: '36' }, 'review');
  assert.equal(r.action, 'confirm');
  assert.equal(r.reply, 'Confirmed.');
  note = r.note;
  r = await cmd('Fifteen', note, { kind: 'rx', key: hx.id }, 'review');
  assert.equal(r.action, 'confirm');
  assert.equal(r.note.prescriptions[1].dose, '15 ml');
  assert.equal(pendingConfirmations(r.note).length, 0);
  const s = await cmd('save', r.note, null, 'review');
  assert.equal(s.reply, 'Ready to save.');
});
