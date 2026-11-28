// Rule-based extractor: one transcript segment → Delta. Works with no API key.
import type { DentalNote, Speaker, ToothStatus } from '../../../shared/types.ts';
import { COMPLAINT_WORDS, extractComplaint } from './complaint.ts';
import { lookupDrug } from './drugs.ts';
import { emptyDelta, strongerStatus, type Delta } from './note.ts';
import { CORRECTION_MARKERS, addKnownWords, isNumberToken, normalize, words, type Norm } from './normalize.ts';
import { findDrugs, findPrescriptions, parseRxAttrs } from './rx.ts';
import { extractAllergies } from './safety.ts';
import { inferSpeaker } from './speaker.ts';
import { findToothRefs, type ToothRef } from './teeth.ts';
import { extractNextVisit } from './visit.ts';

export interface SegmentInput {
  text: string;
  note: DentalNote;
  mode: 'conversation' | 'dictation';
  speakerHint?: Speaker | null;
  recent?: string[];
}

// ---------- keyword hits ----------

interface Hit { start: number; end: number; status?: ToothStatus; procedure?: string; finding?: string; toothless?: boolean }

const CARIES = new Set(['caries', 'cavity', 'decay', 'keeda']);
const CARIES_MOD: Record<string, string> = { deep: 'deep', shallow: 'shallow', small: 'small', chhota: 'small', secondary: 'secondary', recurrent: 'recurrent', proximal: 'proximal', interproximal: 'interproximal', occlusal: 'occlusal', initial: 'initial', gross: 'gross', big: 'large', large: 'large' };
const NEEDED = new Set(['karni', 'karna', 'karne', 'karenge', 'chahiye', 'needed', 'need', 'needs', 'required', 'advised', 'advise', 'padega', 'plan', 'planned', 'karo', 'kariye', 'kijiye', 'lagani', 'lagana', 'lagega', 'hogi', 'hoga', 'karwa', 'karwani', 'lagwana', 'suggest', 'suggested', 'do', 'will']);
const EXISTING = new Set(['already', 'hua', 'hui', 'kiya', 'done', 'existing', 'old', 'purani', 'purana', 'pehle', 'laga', 'lagi', 'present', 'previous', 'treated', 'completed', 'chuka', 'chuki', 'chuke', 'gaya', 'gayi']);
const CONNECTORS = new Set(['on', 'in', 'for', 'of', 'ka', 'ki', 'ke', 'mein', 'wala', 'wale', 'tooth', 'number', 'the', 'to', 'at']);
const FINDINGS: Record<string, string> = { fracture: 'fractured', fractured: 'fractured', mobile: 'mobile', mobility: 'mobile', abscess: 'abscess', pus: 'abscess', tender: 'tender on percussion', sensitive: 'sensitive', sensitivity: 'sensitive', attrition: 'attrition', abrasion: 'abrasion' };
const PROCEDURES: Record<string, { procedure: string; toothless?: boolean }> = {
  scaling: { procedure: 'Scaling', toothless: true }, cleaning: { procedure: 'Scaling', toothless: true }, safai: { procedure: 'Scaling', toothless: true },
  polishing: { procedure: 'Scaling', toothless: true }, prophylaxis: { procedure: 'Scaling', toothless: true },
  xray: { procedure: 'X-ray' }, iopa: { procedure: 'IOPA X-ray' }, opg: { procedure: 'OPG X-ray', toothless: true }, rvg: { procedure: 'RVG X-ray' },
  implant: { procedure: 'Implant' }, bridge: { procedure: 'Bridge' }, denture: { procedure: 'Denture', toothless: true }, pulpotomy: { procedure: 'Pulpotomy' },
};
addKnownWords([...CARIES, ...Object.keys(CARIES_MOD), ...NEEDED, ...EXISTING, ...Object.keys(FINDINGS), ...Object.keys(PROCEDURES), 'rvg', 'prophylaxis']);

function windowHas(tokens: string[], i: number, before: number, after: number, set: Set<string>): boolean {
  for (let k = Math.max(0, i - before); k <= Math.min(tokens.length - 1, i + after); k++) if (k !== i && set.has(tokens[k])) return true;
  return false;
}

function isExisting(tokens: string[], i: number): boolean {
  if (windowHas(tokens, i, 1, 4, NEEDED)) return false;
  return windowHas(tokens, i, 2, 3, EXISTING) || tokens[i + 1] === 'hai';
}

function keywordHits(tokens: string[]): Hit[] {
  const hits: Hit[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (CARIES.has(t)) {
      const mod = CARIES_MOD[tokens[i - 1] ?? ''];
      hits.push({ start: mod ? i - 1 : i, end: i + 1, status: 'caries', finding: mod ? `${mod} caries` : 'caries' });
    } else if (t === 'rct' || (t === 'root' && tokens[i + 1] === 'canal')) {
      const end = t === 'rct' ? i + 1 : tokens[i + 2] === 'treatment' ? i + 3 : i + 2;
      if (windowHas(tokens, i, 3, 4, EXISTING) && !windowHas(tokens, i, 0, 3, NEEDED)) hits.push({ start: i, end, status: 'rct_done' });
      else hits.push({ start: i, end, status: 'rct_planned', procedure: 'Root canal treatment' });
      i = end - 1;
    } else if (t === 'filling' || t === 'restoration' || t === 'filled') {
      if (t === 'filled' || isExisting(tokens, i)) hits.push({ start: i, end: i + 1, status: 'filled' });
      else hits.push({ start: i, end: i + 1, status: 'caries', procedure: 'Filling' });
    } else if (['extraction', 'nikalna', 'nikal', 'nikalenge', 'nikala', 'extracted'].includes(t)) {
      if (t === 'extracted' || t === 'nikala' || windowHas(tokens, i, 2, 3, new Set(['already', 'diya', 'chuka', 'chuki', 'done', 'hua', 'gaya', 'pehle']))) hits.push({ start: i, end: i + 1, status: 'missing' });
      else hits.push({ start: i, end: i + 1, status: 'extraction_planned', procedure: 'Extraction' });
    } else if (t === 'missing' || t === 'gayab' || t === 'absent') {
      hits.push({ start: i, end: i + 1, status: 'missing' });
    } else if (t === 'crown' || t === 'cap') {
      if (isExisting(tokens, i)) hits.push({ start: i, end: i + 1, status: 'crown' });
      else hits.push({ start: i, end: i + 1, status: 'crown_planned', procedure: 'Crown' });
    } else if (Object.prototype.hasOwnProperty.call(PROCEDURES, t)) {
      hits.push({ start: i, end: i + 1, ...PROCEDURES[t] });
    } else if (Object.prototype.hasOwnProperty.call(FINDINGS, t)) {
      hits.push({ start: i, end: i + 1, finding: FINDINGS[t] });
    } else if ((t === 'theek' && tokens[i + 1] === 'hai') || t === 'healthy' || t === 'normal') {
      hits.push({ start: i, end: i + 1, status: 'healthy' });
    }
  }
  return hits;
}

// ---------- context ----------

/** The tooth most recently talked about in earlier lines (if it is in the note). */
function contextTooth(recent: string[] | undefined, current: string, note: DentalNote): string | null {
  if (!recent) return null;
  for (let i = recent.length - 1; i >= 0; i--) {
    const line = recent[i];
    if (typeof line !== 'string' || line.trim() === current.trim()) continue;
    const refs = findToothRefs(normalize(line).tokens);
    if (refs.length) {
      const t = refs[refs.length - 1].tooth;
      return note.teeth[t] ? t : null;
    }
  }
  return null;
}

/** What the last relevant earlier line talked about. */
function recentFocus(recent: string[] | undefined, current: string): { kind: 'rx' } | { kind: 'tooth'; tooth: string } | null {
  if (!recent) return null;
  for (let i = recent.length - 1; i >= 0; i--) {
    const line = recent[i];
    if (typeof line !== 'string' || line.trim() === current.trim()) continue;
    const n = normalize(line);
    if (findDrugs(n).length) return { kind: 'rx' };
    const refs = findToothRefs(n.tokens);
    if (refs.length) return { kind: 'tooth', tooth: refs[refs.length - 1].tooth };
  }
  return null;
}

// ---------- correction-only segments ("nahi, 625", "no, 37") ----------

const CORR_LEAD = new Set([...CORRECTION_MARKERS, 'i', 'mean', 'wait', 'oh', 'arre', 'haan']);
const CORR_ALLOWED = new Set(['mg', 'ml', 'g', 'tooth', 'number', 'hai', 'tha', 'karo', 'likho', 'kar', 'do', 'it', 'is', 'make', 'that', 'wala', 'ka', 'din', 'days', 'day', 'hafte', 'weeks', 'week', 'baar', 'times', 'daily', 'twice', 'once', 'thrice', 'bd', 'od', 'tds', 'side', 'mein', 'upper', 'lower', 'upar', 'neeche', 'left', 'right', 'wisdom', 'akal', 'daadh']);

function correctionOnly(norm: Norm, note: DentalNote, recent: string[] | undefined): Partial<Delta> | null {
  const toks = words(norm);
  if (!toks.length || !(CORRECTION_MARKERS.has(toks[0]) || (toks[0] === 'i' && toks[1] === 'mean'))) return null;
  let k = 0;
  while (k < toks.length && CORR_LEAD.has(toks[k])) k++;
  const rest = toks.slice(k);
  if (!rest.length || findDrugs(norm).length || keywordHits(rest).some((h) => h.status || h.procedure)) return null;
  if (!rest.every((t) => isNumberToken(t) || CORR_ALLOWED.has(t) || /^\d-\d-\d$/.test(t))) return null;
  const focus = recentFocus(recent, norm.raw);
  const refs = findToothRefs(rest);
  const rxish = rest.some((t) => ['mg', 'ml', 'g', 'baar', 'times', 'daily', 'twice', 'once', 'thrice', 'bd', 'od', 'tds', 'din', 'days', 'day', 'hafte', 'weeks', 'week'].includes(t)) || rest.some((t) => /^\d-\d-\d$/.test(t));
  const teethKeys = Object.keys(note.teeth);
  if (!rxish && refs.length && (focus?.kind === 'tooth' || (!focus && teethKeys.length))) {
    const from = focus?.kind === 'tooth' && note.teeth[focus.tooth] ? focus.tooth : teethKeys[teethKeys.length - 1];
    const ref = refs[refs.length - 1];
    if (from && from !== ref.tooth) return { renames: [{ from, to: ref.tooth, explicit: ref.explicit, phrase: ref.phrase }] };
    return null;
  }
  const last = note.prescriptions[note.prescriptions.length - 1];
  if (!last) return null;
  const unit = /\b(mg|ml|g)\b/.exec(last.dose ?? '')?.[1] ?? lookupDrug(last.drug)?.unit ?? 'mg';
  const a = parseRxAttrs(rest, 0, rest.length, unit, 0);
  if (!a.dose && !a.frequency && !a.duration) return null;
  return { rxUpdate: { dose: a.dose, frequency: a.frequency, duration: a.duration, correction: true } };
}

// ---------- teeth + plan ----------

function teethAndPlan(norm: Norm, note: DentalNote, recent: string[] | undefined, drugTokenIdx: Set<number>, rxNumbers: Set<number>): Pick<Delta, 'teeth' | 'plan'> {
  const tokens = norm.tokens;
  const hits = keywordHits(tokens).filter((h) => !drugTokenIdx.has(h.start));
  let refs = findToothRefs(tokens, { isDrugToken: (i) => drugTokenIdx.has(i) || rxNumbers.has(i + 1) });
  // self-correction between two tooth refs: "36 … no, 37" keeps 37
  refs = refs.filter((r, k) => {
    const nxt = refs[k + 1];
    if (!nxt || nxt.start - r.end > 4) return true;
    const between = tokens.slice(r.end, nxt.start);
    const marker = between.some((t) => CORRECTION_MARKERS.has(t));
    const kwBetween = hits.some((h) => h.start >= r.end && h.end <= nxt.start);
    return !(marker && !kwBetween);
  });
  // "46 nahi hai" → missing
  for (const r of refs) {
    let j = r.end;
    while (['wala', 'daant', 'tooth', 'bhi', 'to', 'toh'].includes(tokens[j] ?? '')) j++;
    if (tokens[j] === 'nahi' && (tokens[j + 1] === 'hai' || tokens[j + 1] === undefined || tokens[j + 1] === ',')) hits.push({ start: j, end: j + 1, status: 'missing' });
  }
  // group refs joined by "aur"/"and"/","
  const groups: ToothRef[][] = [];
  for (const r of refs) {
    const g = groups[groups.length - 1];
    if (g) {
      const prev = g[g.length - 1];
      const between = tokens.slice(prev.end, r.start);
      if (between.length <= 2 && between.every((t) => ['aur', 'and', ',', 'or', 'tooth', 'teeth'].includes(t))) { g.push(r); continue; }
    }
    groups.push([r]);
  }
  const ctx = groups.length ? null : contextTooth(recent, norm.raw, note);
  const acc = new Map<string, { ref: ToothRef | null; status?: ToothStatus; findings: string[]; procedures: string[] }>();
  const plan: Delta['plan'] = [];
  const loose: Delta['plan'] = [];
  for (const h of hits) {
    if (h.toothless) { if (h.procedure) loose.push({ procedure: h.procedure }); continue; }
    let target: ToothRef[] | null = null;
    const nextG = groups.find((g) => g[0].start >= h.end);
    const prevG = [...groups].reverse().find((g) => g[g.length - 1].end <= h.start);
    if (nextG && nextG[0].start - h.end <= 3 && tokens.slice(h.end, nextG[0].start).every((t) => CONNECTORS.has(t))) target = nextG;
    else if (prevG) target = prevG;
    else if (nextG) target = nextG;
    const teeth: Array<{ tooth: string; ref: ToothRef | null }> = target ? target.map((r) => ({ tooth: r.tooth, ref: r })) : ctx ? [{ tooth: ctx, ref: null }] : [];
    if (!teeth.length) { if (h.procedure) loose.push({ procedure: h.procedure }); continue; }
    for (const { tooth, ref } of teeth) {
      const a = acc.get(tooth) ?? { ref, findings: [], procedures: [] };
      if (h.status) a.status = strongerStatus(a.status, h.status);
      if (h.finding && !a.findings.includes(h.finding)) a.findings.push(h.finding);
      if (h.procedure && !a.procedures.includes(h.procedure)) a.procedures.push(h.procedure);
      acc.set(tooth, a);
    }
  }
  const teeth: Delta['teeth'] = [];
  for (const [tooth, a] of acc) {
    // "caries" alone is just a finding name when a more specific caries finding exists
    const findings = a.findings.includes('caries') && a.findings.some((f) => f !== 'caries' && f.endsWith('caries')) ? a.findings.filter((f) => f !== 'caries') : a.findings;
    teeth.push({ tooth, status: a.status, findings, explicit: a.ref ? a.ref.explicit : false, phrase: a.ref?.phrase });
    for (const p of a.procedures) plan.push({ tooth, procedure: p });
  }
  return { teeth, plan: [...plan, ...loose] };
}

// ---------- main ----------

const DOCTOR_COMPLAINT_MARKERS = /\b(?:complain\w*|c o|chief complaint|shikayat|patient (?:ko|says|reports|has)|presents with)\b/;

export function rulesDelta(input: SegmentInput, now: Date = new Date()): { delta: Delta; speaker: Speaker; norm: Norm } {
  const norm = normalize(input.text);
  const speaker = inferSpeaker(norm, input.mode, input.speakerHint);
  const delta = emptyDelta();
  if (!norm.tokens.length) return { delta, speaker, norm };

  const al = extractAllergies(norm);
  delta.allergies = al.allergies;
  if (al.noneKnown && !input.note.allergies.length) delta.notes.push('No known allergies');

  const text = words(norm).join(' ');
  const wantsComplaint = speaker === 'patient' || DOCTOR_COMPLAINT_MARKERS.test(text) || (speaker === 'unknown' && COMPLAINT_WORDS.test(text));
  if (wantsComplaint && !al.allergies.length) {
    const prev = input.note.chiefComplaint;
    if (prev && prev.confidence < 1 && prev.source && speaker === 'patient') {
      const combined = `${prev.source} , ${input.text}`;
      const value = extractComplaint(normalize(combined));
      if (value) { delta.complaint = value; delta.complaintSource = combined; }
    } else {
      const value = extractComplaint(norm);
      if (value && !(prev && prev.confidence >= 1 && prev.value.toLowerCase().includes(value.toLowerCase()))) {
        delta.complaint = prev && prev.confidence >= 1 ? `${prev.value}; ${value}` : value;
      }
    }
  }
  // Patient speech never creates tooth findings, plan items or prescriptions.
  if (speaker === 'patient') return { delta, speaker, norm };

  const corr = correctionOnly(norm, input.note, input.recent);
  if (corr) {
    Object.assign(delta, corr);
    return { delta, speaker, norm };
  }

  const { hits, orphan } = findPrescriptions(norm);
  const drugTokenIdx = new Set<number>();
  for (const h of hits) for (let k = h.match.start; k < h.match.end; k++) drugTokenIdx.add(k);
  // numbers inside a prescription span are doses, not teeth
  const rxNumbers = new Set<number>();
  for (const h of hits) for (let k = h.match.end; k < h.end; k++) if (isNumberToken(norm.tokens[k])) rxNumbers.add(k);

  const tp = teethAndPlan(norm, input.note, input.recent, drugTokenIdx, rxNumbers);
  delta.teeth = tp.teeth;
  delta.plan = tp.plan;
  delta.prescriptions = hits.map((h) => ({ drug: h.drug, dose: h.dose, frequency: h.frequency, duration: h.duration, previous: h.previous, fuzzy: h.match.fuzzy }));
  if (orphan) {
    const lead = words(norm)[0];
    delta.rxUpdate = { dose: orphan.dose, frequency: orphan.frequency, duration: orphan.duration, previous: orphan.previous, correction: CORRECTION_MARKERS.has(lead) };
  }
  const nv = extractNextVisit(norm, now);
  if (nv) delta.nextVisit = nv.value;
  return { delta, speaker, norm };
}
