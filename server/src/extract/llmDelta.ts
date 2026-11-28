// LLM output → Delta, validated strictly, with safety decided by our own rules (never by the model).
import type { Speaker, ToothStatus } from '../../../shared/types.ts';
import { chatJson, type LlmConfig } from '../llm/client.ts';
import { buildExtractUser, EXTRACT_SYSTEM } from '../llm/prompts.ts';
import { findDrugByName, lookupDrug } from './drugs.ts';
import { emptyDelta, STATUSES, type Delta } from './note.ts';
import { capitalize } from './numbers.ts';
import type { Norm } from './normalize.ts';
import { findDrugs } from './rx.ts';
import type { SegmentInput } from './rules.ts';
import { findToothRefs, isValidFdi } from './teeth.ts';
import { followUpText } from './visit.ts';

const s = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  return t ? t.slice(0, max) : undefined;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 12) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function cleanDose(v: unknown): string | undefined {
  const d = s(v, 30);
  if (!d) return undefined;
  const m = /^(\d+(?:\.\d+)?)\s*(mg|ml|g|mcg|tablets?|capsules?)?$/i.exec(d);
  return m ? `${m[1]}${m[2] ? ' ' + m[2].toLowerCase() : ''}` : undefined;
}

export async function llmDelta(input: SegmentInput, rules: { delta: Delta; speaker: Speaker; norm: Norm }, cfg: LlmConfig, now: Date = new Date()): Promise<{ delta: Delta; speaker: Speaker }> {
  const out = obj(await chatJson(cfg, EXTRACT_SYSTEM, buildExtractUser(input)));
  const norm = rules.norm;
  let speaker: Speaker = rules.speaker;
  if (!input.speakerHint && input.mode !== 'dictation' && ['doctor', 'patient'].includes(out.speaker as string)) speaker = out.speaker as Speaker;
  const delta = emptyDelta();
  // allergies: union of model and rules (safety-critical, never dropped)
  const allergies = new Set(rules.delta.allergies);
  const settledByRules = rules.delta.notes.join(' | ').toLowerCase(); // denied, or only asked about
  for (const a of arr(out.allergies)) {
    const v = s(a, 40);
    if (v && !settledByRules.includes(`${v.toLowerCase()} allergy`)) allergies.add(capitalize(v));
  }
  delta.allergies = [...allergies];
  delta.notes = rules.delta.notes;
  delta.removeNotes = rules.delta.removeNotes;
  // a "no" or a question heard by the rules makes everything the model extracts from this line unconfirmed
  delta.doubt = rules.delta.doubt;
  delta.negatedPlan = rules.delta.negatedPlan;
  delta.stopRx = rules.delta.stopRx;
  const complaint = s(out.chiefComplaint, 200);
  if (complaint && (speaker !== 'doctor' || input.mode === 'dictation')) delta.complaint = capitalize(complaint);
  if (speaker === 'patient') return { delta, speaker };

  const refs = findToothRefs(norm.tokens);
  for (const t of arr(out.teeth)) {
    const o = obj(t);
    const tooth = s(o.tooth, 2);
    if (!tooth || !isValidFdi(tooth)) continue;
    const status = STATUSES.has(o.status as ToothStatus) ? (o.status as ToothStatus) : undefined;
    const findings = arr(o.findings).map((f) => s(f, 60)).filter((f): f is string => !!f).slice(0, 5);
    if (!status && !findings.length) continue;
    // explicit only if the number itself was said; otherwise it was inferred from position words
    const explicit = refs.some((r) => r.explicit && r.tooth === tooth);
    const pos = refs.find((r) => !r.explicit && r.tooth === tooth);
    delta.teeth.push({ tooth, status, findings, explicit, phrase: pos?.phrase });
  }
  for (const p of arr(out.plan)) {
    const o = obj(p);
    const procedure = s(o.procedure, 80);
    if (!procedure) continue;
    const tooth = s(o.tooth, 2);
    delta.plan.push(tooth && isValidFdi(tooth) ? { procedure: capitalize(procedure), tooth } : { procedure: capitalize(procedure) });
  }
  const heard = new Set(findDrugs(norm).filter((d) => !d.fuzzy).map((d) => d.entry.key));
  for (const r of arr(out.prescriptions)) {
    const o = obj(r);
    const drug = s(o.drug, 60);
    if (!drug) continue;
    const m = findDrugByName(drug);
    const entry = lookupDrug(drug) ?? m?.entry ?? null;
    // a drug name the rules did not hear clearly in this line must be confirmed
    const fuzzy = !!entry && (!heard.has(entry.key) || !!m?.fuzzy);
    if (entry && (delta.stopRx ?? []).some((x) => findDrugByName(x.split(' ')[0])?.entry.key === entry.key)) continue; // "mat lena"
    delta.prescriptions.push({
      drug: entry && m?.fuzzy ? m.display : capitalize(drug),
      dose: cleanDose(o.dose),
      frequency: s(o.frequency, 40),
      duration: s(o.duration, 40),
      fuzzy,
      unknown: !entry,
    });
  }
  const nv = obj(out.nextVisit);
  const amount = typeof nv.amount === 'number' && Number.isInteger(nv.amount) && nv.amount > 0 && nv.amount <= 365 ? nv.amount : null;
  const unit = nv.unit === 'day' || nv.unit === 'week' || nv.unit === 'month' ? nv.unit : null;
  if (amount && unit) delta.nextVisit = followUpText(amount, unit, now);
  return { delta, speaker };
}
