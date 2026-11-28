// Voice commands ("Scribe, …" during the consult; every utterance in Review) and Review answers with focus.
import {
  TOOTH_STATUS_LABEL,
  alertIsAbout,
  alertKeptNote,
  pendingConfirmations,
  type Change,
  type CommandAction,
  type CommandRequest,
  type CommandResponse,
  type DentalNote,
  type ToothStatus,
} from '../../../shared/types.ts';
import { extractComplaint } from './complaint.ts';
import { drugBaseName, findDrugByName, lookupDrug } from './drugs.ts';
import { applyDelta, emptyDelta, finalizeNote, moveTooth, newId, planChange, planText, rxChange, rxText, sanitizeNote, toothChange, toothLabel } from './note.ts';
import { capitalize, numberToWords, soundAlike } from './numbers.ts';
import { isNumberToken, normalize, words } from './normalize.ts';
import { isDoubtAsk, isNegator } from './negation.ts';
import { rulesDelta } from './rules.ts';
import { findDrugs, parseRxAttrs } from './rx.ts';
import { applyRxSafety, applyToothSafety, confirmTooth, extractAllergies, isDrugAsk, isNoDoseAsk, soundAlikeAsk } from './safety.ts';
import { findToothRefs, isValidFdi } from './teeth.ts';
import { extractNextVisit } from './visit.ts';

export const UNKNOWN_REPLY = "Sorry, I didn't get that. Try pause, resume, note, change or save.";
const HELP_TEXT = 'You can say: pause, resume, note followed by text, mark 46 missing, change 36 to 37, dose 625 mg, remove Augmentin, add follow-up after two weeks, read the plan, end consultation, or save.';

const YES = new Set(['haan', 'yes', 'yeah', 'yep', 'yup', 'correct', 'sahi', 'theek', 'ok', 'okay', 'right', 'confirm', 'confirmed', 'bilkul', 'sure', 'exactly', 'perfect', 'haanji']);
const NO = new Set(['nahi', 'no', 'nope', 'galat', 'wrong', 'incorrect', 'na', 'not']);
const FILLER = new Set(['ji', 'hai', 'doctor', 'sir', 'it', 'is', 'that', 'thats', 's', 'its', 'the', 'haan', 'bilkul', 'please', 'yeh', 'woh']);

const KEEP = new Set(['keep', 'rakho']);
const DROP = new Set(['remove', 'hatao', 'delete', 'cancel', 'drop', 'discard', 'stop', 'band']);

const isYes = (t: string[]) => t.length > 0 && t.some((w) => YES.has(w)) && t.every((w) => YES.has(w) || FILLER.has(w));
const isNoOnly = (t: string[]) => t.length > 0 && t.some((w) => NO.has(w)) && t.every((w) => NO.has(w) || FILLER.has(w) || w === 'sahi' || w === 'correct' || w === 'theek');
const stripNo = (t: string[]) => {
  let k = 0;
  while (k < t.length && (NO.has(t[k]) || FILLER.has(t[k]) || t[k] === 'sorry')) k++;
  return t.slice(k);
};

const STATUS_WORDS: Array<[RegExp, ToothStatus, string?]> = [
  [/\b(?:missing|gayab|absent|nahi hai|extracted)\b/, 'missing'],
  [/\b(?:rct|root canal) (?:done|completed|ho chuka|hua)\b/, 'rct_done'],
  [/\b(?:rct|root canal)\b/, 'rct_planned', 'Root canal treatment'],
  [/\b(?:extraction|nikalna|nikal)\b/, 'extraction_planned', 'Extraction'],
  [/\bcrown planned\b|\bcrown lagana\b/, 'crown_planned', 'Crown'],
  [/\b(?:crown|cap)\b/, 'crown'],
  [/\b(?:filled|filling)\b/, 'filled'],
  [/\b(?:caries|cavity|decay|keeda)\b/, 'caries'],
  [/\b(?:healthy|theek|normal|sound)\b/, 'healthy'],
];

interface Result { action: CommandAction; reply: string; changes: Change[]; readText?: string }
const result = (action: CommandAction, reply: string, changes: Change[] = [], readText?: string): Result => ({ action, reply, changes, readText });

function stripWake(text: string): string {
  return String(text ?? '').replace(/^[\s,.:;!?-]*(?:scribe|describe|script|स्क्राइब|स्क्राइप)\b[\s,.:;!?-]*/i, '').trim();
}

function targetRx(note: DentalNote, normText: string, focus: CommandRequest['focus']) {
  const ds = findDrugs(normalize(normText));
  if (ds.length) {
    const named = note.prescriptions.find((r) => lookupDrug(r.drug)?.key === ds[0].entry.key);
    if (named) return named;
  }
  if (focus?.kind === 'rx') {
    const f = note.prescriptions.find((r) => r.id === focus.key);
    if (f) return f;
  }
  return note.prescriptions[note.prescriptions.length - 1];
}

function unitOf(dose: string | undefined, drug: string): string {
  return /\b(mg|ml|g)\b/.exec(dose ?? '')?.[1] ?? lookupDrug(drug)?.unit ?? 'mg';
}

// ---------- read ----------

function readNote(note: DentalNote, what: string): string {
  const plan = note.plan.length ? `Plan: ${note.plan.map(planText).join('; ')}.` : 'No plan yet.';
  const rx = note.prescriptions.length ? `Prescriptions: ${note.prescriptions.map(rxText).join('. ')}.` : 'No prescriptions yet.';
  const teeth = Object.keys(note.teeth).length ? `Teeth: ${Object.values(note.teeth).map(toothLabel).join('; ')}.` : 'No teeth charted yet.';
  const allergies = note.allergies.length ? `Allergies: ${note.allergies.join(', ')}.` : 'No allergies recorded.';
  const next = note.nextVisit ? `${note.nextVisit.value}.` : 'No follow-up set.';
  if (/\bplan\b/.test(what)) return plan;
  if (/\b(?:prescription|prescriptions|rx|medicine|medicines|dawai|drugs?|tablet)\b/.test(what)) return rx;
  if (/\b(?:teeth|tooth|chart)\b/.test(what)) return teeth;
  if (/\ballerg/.test(what)) return allergies;
  if (/\b(?:follow up|next visit|review)\b/.test(what)) return next;
  if (/\b(?:pending|check|confirm)\b/.test(what)) {
    const p = pendingConfirmations(note);
    return p.length ? `${p.length} item${p.length === 1 ? '' : 's'} need your check: ${p.map((x) => x.ask).join(' ')}` : 'Nothing pending.';
  }
  const parts: string[] = [];
  if (note.chiefComplaint) parts.push(`Complaint: ${note.chiefComplaint.value}.`);
  parts.push(teeth, plan, rx, allergies);
  if (note.alerts.length) parts.push(`Alerts: ${note.alerts.join('; ')}.`);
  parts.push(next);
  if (note.notes.length) parts.push(`Notes: ${note.notes.join('; ')}.`);
  return parts.join(' ');
}

// ---------- focus (Review answers) ----------

function handleFocus(note: DentalNote, toks: string[], focus: NonNullable<CommandRequest['focus']>): Result | null {
  const rest = stripNo(toks);
  const hadNo = toks.some((t) => NO.has(t));
  if (focus.kind === 'alert') {
    if (!note.alerts.includes(focus.key)) return null;
    const keep = toks.some((t) => KEEP.has(t));
    const drop = toks.some((t) => DROP.has(t)) || isNoOnly(toks);
    // "don't keep" / "keep mat karo" is a no
    if (keep && !drop && !toks.some((_t, i) => isNegator(toks, i))) {
      note.alertsAcknowledged = [...new Set([...(note.alertsAcknowledged ?? []), focus.key])];
      if (!note.notes.includes(alertKeptNote(focus.key))) note.notes.push(alertKeptNote(focus.key));
      return result('confirm', 'Kept, and noted as your decision.', [{ kind: 'alert', key: focus.key, label: alertKeptNote(focus.key), needsConfirm: false }]);
    }
    if (drop || keep) {
      const named = findDrugs(normalize(toks.join(' ')))[0];
      const hit = note.prescriptions.filter((r) => alertIsAbout(focus.key, r.drug));
      if (!hit.length || (named && !hit.some((r) => lookupDrug(r.drug)?.key === named.entry.key))) return null;
      note.prescriptions = note.prescriptions.filter((r) => !hit.includes(r));
      return result('edit', `Removed ${drugBaseName(hit[0].drug)}.`, hit.map((r) => rxChange(r, 'Removed ')));
    }
    // a bare "haan" could answer either way
    if (isYes(toks)) return result('reject', 'Please say keep, or remove.');
    return null;
  }
  if (focus.kind === 'tooth') {
    const e = note.teeth[focus.key];
    if (!e) return null;
    if (isYes(toks)) { confirmTooth(e); return result('confirm', 'Confirmed.', [toothChange(e)]); }
    if (isNoOnly(toks)) return result('reject', isDoubtAsk(e.ask) ? `Okay. Say remove tooth ${e.tooth}, or say what to change.` : 'Okay. Which tooth?');
    const refs = findToothRefs(rest.length ? rest : toks);
    if (!refs.length) return null;
    const ref = refs[refs.length - 1];
    if (ref.tooth === e.tooth) { confirmTooth(e); return result('confirm', 'Confirmed.', [toothChange(e)]); }
    moveTooth(note, e.tooth, ref.tooth, ref.explicit, ref.phrase);
    const moved = note.teeth[ref.tooth];
    if (ref.explicit) confirmTooth(moved);
    return result('edit', moved.needsConfirm ? moved.ask ?? 'Changed.' : `Changed to ${ref.tooth}.`, [{ ...toothChange(moved), label: `Tooth ${focus.key} → ${ref.tooth}` }]);
  }
  if (focus.kind === 'rx') {
    const rx = note.prescriptions.find((r) => r.id === focus.key);
    if (!rx) return null;
    const wasDrugAsk = isDrugAsk(rx.ask);
    const keepAsk = !!rx.ask?.startsWith('You said not to give');
    if (keepAsk && (isNoOnly(toks) || toks.some((t) => DROP.has(t)))) {
      note.prescriptions = note.prescriptions.filter((r) => r !== rx);
      return result('edit', `Removed ${drugBaseName(rx.drug)}.`, [rxChange(rx, 'Removed ')]);
    }
    if (keepAsk && toks.some((t) => KEEP.has(t)) && !hadNo) {
      rx.needsConfirm = false;
      delete rx.ask;
      rx.confidence = 1;
      return result('confirm', 'Kept.', [rxChange(rx)]);
    }
    const confirmAll = (reply: string, action: CommandAction): Result => {
      rx.needsConfirm = false;
      delete rx.ask;
      rx.confidence = 0.9;
      const sa = soundAlikeAsk(rx);
      if (sa && wasDrugAsk) {
        rx.needsConfirm = true;
        rx.ask = sa;
        return result(action, `${reply} ${sa}`, [rxChange(rx)]);
      }
      rx.confidence = 1;
      return result(action, reply, [rxChange(rx)]);
    };
    if (wasDrugAsk) {
      if (isYes(toks)) return confirmAll('Confirmed.', 'confirm');
      if (isNoOnly(toks)) return result('reject', 'Okay. Which drug?');
      const d = findDrugByName(rest.join(' '));
      if (d && !d.fuzzy) {
        const form = rx.drug.split(' ').slice(1).join(' ');
        rx.drug = form && lookupDrug(rx.drug)?.form === form ? `${d.display} ${form}` : d.display;
        return confirmAll(`Changed to ${d.display}.`, 'edit');
      }
      return null;
    }
    const m = /^(\d+(?:\.\d+)?)/.exec(rx.dose ?? '');
    const current = m ? Number(m[1]) : null;
    const alt = current !== null ? soundAlike(current) : null;
    const nums = rest.filter((t) => isNumberToken(t)).map(Number);
    if (nums.length && current === null && isNoDoseAsk(rx.ask)) {
      rx.dose = `${nums[nums.length - 1]} ${unitOf(undefined, rx.drug)}`;
      return confirmAll(`Dose ${rx.dose}.`, 'edit');
    }
    if (nums.length && current !== null) {
      const n = nums[nums.length - 1];
      if (n === current) return confirmAll('Confirmed.', 'confirm');
      const old = rx.dose;
      rx.dose = `${n} ${unitOf(rx.dose, rx.drug)}`;
      if (old) rx.previous = old;
      return confirmAll(`Changed to ${rx.dose}.`, 'edit');
    }
    if (isNoOnly(toks) && isDoubtAsk(rx.ask)) return result('reject', `Okay. Say remove ${drugBaseName(rx.drug)}, or say the right dose.`);
    if (isNoOnly(toks) && isNoDoseAsk(rx.ask)) return result('reject', 'Okay. What is the dose?');
    if (isNoOnly(toks)) return result('reject', alt !== null ? 'Okay. What is the right dose?' : 'Okay. What should it be?');
    if (isYes(toks)) {
      if (alt !== null && current !== null && rx.ask === soundAlikeAsk(rx)) {
        return result('reject', `Please say the number. ${capitalize(numberToWords(current))} or ${numberToWords(alt)}?`);
      }
      return confirmAll('Confirmed.', 'confirm');
    }
    return null;
  }
  if (focus.kind === 'plan') {
    const p = note.plan.find((x) => x.id === focus.key);
    if (!p) return null;
    if (isYes(toks)) { p.needsConfirm = false; delete p.ask; p.confidence = 1; return result('confirm', 'Confirmed.', [planChange(p)]); }
    const keepAsk = !!p.ask?.startsWith('You said no ');
    if (keepAsk && (isNoOnly(toks) || toks.some((t) => DROP.has(t)))) {
      note.plan = note.plan.filter((x) => x !== p);
      const changes = [planChange(p, 'Removed plan: ')];
      revertPlanned(note, p.tooth, changes);
      return result('edit', `Removed ${planText(p)}.`, changes);
    }
    if (keepAsk && toks.some((t) => KEEP.has(t)) && !hadNo) { p.needsConfirm = false; delete p.ask; p.confidence = 1; return result('confirm', 'Kept.', [planChange(p)]); }
    if (isNoOnly(toks)) return result('reject', isDoubtAsk(p.ask) ? 'Okay. Say remove the plan, or say what it should be.' : 'Okay. Which procedure?');
    return null;
  }
  if (focus.kind === 'complaint' && note.chiefComplaint) {
    const c = note.chiefComplaint;
    if (isYes(toks)) { c.needsConfirm = false; delete c.ask; c.confidence = 1; return result('confirm', 'Confirmed.', [{ kind: 'complaint', key: 'chiefComplaint', label: `Complaint: ${c.value}`, needsConfirm: false }]); }
    if (isNoOnly(toks)) return result('reject', 'Okay. What is the complaint?');
    const v = extractComplaint(normalize(rest.join(' ')));
    if (v) {
      note.chiefComplaint = { value: v, previous: c.value, confidence: 1, needsConfirm: false, source: rest.join(' ') };
      return result('edit', 'Changed.', [{ kind: 'complaint', key: 'chiefComplaint', label: `Complaint: ${v}`, needsConfirm: false }]);
    }
    return null;
  }
  if (focus.kind === 'nextVisit' && note.nextVisit) {
    const nv = note.nextVisit;
    if (isYes(toks)) { nv.needsConfirm = false; delete nv.ask; nv.confidence = 1; return result('confirm', 'Confirmed.', [{ kind: 'nextVisit', key: 'nextVisit', label: `Next visit: ${nv.value}`, needsConfirm: false }]); }
    if (isNoOnly(toks)) return result('reject', 'Okay. When is the follow-up?');
    return null;
  }
  if (isYes(toks)) return result('confirm', 'Confirmed.');
  if (hadNo && isNoOnly(toks)) return result('reject', 'Okay. What should it be?');
  return null;
}

// ---------- removals ----------

function revertPlanned(note: DentalNote, tooth: string | undefined, changes: Change[]): void {
  if (!tooth) return;
  const e = note.teeth[tooth];
  if (!e || !['rct_planned', 'extraction_planned', 'crown_planned'].includes(e.status) || note.plan.some((p) => p.tooth === tooth)) return;
  e.status = e.findings.some((f) => f.includes('caries')) ? 'caries' : 'healthy';
  applyToothSafety(note, tooth);
  changes.push(toothChange(e));
}

const PROC_WORDS: Array<[RegExp, string]> = [
  [/\b(?:rct|root canal)\b/, 'Root canal treatment'], [/\bextraction\b/, 'Extraction'], [/\b(?:crown|cap)\b/, 'Crown'],
  [/\b(?:scaling|cleaning|safai)\b/, 'Scaling'], [/\bfilling\b/, 'Filling'], [/\bxray\b/, 'X-ray'], [/\bimplant\b/, 'Implant'],
];

function handleRemove(note: DentalNote, obj: string, focus: CommandRequest['focus']): Result | null {
  const changes: Change[] = [];
  const objNorm = normalize(obj);
  const objToks = words(objNorm);
  const drugs = findDrugs(objNorm);
  const fdi = objToks.find((t) => isValidFdi(t));
  if (drugs.length || (!fdi && findDrugByName(obj))) {
    const key = drugs[0]?.entry.key ?? findDrugByName(obj)?.entry.key;
    const hit = note.prescriptions.filter((r) => lookupDrug(r.drug)?.key === key);
    if (!hit.length) return result('unknown', `${drugs[0]?.display ?? capitalize(obj)} is not in the prescriptions.`);
    note.prescriptions = note.prescriptions.filter((r) => !hit.includes(r));
    for (const r of hit) changes.push(rxChange(r, 'Removed '));
    return result('edit', `Removed ${drugBaseName(hit[0].drug)}.`, changes);
  }
  const proc = PROC_WORDS.find(([re]) => re.test(objToks.join(' ')));
  if (proc || /\bplan\b/.test(objToks.join(' '))) {
    let items = note.plan.filter((p) => (!proc || p.procedure.startsWith(proc[1]) || p.procedure.includes(proc[1])) && (!fdi || p.tooth === fdi));
    if (!proc && focus?.kind === 'plan') items = note.plan.filter((p) => p.id === focus.key);
    if (!items.length) return result('unknown', 'There is no matching plan item.');
    note.plan = note.plan.filter((p) => !items.includes(p));
    for (const p of items) { changes.push(planChange(p, 'Removed plan: ')); revertPlanned(note, p.tooth, changes); }
    return result('edit', items.length === 1 ? `Removed ${planText(items[0])}.` : 'Removed the plan.', changes);
  }
  if (fdi) {
    const e = note.teeth[fdi];
    if (!e) return result('unknown', `Tooth ${fdi} is not in the note.`);
    delete note.teeth[fdi];
    changes.push({ kind: 'tooth', key: fdi, label: `Removed tooth ${fdi}`, needsConfirm: false });
    const plans = note.plan.filter((p) => p.tooth === fdi);
    note.plan = note.plan.filter((p) => p.tooth !== fdi);
    for (const p of plans) changes.push(planChange(p, 'Removed plan: '));
    return result('edit', `Removed tooth ${fdi}.`, changes);
  }
  const text = objToks.join(' ');
  if (/\b(?:follow up|next visit|review)\b/.test(text)) {
    note.nextVisit = null;
    return result('edit', 'Removed the follow-up.', [{ kind: 'nextVisit', key: 'nextVisit', label: 'Removed follow-up', needsConfirm: false }]);
  }
  if (/\bcomplaint\b/.test(text)) {
    note.chiefComplaint = null;
    return result('edit', 'Removed the complaint.', [{ kind: 'complaint', key: 'chiefComplaint', label: 'Removed complaint', needsConfirm: false }]);
  }
  if (/\ballerg/.test(text) || note.allergies.some((a) => text.includes(a.toLowerCase()))) {
    const a = note.allergies.find((x) => text.includes(x.toLowerCase())) ?? note.allergies[note.allergies.length - 1];
    if (!a) return result('unknown', 'No allergies recorded.');
    note.allergies = note.allergies.filter((x) => x !== a);
    return result('edit', `Removed ${a} allergy.`, [{ kind: 'allergy', key: a, label: `Removed allergy: ${a}`, needsConfirm: false }]);
  }
  if (/\bnote\b/.test(text) && note.notes.length) {
    const n = note.notes.pop()!;
    return result('edit', 'Removed the last note.', [{ kind: 'note', key: String(note.notes.length), label: `Removed note: ${n}`, needsConfirm: false }]);
  }
  if (/\b(?:last|prescription|medicine|rx)\b/.test(text) && note.prescriptions.length) {
    const r = note.prescriptions.pop()!;
    return result('edit', `Removed ${drugBaseName(r.drug)}.`, [rxChange(r, 'Removed ')]);
  }
  return null;
}

// ---------- main ----------

function statusFrom(text: string): [ToothStatus, string?] | null {
  for (const [re, s, proc] of STATUS_WORDS) if (re.test(text)) return [s, proc];
  return null;
}

function setToothStatus(note: DentalNote, tooth: string, status: ToothStatus, procedure: string | undefined, changes: Change[]): void {
  const ex = note.teeth[tooth];
  note.teeth[tooth] = { tooth, status, findings: ex?.findings ?? [], confidence: Math.max(ex?.confidence ?? 0, 0.95), needsConfirm: false };
  if (procedure && !note.plan.some((p) => p.tooth === tooth && p.procedure === procedure)) {
    const p = { id: newId('plan', note), tooth, procedure, confidence: 0.95, needsConfirm: false };
    note.plan.push(p);
    changes.push(planChange(p));
  }
  applyToothSafety(note, tooth);
  changes.unshift(toothChange(note.teeth[tooth]));
}

export function runCommandRules(req: CommandRequest, now: Date = new Date()): CommandResponse {
  const note = sanitizeNote(req.note);
  const raw = stripWake(req.text);
  const norm = normalize(raw);
  let toks = words(norm);
  while (toks[0] === 'scribe') toks = toks.slice(1);
  const text = toks.join(' ');
  const focus = req.focus && typeof req.focus === 'object' && typeof req.focus.key === 'string' ? req.focus : null;
  const r = dispatch(note, raw, toks, text, focus, now) ?? result('unknown', UNKNOWN_REPLY);
  finalizeNote(note, r.changes);
  const resp: CommandResponse = { action: r.action, note, reply: r.reply, changes: r.changes, engine: 'rules' };
  if (r.readText !== undefined) resp.readText = r.readText;
  return resp;
}

function dispatch(note: DentalNote, raw: string, toks: string[], text: string, focus: CommandRequest['focus'], now: Date): Result | null {
  if (!toks.length) return null;
  if (focus) {
    const f = handleFocus(note, toks, focus);
    if (f) return f;
  }
  if (/^(?:help|madad|commands?)\b/.test(text)) return result('read', HELP_TEXT, [], HELP_TEXT);
  if (/\bend (?:the )?consultation\b|\bconsultation (?:khatam|end)\b/.test(text)) {
    const n = pendingConfirmations(note).length;
    const t = `Done. ${n} item${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} your check.`;
    return result('read', t, [], t);
  }
  if (/^save\b/.test(text)) {
    const n = pendingConfirmations(note).length;
    const t = n ? `${n} item${n === 1 ? '' : 's'} still need${n === 1 ? 's' : ''} your check.` : 'Ready to save.';
    return result('read', t, [], t);
  }
  // read
  if (/^(?:read|padho|batao|tell me|what is|whats|summary)\b/.test(text) || /\b(?:padho|batao|read)$/.test(text)) {
    const t = readNote(note, text);
    return result('read', t, [], t);
  }
  // note
  if (/^(?:note|notes|nota|likho)\b/.test(text)) {
    const body = raw.replace(/^[\s,.:;!?-]*(?:note|notes|nota|likho|नोट)\s*(?:karo|kijiye|down|that)?\s*[:,.-]?\s*/i, '').trim();
    if (!body) return result('unknown', UNKNOWN_REPLY);
    const delta = emptyDelta();
    delta.notes.push(capitalize(body));
    delta.allergies = extractAllergies(normalize(body)).allergies;
    const changes = applyDelta(note, delta, body);
    return result('note', delta.allergies.length ? `Noted. ${delta.allergies.join(', ')} allergy added.` : 'Noted.', changes);
  }
  // remove
  let m = /^(?:remove|delete|cancel|hatao|drop|discard)\b (.+)$/.exec(text) ?? /^(.+?) (?:hatao|remove|delete|cancel)(?: karo| kar do| do| kijiye)?$/.exec(text);
  if (m) return handleRemove(note, m[1], focus) ?? result('unknown', UNKNOWN_REPLY);
  const changes: Change[] = [];
  // dose / frequency / duration
  m = /\b(dose|frequency|duration)\b(?: (?:to|ko|is|should be|karo))? (.+)$/.exec(text);
  if (m) {
    const rx = targetRx(note, text, focus);
    if (!rx) return result('unknown', 'There is no prescription to change.');
    const t = normalize(m[2]).tokens;
    const a = parseRxAttrs(t, 0, t.length, unitOf(rx.dose, rx.drug), 0);
    const field = m[1] === 'dose' ? 'dose' : m[1] === 'frequency' ? 'frequency' : 'duration';
    const v = a[field];
    if (!v) return result('unknown', UNKNOWN_REPLY);
    const old = rx[field];
    if (old && old !== v) rx.previous = old;
    rx[field] = v;
    rx.confidence = Math.min(rx.confidence, 0.95);
    applyRxSafety(rx, { doseChanged: field === 'dose' });
    return result('edit', 'Changed.', [rxChange(rx)]);
  }
  // change A to B / "36 ko 37 karo" / "36 nahi 37"
  m = /^(?:change|replace|correct|badlo|make)\b(?: tooth)? (.+?) (?:to|into|with|as|se|ko) (?:tooth )?(.+)$/.exec(text) ??
    /^(?:tooth )?(\d+) ko (?:tooth )?(\d+)(?: karo| kar do| kijiye| badlo)?$/.exec(text) ?? /^(\d{2}) nahi (\d{2})$/.exec(text);
  if (m) {
    const [a, b] = [m[1].trim(), m[2].trim()];
    if (isValidFdi(a) && note.teeth[a] && isValidFdi(b)) {
      moveTooth(note, a, b, true);
      return result('edit', 'Changed.', [{ ...toothChange(note.teeth[b]), label: `Tooth ${a} → ${b}` }]);
    }
    if (isValidFdi(a) && note.teeth[a]) {
      const st = statusFrom(b);
      if (st) { setToothStatus(note, a, st[0], st[1], changes); return result('edit', 'Changed.', changes); }
    }
    if (isNumberToken(a) && /^\d/.test(b)) {
      const rx = note.prescriptions.find((r) => (r.dose ?? '').startsWith(a + ' ')) ?? (focus?.kind === 'rx' ? note.prescriptions.find((r) => r.id === focus.key) : undefined);
      if (rx) {
        const t = normalize(b).tokens;
        const at = parseRxAttrs(t, 0, t.length, unitOf(rx.dose, rx.drug), 0);
        if (at.dose) {
          if (rx.dose) rx.previous = rx.dose;
          rx.dose = at.dose;
          applyRxSafety(rx, { doseChanged: true });
          return result('edit', 'Changed.', [rxChange(rx)]);
        }
      }
    }
    const da = findDrugByName(a);
    const db = findDrugByName(b);
    if (da && db && !db.fuzzy) {
      const rx = note.prescriptions.find((r) => lookupDrug(r.drug)?.key === da.entry.key);
      if (rx) {
        rx.previous = rx.drug;
        rx.drug = db.display;
        applyRxSafety(rx, { doseChanged: true });
        return result('edit', 'Changed.', [rxChange(rx)]);
      }
    }
    if (isValidFdi(a) && !note.teeth[a]) return result('unknown', `Tooth ${a} is not in the note.`);
  }
  // mark 46 missing / 46 missing hai
  m = /^(?:mark|set|make)(?: tooth)? (\d{2})(?: as| ko)? (.+)$/.exec(text) ?? /^(?:tooth )?(\d{2}) (?:ko )?(.+?)(?: hai| mark karo| karo| kar do)?$/.exec(text);
  if (m && isValidFdi(m[1])) {
    const st = statusFrom(m[2]);
    // "36 mein RCT nahi karna": never mark it; remove a matching plan if there is one
    if (st && st[0] !== 'missing' && toks.some((_t, i) => isNegator(toks, i))) {
      const p = note.plan.find((x) => x.tooth === m![1] && x.procedure === st[1]);
      if (!p) return result('unknown', `I heard a no, so tooth ${m[1]} was not changed.`);
      note.plan = note.plan.filter((x) => x !== p);
      changes.push(planChange(p, 'Removed plan: '));
      revertPlanned(note, m[1], changes);
      return result('edit', `Removed ${planText(p)}.`, changes);
    }
    if (st) {
      setToothStatus(note, m[1], st[0], st[1], changes);
      return result('edit', `Marked ${m[1]} ${TOOTH_STATUS_LABEL[st[0]].toLowerCase()}.`, changes);
    }
  }
  // confirm X
  m = /^(?:confirm|confirmed)\b (.+)$/.exec(text) ?? /^(.+?) (?:sahi hai|correct hai|is correct|confirm|confirmed)$/.exec(text);
  if (m) {
    const fdi = words(normalize(m[1])).find((t) => isValidFdi(t));
    if (fdi && note.teeth[fdi]) { confirmTooth(note.teeth[fdi]); return result('confirm', 'Confirmed.', [toothChange(note.teeth[fdi])]); }
    const d = findDrugByName(m[1]);
    const rx = d ? note.prescriptions.find((r) => lookupDrug(r.drug)?.key === d.entry.key) : undefined;
    if (rx) { rx.needsConfirm = false; delete rx.ask; rx.confidence = 1; return result('confirm', 'Confirmed.', [rxChange(rx)]); }
  }
  // follow-up
  if (/\b(?:follow up|review|next visit|recall)\b/.test(text)) {
    const nv = extractNextVisit(normalize(text), now);
    if (nv) {
      if (note.nextVisit) note.nextVisit = { ...note.nextVisit, previous: note.nextVisit.value, value: nv.value, confidence: 0.95, needsConfirm: false };
      else note.nextVisit = { value: nv.value, confidence: 0.95, needsConfirm: false, source: raw };
      return result('edit', `Added. ${nv.value}.`, [{ kind: 'nextVisit', key: 'nextVisit', label: `Next visit: ${nv.value}`, needsConfirm: false }]);
    }
  }
  // "add …" or any clinical dictation said as a command
  const body = /^(?:add|jodo)\b/.test(text) ? raw.replace(/^[\s,.:;!?-]*(?:add|jodo|ऐड|एड)\s*/i, '') : raw;
  const { delta } = rulesDelta({ text: body, note, mode: 'dictation', speakerHint: 'doctor' }, now);
  const ch = applyDelta(note, delta, body);
  if (ch.length) return result('edit', 'Added.', ch);
  return null;
}
