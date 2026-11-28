import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyNote, pendingConfirmations } from '../../shared/types.ts';
import { cmd, extract, kolkataPlusDays } from './helpers.ts';

const doc = { speaker: 'doctor' as const };

test('mark 46 missing / "46 missing hai"', async () => {
  const r = await cmd('mark 46 missing', emptyNote());
  assert.equal(r.action, 'edit');
  assert.equal(r.reply, 'Marked 46 missing.');
  assert.equal(r.note.teeth['46'].status, 'missing');
  const h = await cmd('46 missing hai', emptyNote());
  assert.equal(h.note.teeth['46'].status, 'missing');
});

test('change 36 to 37 renumbers the tooth and its plan', async () => {
  const base = await extract('36 mein RCT karna padega', emptyNote(), doc);
  const r = await cmd('change 36 to 37', base.note);
  assert.equal(r.reply, 'Changed.');
  assert.equal(r.note.teeth['36'], undefined);
  assert.equal(r.note.teeth['37'].status, 'rct_planned');
  assert.equal(r.note.plan[0].tooth, '37');
});

test('dose 625 mg applies to the last prescription', async () => {
  const base = await extract('Augmentin 500 mg twice daily', emptyNote(), doc);
  const r = await cmd('dose 625 mg', base.note);
  assert.equal(r.reply, 'Changed.');
  assert.equal(r.note.prescriptions[0].dose, '625 mg');
  assert.equal(r.note.prescriptions[0].previous, '500 mg');
});

test('remove Augmentin / remove tooth 36 / remove plan', async () => {
  let n = (await extract('Augmentin 625 twice daily', emptyNote(), doc)).note;
  n = (await extract('36 mein RCT karna padega', n, doc)).note;
  let r = await cmd('remove Augmentin', n);
  assert.equal(r.reply, 'Removed Augmentin.');
  assert.equal(r.note.prescriptions.length, 0);
  r = await cmd('remove plan', r.note);
  assert.equal(r.note.plan.length, 0);
  r = await cmd('remove tooth 36', r.note);
  assert.equal(r.reply, 'Removed tooth 36.');
  assert.deepEqual(r.note.teeth, {});
});

test('add follow-up after two weeks', async () => {
  const r = await cmd('add follow-up after two weeks', emptyNote());
  assert.equal(r.action, 'edit');
  assert.equal(r.note.nextVisit?.value, `Follow-up in 2 weeks (${kolkataPlusDays(14)})`);
});

test('note: allergic to penicillin → note, allergy and alert', async () => {
  const base = await extract('Augmentin 625 twice daily', emptyNote(), doc);
  const r = await cmd('note: allergic to penicillin', base.note);
  assert.equal(r.action, 'note');
  assert.deepEqual(r.note.notes, ['Allergic to penicillin']);
  assert.deepEqual(r.note.allergies, ['Penicillin']);
  assert.deepEqual(r.note.alerts, ['Penicillin allergy: Augmentin prescribed']);
});

test('read the plan / read prescription', async () => {
  let n = (await extract('36 mein RCT karna padega', emptyNote(), doc)).note;
  n = (await extract('Azithral 500 mg, din mein ek baar, teen din', n, doc)).note;
  const p = await cmd('read the plan', n);
  assert.equal(p.action, 'read');
  assert.equal(p.readText, 'Plan: Root canal treatment on 36.');
  const rx = await cmd('read prescription', n);
  assert.equal(rx.readText, 'Prescriptions: Azithral 500 mg, once daily, 3 days.');
});

test('review: "nahi" rejects and asks which tooth; "nahi, 37" edits and confirms', async () => {
  const base = await extract('neeche left side ka six, RCT karna padega', emptyNote(), doc);
  const rej = await cmd('nahi', base.note, { kind: 'tooth', key: '36' }, 'review');
  assert.equal(rej.action, 'reject');
  assert.equal(rej.reply, 'Okay. Which tooth?');
  assert.equal(rej.note.teeth['36'].needsConfirm, true);
  const ed = await cmd('nahi, 37', base.note, { kind: 'tooth', key: '36' }, 'review');
  assert.equal(ed.action, 'edit');
  assert.equal(ed.note.teeth['37'].needsConfirm, false);
  assert.equal(ed.note.plan[0].tooth, '37');
  assert.equal(pendingConfirmations(ed.note).length, 0);
});

test('review: sound-alike answers "fifty" changes, "पंद्रह" confirms', async () => {
  const base = await extract('Hexidine mouthwash 15 ml, din mein do baar', emptyNote(), doc);
  const id = base.note.prescriptions[0].id;
  const fifty = await cmd('fifty', base.note, { kind: 'rx', key: id }, 'review');
  assert.equal(fifty.action, 'edit');
  assert.equal(fifty.note.prescriptions[0].dose, '50 ml');
  assert.equal(fifty.note.prescriptions[0].previous, '15 ml');
  assert.equal(fifty.note.prescriptions[0].needsConfirm, false);
  const deva = await cmd('पंद्रह', base.note, { kind: 'rx', key: id }, 'review');
  assert.equal(deva.action, 'confirm');
  assert.equal(deva.note.prescriptions[0].dose, '15 ml');
  assert.equal(deva.note.prescriptions[0].needsConfirm, false);
});

test('review: fuzzy drug confirmed with "haan"', async () => {
  const base = await extract('Azitral 500 mg once daily', emptyNote(), doc);
  const r = await cmd('haan', base.note, { kind: 'rx', key: base.note.prescriptions[0].id }, 'review');
  assert.equal(r.action, 'confirm');
  assert.equal(r.note.prescriptions[0].needsConfirm, false);
});

test('unknown command gets the standard reply', async () => {
  const r = await cmd('banana smoothie', emptyNote());
  assert.equal(r.action, 'unknown');
  assert.equal(r.reply, "Sorry, I didn't get that. Try pause, resume, note, change or save.");
});

test('save with pending items reports the count', async () => {
  const base = await extract('lower left six RCT needed', emptyNote(), doc);
  const r = await cmd('save', base.note, null, 'review');
  assert.equal(r.reply, '1 item still needs your check.');
});
