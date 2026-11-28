// Speaker inference when the client gives no speakerHint.
import type { ConsultMode, Speaker } from '../../../shared/types.ts';
import type { Norm } from './normalize.ts';

const PATIENT = [
  /^doctor\b/, /\bdoctor (?:sahab|ji)\b/, /\bsir\b/, /\bmujhe\b/, /\bmera\b/, /\bmeri\b/, /\bmere\b/, /\bmaine\b/, /\bhumein\b/,
  /\bho raha\b/, /\bho rahi\b/, /\blagta hai\b/, /\blagti hai\b/, /\bi have\b/, /\bmy\b/, /\bi am\b/, /\bit hurts\b/,
  /\bhurting\b/, /\bi feel\b/, /\bdard\b/, /\bpain since\b/,
];
const DOCTOR = [
  /\bkholiye\b/, /\bopen (?:your )?mouth\b/, /\bcaries\b/, /\brct\b/, /\broot canal\b/, /\bfilling\b/, /\bextraction\b/,
  /\bnikalna\b/, /\bcrown\b/, /\bscaling\b/, /\bmg\b/, /\bml\b/, /\bbaar\b/, /\bfollow up\b/, /\bxray\b/, /\bpadega\b/,
  /\bkarenge\b/, /\baap\b/, /\baapko\b/, /\blijiye\b/, /\btablet\b/, /\bmissing\b/, /\bprescribe\b/, /\bplan\b/,
  /\bpatient\b/, /\btooth \d\d\b/, /\bdeep\b/, /\bmouthwash\b/,
];

export function inferSpeaker(norm: Norm, mode: ConsultMode, hint?: Speaker | null): Speaker {
  if (hint === 'doctor' || hint === 'patient') return hint;
  if (mode === 'dictation') return 'doctor';
  const text = norm.tokens.filter((t) => t !== ',').join(' ');
  const p = PATIENT.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
  const d = DOCTOR.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
  if (p > d) return 'patient';
  if (d > p) return 'doctor';
  return 'unknown';
}
