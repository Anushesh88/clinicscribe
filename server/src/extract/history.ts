// Medical history said in passing: "mujhe sugar hai", "BP ki dawai leta hoon", "tambaku khata hoon".
// It matters before any extraction or prescription, so it goes into the notes. Denials and questions
// ("sugar nahi hai", "BP hai kya?") are not recorded.
import { isClearlyNegated, isQuestion, lineDoubt } from './negation.ts';
import { addKnownWords, type Norm } from './normalize.ts';

const CONDITIONS: Array<{ words: string[]; label: string }> = [
  { words: ['sugar', 'diabetes', 'diabetic', 'madhumeh'], label: 'Diabetes' },
  { words: ['bp', 'hypertension', 'blood pressure'], label: 'Blood pressure (BP) problem' },
  { words: ['thyroid'], label: 'Thyroid problem' },
  { words: ['asthma', 'dama'], label: 'Asthma' },
  { words: ['heart problem', 'heart ki', 'heart attack', 'heart patient', 'heart disease', 'heart surgery'], label: 'Heart problem' },
  { words: ['pregnant', 'pregnancy', 'garbhvati'], label: 'Pregnant' },
  { words: ['bukhar', 'fever'], label: 'Fever' },
  { words: ['epilepsy', 'mirgi'], label: 'Epilepsy' },
  { words: ['blood thinner', 'ecosprin', 'clopidogrel', 'warfarin'], label: 'On a blood thinner' },
  { words: ['tambaku', 'tobacco', 'gutkha', 'cigarette', 'smoking', 'bidi', 'beedi'], label: 'Tobacco use' },
  { words: ['hepatitis'], label: 'Hepatitis' },
];

/** A word near the condition that says someone has it (not "sugar kam khaiye", "sugar free"). */
const HAS_IT = new Set([
  'hai', 'hain', 'hoon', 'hu', 'have', 'has', 'am', 'is', 'problem', 'patient', 'dawai', 'medicine', 'tablet', 'history', 'rehta',
  'rehti', 'karta', 'karti', 'khata', 'khati', 'khate', 'leta', 'leti', 'lete', 'peeta', 'peeti', 'pita', 'piti', 'tha', 'thi', 'aa', 'since',
  'known', 'suffering', 'bimari',
]);
const NOT_A_STATEMENT = new Set(['aap', 'aapko', 'aapka', 'aapki', 'aapke', 'you', 'your', 'free', 'kam', 'kariye', 'kijiye', 'chhodo', 'chhodiye', 'khaiye', 'check', 'test', 'agar', 'if']);

addKnownWords([...CONDITIONS.flatMap((c) => c.words.flatMap((w) => w.split(' '))), ...HAS_IT, ...NOT_A_STATEMENT]);

export const historyNote = (label: string): string => `Medical history: ${label}`;

export function extractHistory(norm: Norm): string[] {
  const t = norm.tokens;
  if (isQuestion(norm.raw, t) || t.some((w) => NOT_A_STATEMENT.has(w))) return [];
  const found: Array<{ start: number; end: number; label: string }> = [];
  for (const c of CONDITIONS) {
    for (const phrase of c.words) {
      const p = phrase.split(' ');
      for (let i = 0; i + p.length <= t.length; i++) if (p.every((w, k) => t[i + k] === w)) found.push({ start: i, end: i + p.length, label: c.label });
    }
  }
  if (!found.length) return [];
  const starts = found.map((f) => f.start);
  const kept = found.filter(
    (f) =>
      !/^(?:lagt[aie]|lagne|khane|wal[aei])$/.test(t[f.end] ?? '') && // "sugar lagta hai" is tooth sensitivity
      !isClearlyNegated(t, f.start, f.end, starts.filter((s) => s !== f.start)) &&
      t.some((w, i) => HAS_IT.has(w) && i >= f.start - 4 && i <= f.end + 6),
  );
  if (!kept.length) return [];
  const doubt = lineDoubt(norm.raw, t) === 'no';
  return [...new Set(kept.map((f) => historyNote(f.label) + (doubt ? ' (check: I heard a no in that line)' : '')))];
}
