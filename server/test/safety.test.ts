// Patient-safety behaviour: "don't" is never "do", questions are not facts, doses are not lost, and an
// allergy conflict cannot be saved without the doctor's explicit answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyNote, pendingConfirmations, type DentalNote } from '../../shared/types.ts';
import { cmd, extract } from './helpers.ts';
import { extractSegment } from '../src/extract/index.ts';

type Line = ['doctor' | 'patient', string];
const D = (t: string): Line => ['doctor', t];
const P = (t: string): Line => ['patient', t];

async function run(...lines: Line[]): Promise<DentalNote> {
  let note = emptyNote();
  const recent: string[] = [];
  for (const [speaker, text] of lines) {
    note = (await extract(text, note, { speaker, recent: [...recent] })).note;
    recent.push(text);
  }
  return note;
}
const teeth = (n: DentalNote) => Object.values(n.teeth).map((t) => `${t.tooth}:${t.status}${t.needsConfirm ? '?' : ''}`);
const plan = (n: DentalNote) => n.plan.map((p) => `${p.procedure}@${p.tooth ?? '-'}${p.needsConfirm ? '?' : ''}`);
const rx = (n: DentalNote) => n.prescriptions.map((r) => [r.drug, r.dose, r.frequency, r.duration].filter(Boolean).join(' ') + (r.needsConfirm ? '?' : ''));

test('a clearly negated finding or treatment is never recorded', async () => {
  for (const line of [
    '36 mein RCT nahi karna hai', '36 mein RCT ki zaroorat nahi hai', '36 mein RCT mat karna', '36 को निकालना नहीं है', '36 में आरसीटी नहीं करना है',
    '36 mein koi cavity nahi hai', "don't do root canal on 36", 'no caries on 36', 'RCT not needed on 36', '36 mein crown ki jarurat nahi',
  ]) {
    const n = await run(D(line));
    assert.deepEqual([teeth(n), plan(n)], [[], []], line);
    assert.ok(n.notes.some((x) => x.startsWith('Heard: no ')), `${line}: kept as a visible note`);
  }
});

test('what is left in a line with a "no" must be confirmed', async () => {
  for (const line of ['36 mein RCT nahi karna hai, filling kar denge', '36 mein RCT nahi karna hai filling kar denge']) {
    const n = await run(D(line));
    assert.deepEqual(plan(n), ['Filling@36'], line);
    assert.deepEqual(teeth(n), ['36:caries?'], line);
    assert.match(n.teeth['36'].ask ?? '', /^I heard a no in that line\./);
  }
});

test('an unrelated or conditional "nahi" never drops a real treatment', async () => {
  for (const line of [
    '36 mein RCT karna hai abhi dard nahi hai', '36 mein RCT abhi nahi agle hafte karenge', '36 mein RCT nahi karenge to dard badhega',
    '36 mein RCT karna padega nahi to infection badhega', 'nahi 36 mein RCT karna hai', '36 mein RCT mein koi dikkat nahi hai', 'no RCT karna hai 36 mein',
  ]) {
    const n = await run(D(line));
    assert.deepEqual(plan(n).map((p) => p.replace('?', '')), ['Root canal treatment@36'], line);
  }
});

test('negating an earlier plan asks, and the answer decides', async () => {
  const n = await run(D('36 mein RCT karna hai'), D('36 mein RCT nahi karna hai'));
  const [p] = pendingConfirmations(n);
  assert.equal(p.ask, 'You said no root canal treatment on 36. Keep it in the plan?');
  const no = await cmd('nahi', n, { kind: 'plan', key: p.key }, 'review');
  assert.deepEqual(no.note.plan, []);
  assert.equal(no.note.teeth['36'].status, 'healthy');
  const keep = await cmd('keep', n, { kind: 'plan', key: p.key }, 'review');
  assert.deepEqual(plan(keep.note), ['Root canal treatment@36']);
});

test('existing meanings of "nahi" still work', async () => {
  assert.deepEqual(teeth(await run(D('46 nahi hai'))), ['46:missing']);
  assert.deepEqual(teeth(await run(D('36 nahi 37 mein caries hai'))), ['37:caries']);
  assert.deepEqual(rx(await run(D('Augmentin 500 mg nahi 625 mg din mein do baar'))), ['Augmentin 625 mg Twice daily']);
});

test('a drug the doctor says not to take is not prescribed', async () => {
  for (const line of ['Augmentin mat lena', 'Augmentin nahi lena hai', 'ऑगमेंटिन मत लेना', 'avoid Augmentin', "don't take Augmentin", 'Augmentin 625 din mein do baar nahi dena hai']) {
    const n = await run(D(line));
    assert.deepEqual(rx(n), [], line);
    assert.ok(n.notes.includes('Heard: do not give Augmentin'), line);
  }
});

test('"don\'t forget" and "don\'t stop" keep the drug, but ask', async () => {
  for (const line of ['Augmentin 625 lena mat bhulna', 'Augmentin 625 band mat karna', "don't stop Augmentin 625", 'Augmentin 625 din mein do baar khali pet nahi lena']) {
    const n = await run(D(line));
    assert.equal(n.prescriptions.length, 1, line);
    assert.equal(n.prescriptions[0].needsConfirm, true, line);
  }
});

test('stopping an earlier drug asks before saving', async () => {
  const n = await run(D('Augmentin 625 din mein do baar'), D('Augmentin band kar do'));
  const [p] = pendingConfirmations(n);
  assert.equal(p.ask, 'You said not to give Augmentin. Keep it in the prescription?');
  assert.deepEqual((await cmd('nahi', n, { kind: 'rx', key: p.key }, 'review')).note.prescriptions, []);
});

test('an allergy question is not an allergy; the answer decides', async () => {
  for (const q of ['Aapko penicillin se allergy hai kya?', 'Aapko penicillin se allergy hai kya', 'आपको पेनिसिलिन से एलर्जी है क्या', 'Are you allergic to penicillin?']) {
    const asked = await run(D(q));
    assert.deepEqual(asked.allergies, [], q);
    assert.deepEqual(asked.notes, ['Asked about Penicillin allergy: no clear answer heard'], q);
    const yes = await run(D(q), P('haan doctor bachpan se'));
    assert.deepEqual([yes.allergies, yes.notes], [['Penicillin'], []], q);
    const no = await run(D(q), P('nahi doctor'));
    assert.deepEqual([no.allergies, no.notes], [[], ['No Penicillin allergy reported']], q);
  }
});

test('an allergy named in the answer to an open question is recorded', async () => {
  for (const q of ['koi allergy hai aapko', 'Any drug allergies?', 'किसी दवा से एलर्जी है क्या']) {
    assert.deepEqual((await run(D(q), P('haan penicillin se'))).allergies, ['Penicillin'], q);
    assert.deepEqual((await run(D(q), P('Augmentin se'))).allergies, ['Augmentin'], q);
    assert.deepEqual((await run(D(q), P('nahi'))).allergies, [], q);
  }
  // only straight after an allergy line, and never from the doctor's own prescription
  assert.deepEqual((await run(D('koi allergy hai aapko'), D('Augmentin 625 din mein do baar'))).allergies, []);
  assert.deepEqual((await run(P('penicillin li thi kal'))).allergies, []);
});

test('a real allergy is never lost next to a "nahi"', async () => {
  const cases: Array<[string, string[]]> = [
    ['mujhe penicillin se allergy hai aur koi problem nahi hai', ['Penicillin']],
    ['no pain allergic to penicillin', ['Penicillin']],
    ['penicillin se allergy nahi hai lekin sulfa se allergy hai', ['Sulfa']],
    ['mujhe penicillin se allergy hai sulfa se nahi', ['Penicillin']],
    ['penicillin se allergy hai ya nahi pata nahi', ['Penicillin']],
    ['penicillin suit nahi karta', ['Penicillin']],
    ['penicillin se allergy hai dard nahi hai', ['Penicillin']],
    ['mujhe penicillin se allergy hai lekin dawai nahi leta', ['Penicillin']],
  ];
  for (const [line, want] of cases) assert.deepEqual((await run(P(line))).allergies, want, line);
});

test('a denied allergy is not recorded, and does not become "no known allergies"', async () => {
  for (const line of ['mujhe penicillin se koi allergy nahi hai', 'penicillin se allergy nahi hai', 'not allergic to penicillin', 'no known allergy to penicillin']) {
    const n = await run(P(line));
    assert.deepEqual([n.allergies, n.notes], [[], ['No Penicillin allergy reported']], line);
  }
  assert.deepEqual((await run(P('penicillin aur sulfa se allergy nahi hai'))).allergies, []);
  assert.deepEqual((await run(P('mujhe koi allergy nahi hai'))).notes, ['No known allergies']);
});

test('a drug prescribed because of an allergy is not itself an allergy', async () => {
  const n = await run(D('penicillin allergy hai isliye Augmentin nahi denge Azithral 500 mg din mein ek baar'));
  assert.deepEqual([n.allergies, rx(n), n.alerts], [['Penicillin'], ['Azithral 500 mg Once daily?'], []]);
  const a = await run(D('patient ko Augmentin se allergy hai'));
  assert.deepEqual([a.allergies, rx(a)], [['Augmentin'], []]);
});

test('doses survive without commas, as speech recognition returns them', async () => {
  const cases: Array<[string, string[]]> = [
    ['Augmentin 625 din mein do baar paanch din', ['Augmentin 625 mg Twice daily 5 days']],
    ['ऑगमेंटिन 625 दिन में दो बार पांच दिन', ['Augmentin 625 mg Twice daily 5 days']],
    ['Dolo 650 din mein teen baar teen din', ['Dolo 650 mg Three times daily 3 days']],
    ['Dolo 650 teen din', ['Dolo 650 mg 3 days']],
    ['Augmentin 625 paanch din', ['Augmentin 625 mg 5 days']],
    ['Hexidine 10 din mein do baar', ['Hexidine 10 ml Twice daily?']], // small bare number: asked
  ];
  for (const [line, want] of cases) assert.deepEqual(rx(await run(D(line))), want, line);
});

test('a tablet with no dose heard must be confirmed; a gel need not', async () => {
  const n = await run(D('Augmentin din mein do baar'));
  const [p] = pendingConfirmations(n);
  assert.equal(p.ask, 'Augmentin: no dose heard. Save it without a dose?');
  const ed = await cmd('625', n, { kind: 'rx', key: p.key }, 'review');
  assert.deepEqual(rx(ed.note), ['Augmentin 625 mg Twice daily']);
  assert.deepEqual(rx(await run(D('Augmentin din mein do baar'), D('625 mg'))), ['Augmentin 625 mg Twice daily']);
  assert.equal(pendingConfirmations(await run(D('Dologel din mein do baar lagana hai'))).length, 0);
});

test('an allergy conflict blocks saving until the doctor says keep or remove', async () => {
  const n = await run(D('Augmentin 625 din mein do baar paanch din'), P('mujhe penicillin se allergy hai'));
  const [p] = pendingConfirmations(n);
  assert.deepEqual([p.kind, p.ask], ['alert', 'Penicillin allergy: Augmentin prescribed. Say keep, or remove.']);
  const f = { kind: p.kind, key: p.key } as const;
  for (const vague of ['haan', 'theek hai', 'ok']) {
    const r = await cmd(vague, n, f, 'review');
    assert.equal(r.action, 'reject', vague);
    assert.equal(pendingConfirmations(r.note).length, 1, vague);
  }
  const notKept = await cmd('keep mat karo', n, f, 'review');
  assert.deepEqual(notKept.note.prescriptions, []);
  for (const keepWord of ['keep', 'रखो', 'haan keep']) {
    const r = await cmd(keepWord, n, f, 'review');
    assert.deepEqual(pendingConfirmations(r.note), [], keepWord);
    assert.ok(r.note.notes.includes('Doctor kept despite alert: Penicillin allergy: Augmentin prescribed'));
    assert.equal(r.note.alerts.length, 1, 'the alert itself stays visible');
  }
  for (const drop of ['remove', 'nahi', 'हटाओ', 'remove Augmentin']) {
    const r = await cmd(drop, n, f, 'review');
    assert.deepEqual([r.note.prescriptions, r.note.alerts, pendingConfirmations(r.note)], [[], [], []], drop);
  }
});

test('a kept alert does not cover a new conflict', async () => {
  const n = await run(D('Augmentin 625 din mein do baar paanch din'), P('mujhe penicillin se allergy hai'));
  const kept = (await cmd('keep', n, { kind: 'alert', key: n.alerts[0] }, 'review')).note;
  const more = (await extract('Mox 500 mg din mein teen baar', kept, { speaker: 'doctor' })).note;
  assert.deepEqual(pendingConfirmations(more).map((p) => p.kind), ['alert']);
});

test('commands: "36 mein RCT nahi karna" never marks a root canal', async () => {
  const r = await cmd('36 mein RCT nahi karna', emptyNote(), null, 'review');
  assert.deepEqual([r.note.teeth, r.note.plan], [{}, []]);
  const n = await run(D('36 mein RCT karna hai'));
  assert.deepEqual((await cmd('36 mein RCT nahi karna', n, null, 'review')).note.plan, []);
});

test('complaints: denied symptoms are dropped, "dard nahi ja raha" is still pain', async () => {
  assert.equal((await run(P('mujhe dard nahi hai, sujan hai'))).chiefComplaint?.value, 'Swelling');
  assert.equal((await run(P('mera dard nahi ja raha hai'))).chiefComplaint?.value, 'Pain');
  assert.equal((await run(P('mujhe dard nahi hai'))).chiefComplaint, null);
});

test('a later line cannot quietly clear a doubt', async () => {
  const n = await run(D('nahi 36 mein RCT karna hai'), D('36 deep caries'));
  assert.equal(n.teeth['36'].needsConfirm, true);
});

test('a medicine prescribed after an allergy answer is not a second allergy', async () => {
  // no speaker hints: this is live speech, where labels are only guessed
  const run = async (lines: string[]) => {
    let note = emptyNote();
    const recent: string[] = [];
    const speakers: string[] = [];
    for (const text of lines) {
      const r = await extractSegment({ text, note, lang: 'hi-IN', mode: 'conversation', recent: recent.slice(-4) });
      note = r.note;
      recent.push(text);
      speakers.push(r.speaker);
    }
    return { note, speakers };
  };
  const a = await run(['कोई एलर्जी है क्या', 'हां जी पेनिसिलिन से एलर्जी है', 'अज़िथ्रल 500 एमजी दिन में एक बार तीन दिन']);
  assert.deepEqual(a.note.allergies, ['Penicillin']);
  assert.deepEqual(a.note.alerts, []);
  assert.deepEqual(a.note.prescriptions.map((r) => r.drug), ['Azithral']);
  assert.deepEqual(a.speakers, ['doctor', 'patient', 'doctor']);
  const b = await run(['Doctor, mujhe penicillin se allergy hai.', 'Azithral 500 mg, din mein ek baar, teen din.', 'Dolo 650']);
  assert.deepEqual(b.note.allergies, ['Penicillin']);
  // straight after the question, a full prescription is still a prescription…
  assert.deepEqual((await run(['Koi allergy hai?', 'Azithral 500 mg din mein ek baar'])).note.allergies, []);
  // …and real answers still count
  assert.deepEqual((await run(['Koi allergy hai aapko', 'haan penicillin se'])).note.allergies, ['Penicillin']);
  assert.deepEqual((await run(['Any drug allergies?', 'yes, sulfa'])).note.allergies.length, 1);
});
