// Note helpers: input sanitising, ids, change labels, and merging an extraction delta into the note.
import {
  TOOTH_STATUS_LABEL,
  emptyNote,
  type Change,
  type DentalNote,
  type PlanItem,
  type Prescription,
  type TextField,
  type ToothEntry,
  type ToothStatus,
} from '../../../shared/types.ts';
import { lookupDrug } from './drugs.ts';
import { doubtAsk, isDoubtAsk, type Doubt } from './negation.ts';
import { applyRxSafety, applyToothSafety, computeAlerts } from './safety.ts';
import { isValidFdi } from './teeth.ts';

export const STATUSES = new Set<ToothStatus>(Object.keys(TOOTH_STATUS_LABEL) as ToothStatus[]);

// ---------- sanitising ----------

const str = (v: unknown, max = 300): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);
const num01 = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);

function conf<T extends object>(src: Record<string, unknown>, base: T): T & { confidence: number; needsConfirm: boolean; ask?: string; source?: string } {
  const out = { ...base, confidence: num01(src.confidence, 0.8), needsConfirm: src.needsConfirm === true } as T & { confidence: number; needsConfirm: boolean; ask?: string; source?: string };
  const ask = str(src.ask);
  const source = str(src.source, 1000);
  if (ask) out.ask = ask;
  if (source) out.source = source;
  return out;
}

function textField(v: unknown): TextField | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const value = str(o.value, 500);
  if (!value) return null;
  const tf: TextField = conf(o, { value });
  const prev = str(o.previous, 500);
  if (prev) tf.previous = prev;
  return tf;
}

/** Defensive copy of a client-supplied note: unknown or malformed fields are dropped. */
export function sanitizeNote(input: unknown): DentalNote {
  const note = emptyNote();
  if (!input || typeof input !== 'object') return note;
  const n = input as Record<string, unknown>;
  note.chiefComplaint = textField(n.chiefComplaint);
  note.nextVisit = textField(n.nextVisit);
  if (n.teeth && typeof n.teeth === 'object') {
    for (const [k, v] of Object.entries(n.teeth as Record<string, unknown>)) {
      if (!isValidFdi(k) || !v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      const status = STATUSES.has(o.status as ToothStatus) ? (o.status as ToothStatus) : 'healthy';
      const findings = Array.isArray(o.findings) ? o.findings.filter((f): f is string => typeof f === 'string').map((f) => f.slice(0, 80)) : [];
      note.teeth[k] = conf(o, { tooth: k, status, findings });
    }
  }
  if (Array.isArray(n.plan)) {
    for (const v of n.plan) {
      if (!v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      const procedure = str(o.procedure, 120);
      if (!procedure) continue;
      const p: PlanItem = conf(o, { id: str(o.id, 60) || newId('plan', note), procedure });
      const tooth = str(o.tooth, 4);
      if (tooth && isValidFdi(tooth)) p.tooth = tooth;
      note.plan.push(p);
    }
  }
  if (Array.isArray(n.prescriptions)) {
    for (const v of n.prescriptions) {
      if (!v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      const drug = str(o.drug, 120);
      if (!drug) continue;
      const rx: Prescription = conf(o, { id: str(o.id, 60) || newId('rx', note), drug });
      for (const f of ['dose', 'frequency', 'duration', 'previous'] as const) {
        const s = str(o[f], 120);
        if (s) rx[f] = s;
      }
      note.prescriptions.push(rx);
    }
  }
  if (Array.isArray(n.alertsAcknowledged)) {
    const ack = n.alertsAcknowledged.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 500));
    if (ack.length) note.alertsAcknowledged = ack;
  }
  for (const f of ['allergies', 'notes', 'alerts'] as const) {
    if (Array.isArray(n[f])) note[f] = (n[f] as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 500));
  }
  return note;
}

let idCounter = 0;
export function newId(prefix: string, note: DentalNote): string {
  const used = new Set([...note.plan.map((p) => p.id), ...note.prescriptions.map((r) => r.id)]);
  let id: string;
  do {
    idCounter = (idCounter + 1) % 1_000_000;
    id = `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}`;
  } while (used.has(id));
  return id;
}

// ---------- labels ----------

export function toothLabel(e: ToothEntry): string {
  const status = TOOTH_STATUS_LABEL[e.status].toLowerCase();
  const parts = e.findings.filter((f) => f.toLowerCase() !== status);
  if (e.status === 'healthy' && parts.length) return `${e.tooth}: ${parts.join(' — ')}`; // "damaged — healthy" makes no sense
  return `${e.tooth}: ${[...parts, status].join(' — ')}`;
}
export function planText(p: PlanItem): string {
  return `${p.procedure}${p.tooth ? ` on ${p.tooth}` : ''}`;
}
export function rxText(r: Prescription): string {
  return [r.dose ? `${r.drug} ${r.dose}` : r.drug, r.frequency?.toLowerCase(), r.duration].filter(Boolean).join(', ');
}

export const toothChange = (e: ToothEntry): Change => ({ kind: 'tooth', key: e.tooth, label: toothLabel(e), needsConfirm: e.needsConfirm });
export const planChange = (p: PlanItem, prefix = 'Plan: '): Change => ({ kind: 'plan', key: p.id, label: prefix + planText(p), needsConfirm: p.needsConfirm });
export const rxChange = (r: Prescription, prefix = 'Rx: '): Change => ({ kind: 'rx', key: r.id, label: prefix + rxText(r), needsConfirm: r.needsConfirm });

// ---------- delta ----------

export interface ToothDelta { tooth: string; status?: ToothStatus; findings: string[]; explicit: boolean; phrase?: string }
export interface PlanDelta { tooth?: string; procedure: string }
export interface RxDelta {
  drug: string; dose?: string; frequency?: string; duration?: string; previous?: string;
  fuzzy: boolean; unknown?: boolean; doseGuess?: boolean;
}
export interface RxUpdate { dose?: string; frequency?: string; duration?: string; previous?: string; correction: boolean }
export interface Delta {
  complaint?: string | null;
  /** Combined patient text the complaint was built from (defaults to this segment). */
  complaintSource?: string;
  teeth: ToothDelta[];
  plan: PlanDelta[];
  prescriptions: RxDelta[];
  rxUpdate?: RxUpdate | null;
  renames: Array<{ from: string; to: string; explicit: boolean; phrase?: string }>;
  allergies: string[];
  nextVisit?: string | null;
  notes: string[];
  removeNotes?: string[];
  /** The line held a "no" or was a question: everything recorded from it must be confirmed. */
  doubt?: Doubt | null;
  /** Clearly negated procedures: a matching plan already in the note is questioned. */
  negatedPlan?: Array<{ tooth?: string; procedure: string }>;
  /** Drugs the doctor said not to give: a matching prescription is questioned. */
  stopRx?: string[];
}

export function emptyDelta(): Delta {
  return { teeth: [], plan: [], prescriptions: [], renames: [], allergies: [], notes: [] };
}

const PRIORITY: ToothStatus[] = ['missing', 'extraction_planned', 'rct_planned', 'crown_planned', 'caries', 'crown', 'rct_done', 'filled', 'healthy'];
export function strongerStatus(a: ToothStatus | undefined, b: ToothStatus | undefined): ToothStatus | undefined {
  if (!a) return b;
  if (!b) return a;
  return PRIORITY.indexOf(a) <= PRIORITY.indexOf(b) ? a : b;
}

/** Move a tooth entry (and its plan items) to a new number. Returns false if the source is missing. */
export function moveTooth(note: DentalNote, from: string, to: string, explicit: boolean, phrase?: string): boolean {
  const e = note.teeth[from];
  if (!e || from === to) return false;
  delete note.teeth[from];
  const target = note.teeth[to];
  const moved: ToothEntry = { ...e, tooth: to, confidence: explicit ? 0.95 : 0.7 };
  if (target) {
    moved.status = strongerStatus(target.status, e.status) ?? e.status;
    moved.findings = [...new Set([...target.findings, ...e.findings])];
  }
  note.teeth[to] = moved;
  for (const p of note.plan) if (p.tooth === from) p.tooth = to;
  applyToothSafety(note, to, phrase);
  return true;
}

function sameDrug(a: string, b: string): boolean {
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const da = lookupDrug(a);
  const db = lookupDrug(b);
  return !!da && !!db && da.key === db.key && a.split(' ')[0].toLowerCase() === b.split(' ')[0].toLowerCase();
}

/** Merge a delta into note (mutates). Returns the changes. */
export function applyDelta(note: DentalNote, delta: Delta, source: string): Change[] {
  const changes: Change[] = [];
  const src = source.trim().slice(0, 300);

  for (const r of delta.renames) {
    if (moveTooth(note, r.from, r.to, r.explicit, r.phrase)) changes.push({ ...toothChange(note.teeth[r.to]), label: `Tooth ${r.from} → ${r.to}` });
  }

  const touchedRx = new Set<string>();
  const newPlan = new Set<string>();
  const touchedTeeth = new Map<string, string | undefined>();
  for (const td of delta.teeth) {
    const ex = note.teeth[td.tooth];
    let status = td.status ?? ex?.status ?? 'healthy';
    if (td.status === 'healthy' && ex && ex.status !== 'healthy') status = ex.status;
    const confidence = Math.max(ex?.confidence ?? 0, td.explicit ? 0.95 : 0.7);
    const entry: ToothEntry = {
      tooth: td.tooth,
      status,
      findings: [...new Set([...(ex?.findings ?? []), ...td.findings])],
      confidence,
      needsConfirm: ex?.needsConfirm ?? false,
      source: src,
    };
    if (ex?.ask) entry.ask = ex.ask;
    note.teeth[td.tooth] = entry;
    touchedTeeth.set(td.tooth, td.phrase);
  }

  for (const pd of delta.plan) {
    const exists = note.plan.find((p) => p.procedure.toLowerCase() === pd.procedure.toLowerCase() && p.tooth === pd.tooth);
    if (exists) continue;
    const t = pd.tooth ? note.teeth[pd.tooth] : undefined;
    const item: PlanItem = { id: newId('plan', note), procedure: pd.procedure, confidence: t ? Math.min(0.9, t.confidence) : 0.85, needsConfirm: false, source: src };
    if (pd.tooth) item.tooth = pd.tooth;
    note.plan.push(item);
    newPlan.add(item.id);
    changes.push(planChange(item));
    if (pd.tooth && !touchedTeeth.has(pd.tooth)) touchedTeeth.set(pd.tooth, undefined);
  }

  for (const [tooth, phrase] of touchedTeeth) {
    const before = note.teeth[tooth];
    if (!before) continue;
    const wasConfirm = before.needsConfirm;
    applyToothSafety(note, tooth, phrase ?? undefined);
    if (!delta.teeth.some((t) => t.tooth === tooth) && wasConfirm === before.needsConfirm) continue;
    changes.unshift(toothChange(before));
  }

  for (const rd of delta.prescriptions) {
    const ex = note.prescriptions.find((r) => sameDrug(r.drug, rd.drug));
    if (ex) {
      const oldDose = ex.dose;
      if (rd.dose) ex.dose = rd.dose;
      if (rd.frequency) ex.frequency = rd.frequency;
      if (rd.duration) ex.duration = rd.duration;
      if (rd.previous) ex.previous = rd.previous;
      else if (oldDose && rd.dose && oldDose !== rd.dose) ex.previous = oldDose;
      ex.source = src;
      touchedRx.add(ex.id);
      applyRxSafety(ex, { fuzzy: rd.fuzzy && ex.confidence < 1, unknown: rd.unknown, doseChanged: oldDose !== ex.dose, doseGuess: rd.doseGuess });
      changes.push(rxChange(ex));
    } else {
      const rx: Prescription = { id: newId('rx', note), drug: rd.drug, confidence: 0.9, needsConfirm: false, source: src };
      if (rd.dose) rx.dose = rd.dose;
      if (rd.frequency) rx.frequency = rd.frequency;
      if (rd.duration) rx.duration = rd.duration;
      if (rd.previous) rx.previous = rd.previous;
      applyRxSafety(rx, { fuzzy: rd.fuzzy, unknown: rd.unknown, doseChanged: true, doseGuess: rd.doseGuess });
      note.prescriptions.push(rx);
      touchedRx.add(rx.id);
      changes.push(rxChange(rx));
    }
  }

  if (delta.rxUpdate && note.prescriptions.length) {
    const u = delta.rxUpdate;
    const rx = note.prescriptions[note.prescriptions.length - 1];
    const oldDose = rx.dose;
    let changed = false;
    for (const f of ['dose', 'frequency', 'duration'] as const) {
      const v = u[f];
      if (!v || rx[f] === v) continue;
      if (rx[f] && !u.correction) continue;
      if (rx[f]) rx.previous = rx[f];
      rx[f] = v;
      changed = true;
    }
    if (changed) {
      if (u.previous && !rx.previous) rx.previous = u.previous;
      applyRxSafety(rx, { doseChanged: oldDose !== rx.dose });
      changes.push(rxChange(rx));
    }
  }

  // ---- doubt: nothing from a line with a "no" or a question is saved without the doctor's answer
  const flag = (x: { needsConfirm: boolean; ask?: string }, ask: string): void => {
    if (x.needsConfirm && !isDoubtAsk(x.ask)) return; // already being asked about something more specific
    x.needsConfirm = true;
    x.ask = ask;
  };
  const relabel = (): void => {
    for (const c of changes) {
      if (c.kind === 'tooth' && note.teeth[c.key]) c.needsConfirm = note.teeth[c.key].needsConfirm;
      if (c.kind === 'plan') c.needsConfirm = note.plan.find((p) => p.id === c.key)?.needsConfirm ?? c.needsConfirm;
      if (c.kind === 'rx') c.needsConfirm = note.prescriptions.find((r) => r.id === c.key)?.needsConfirm ?? c.needsConfirm;
    }
  };
  if (delta.doubt) {
    for (const tooth of touchedTeeth.keys()) {
      const e = note.teeth[tooth];
      if (e) flag(e, doubtAsk(delta.doubt, `Tooth ${toothLabel(e).replace(':', ',')}`));
    }
    for (const p of note.plan) if (newPlan.has(p.id) && !(p.tooth && note.teeth[p.tooth]?.needsConfirm)) flag(p, doubtAsk(delta.doubt, planText(p)));
    for (const r of note.prescriptions) if (touchedRx.has(r.id)) flag(r, doubtAsk(delta.doubt, rxText(r)));
  }
  for (const np of delta.negatedPlan ?? []) {
    for (const p of note.plan) {
      if (newPlan.has(p.id) || p.procedure.toLowerCase() !== np.procedure.toLowerCase() || (np.tooth && p.tooth !== np.tooth)) continue;
      p.needsConfirm = true;
      p.ask = `You said no ${p.procedure.toLowerCase()}${p.tooth ? ` on ${p.tooth}` : ''}. Keep it in the plan?`;
      changes.push(planChange(p, 'Check plan: '));
    }
  }
  for (const drug of delta.stopRx ?? []) {
    for (const r of note.prescriptions) {
      if (touchedRx.has(r.id) || !sameDrug(r.drug.split(' ')[0], drug.split(' ')[0])) continue;
      r.needsConfirm = true;
      r.ask = `You said not to give ${r.drug}. Keep it in the prescription?`;
      changes.push(rxChange(r, 'Check Rx: '));
    }
  }
  relabel();

  if (delta.removeNotes?.length) note.notes = note.notes.filter((n) => !delta.removeNotes!.includes(n));

  for (const a of delta.allergies) {
    if (note.allergies.some((x) => x.toLowerCase() === a.toLowerCase())) continue;
    note.allergies.push(a);
    changes.push({ kind: 'allergy', key: a, label: `Allergy: ${a}`, needsConfirm: false });
  }

  if (delta.complaint) {
    const prev = note.chiefComplaint;
    if (!prev || prev.value !== delta.complaint) {
      note.chiefComplaint = { value: delta.complaint, confidence: 0.8, needsConfirm: false, source: (delta.complaintSource ?? src).slice(0, 1000) };
      changes.push({ kind: 'complaint', key: 'chiefComplaint', label: `Complaint: ${delta.complaint}`, needsConfirm: false });
    }
  }

  if (delta.nextVisit && note.nextVisit?.value !== delta.nextVisit) {
    note.nextVisit = { value: delta.nextVisit, confidence: 0.9, needsConfirm: false, source: src };
    changes.push({ kind: 'nextVisit', key: 'nextVisit', label: `Next visit: ${delta.nextVisit}`, needsConfirm: false });
  }

  for (const n of delta.notes) {
    if (note.notes.includes(n)) continue;
    note.notes.push(n);
    changes.push({ kind: 'note', key: String(note.notes.length - 1), label: `Note: ${n}`, needsConfirm: false });
  }
  return changes;
}

/** Recompute alerts and append alert changes (raised / cleared). */
export function finalizeNote(note: DentalNote, changes: Change[]): void {
  const before = new Set(note.alerts);
  note.alerts = computeAlerts(note);
  const ack = (note.alertsAcknowledged ?? []).filter((a) => note.alerts.includes(a));
  if (ack.length) note.alertsAcknowledged = ack;
  else delete note.alertsAcknowledged;
  const after = new Set(note.alerts);
  for (const a of after) if (!before.has(a)) changes.push({ kind: 'alert', key: a, label: `Alert: ${a}`, needsConfirm: false });
  for (const a of before) if (!after.has(a)) changes.push({ kind: 'alert', key: a, label: `Alert cleared: ${a}`, needsConfirm: false });
}
