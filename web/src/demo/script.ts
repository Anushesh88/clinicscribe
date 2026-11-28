// The demo script from docs/CONTRACT.md — exact lines, shared with the extraction tests.
import type { Speaker } from '../../../shared/types.ts';

export interface DemoLine {
  n: string;
  speaker: Speaker;
  text: string;
  /** Review answer that saves the visit (played even when nothing is pending). */
  isSave?: boolean;
}

export const DEMO_PATIENT = { name: 'Ramesh Kumar', age: 42 } as const;

export const CONSENT_LINE: DemoLine = { n: 'consent', speaker: 'patient', text: 'Haan, theek hai.' };

export const CONSULT_LINES: DemoLine[] = [
  { n: '1', speaker: 'patient', text: 'Doctor sahab, neeche left side mein teen din se bahut dard ho raha hai, thanda pani lagta hai.' },
  { n: '2', speaker: 'doctor', text: 'Accha, muh kholiye. Neeche left side ka six, deep caries hai, RCT karna padega.' },
  { n: '3', speaker: 'doctor', text: 'Upar right seven mein filling already hai, woh theek hai.' },
  { n: '4', speaker: 'doctor', text: 'Scribe, mark 46 missing.' },
  { n: '5', speaker: 'doctor', text: 'Augmentin 625, din mein do baar, paanch din.' },
  { n: '6', speaker: 'patient', text: 'Doctor, mujhe penicillin se allergy hai.' },
  { n: '7', speaker: 'doctor', text: 'Scribe, remove Augmentin.' },
  { n: '8', speaker: 'doctor', text: 'Azithral 500 mg, din mein ek baar, teen din.' },
  { n: '9', speaker: 'doctor', text: 'Hexidine mouthwash 15 ml, din mein do baar.' },
  { n: '10', speaker: 'doctor', text: 'Do hafte baad follow up.' },
  { n: '11', speaker: 'doctor', text: 'Scribe, end consultation.' },
];

export const REVIEW_LINES: DemoLine[] = [
  { n: 'review', speaker: 'doctor', text: 'Haan' }, // confirms tooth 36
  { n: 'review', speaker: 'doctor', text: 'Fifteen' }, // confirms 15 ml
  { n: 'review', speaker: 'doctor', text: 'Scribe, save.', isSave: true },
];

export const DEMO_TOTAL_STEPS = 1 + CONSULT_LINES.length + REVIEW_LINES.length;
