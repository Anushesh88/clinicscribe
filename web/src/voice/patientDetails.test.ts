// @ts-nocheck: runs with node --test; @types/node is not a dependency of web.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksForNewPatient, formAnswer, parsePatientDetails, soundsLike } from './patientDetails.ts';
import { HINDI_NUMBER_WORDS } from './text.ts';

const d = (t) => {
  const { name, age, phone } = parsePatientDetails(t);
  return [name, age, phone];
};

test('patient details in any order, Hindi, Hinglish or English', () => {
  const cases = [
    ['पेशेंट का नाम रमेश कुमार है उम्र 42 साल', ['Ramesh Kumar', 42, null]],
    ['मेरा नाम सुनीता देवी है और मेरी उम्र 35 साल है', ['Sunita Devi', 35, null]],
    ['रमेश कुमार उम्र बयालीस साल मोबाइल नंबर 9876543210', ['Ramesh Kumar', 42, '9876543210']],
    ['Mera naam Anil hai, mujhe daant mein dard hai', ['Anil', null, null]],
    ['my name is Anil Sharma and I am 30 years old', ['Anil Sharma', 30, null]],
    ['New patient, Ramesh Kumar, 42', ['Ramesh Kumar', 42, null]],
    ['नया मरीज जोड़ो अनिल शर्मा', ['Anil Sharma', null, null]],
    ['umar 42', [null, 42, null]],
    ['मोबाइल नंबर 98765 43210', [null, null, '9876543210']],
    ['+91 98765 43210', [null, null, '9876543210']],
    ['नौ आठ सात छह पांच चार तीन दो एक शून्य', [null, null, '9876543210']],
  ];
  for (const [t, want] of cases) assert.deepEqual(d(t), want, t);
});

test('ordinary sentences are not patients', () => {
  for (const t of ['मुझे दांत में दर्द है', 'क्या आप मुझे सुन सकते हैं', 'hello', 'दर्द 3 दिन से है', '']) assert.deepEqual(d(t), [null, null, null], t);
});

test('every Hindi number word works as an age', () => {
  for (const [w, n] of HINDI_NUMBER_WORDS) assert.equal(parsePatientDetails(`उम्र ${w} साल`).age, n, w);
});

test('form answers and new-patient requests', () => {
  for (const t of ['add', 'ऐड करो', 'save kar do', 'haan', 'हां ठीक है']) assert.equal(formAnswer(t), 'add', t);
  for (const t of ['cancel', 'नहीं', 'rehne do']) assert.equal(formAnswer(t), 'cancel', t);
  for (const t of ['umar 42', 'naam Anil hai', 'haan nahi', '']) assert.equal(formAnswer(t), null, t);
  for (const t of ['नया पेशेंट', 'new patient', 'पेशेंट ऐड करो']) assert.equal(asksForNewPatient(t), true, t);
  assert.equal(asksForNewPatient('open Ramesh'), false);
});

test('a Hindi name finds the saved patient', () => {
  const list = [{ name: 'Ramesh Kumar' }, { name: 'Lakshmi Iyer' }, { name: 'Mohammed Irfan' }];
  const f = (t) => soundsLike(t, list).map((p) => p.name);
  assert.deepEqual(f('रमेश'), ['Ramesh Kumar']);
  assert.deepEqual(f('लक्ष्मी आयर'), ['Lakshmi Iyer']);
  assert.deepEqual(f('मुहम्मद इरफ़ान'), ['Mohammed Irfan']);
  for (const t of ['सुरेश', 'Ram', '']) assert.deepEqual(f(t), [], t);
});
