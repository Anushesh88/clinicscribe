// Pure note edits the client makes itself (tap Confirm / Edit in Review, click a tooth).
import { alertIsAbout, alertKeptNote, FDI_LOWER, FDI_UPPER, TOOTH_STATUS_LABEL } from '../../../shared/types.ts';
import type { Change, ChangeKind, DentalNote, ToothEntry, ToothStatus } from '../../../shared/types.ts';

const ALL_FDI = new Set([...FDI_UPPER, ...FDI_LOWER]);

export function isFdi(t: string): boolean {
  return ALL_FDI.has(t.trim());
}

/** Reading order for lists: 11..18, 21..28, 31..38, 41..48. */
export function sortTeeth(keys: string[]): string[] {
  return [...keys].sort((a, b) => Number(a) - Number(b));
}

export const KIND_LABEL: Record<ChangeKind, string> = {
  tooth: 'Tooth',
  plan: 'Treatment plan',
  rx: 'Prescription',
  complaint: 'Chief complaint',
  nextVisit: 'Next visit',
  note: 'Note',
  allergy: 'Allergy',
  alert: 'Alert',
};

interface Confirmable {
  needsConfirm: boolean;
  confidence: number;
  ask?: string;
}

/** Marks an item as confirmed by the doctor. */
function settle<T extends Confirmable>(x: T): T {
  const c = { ...x, needsConfirm: false, confidence: 1 };
  delete (c as Confirmable).ask;
  return c;
}

function splitList(s: string): string[] {
  return s
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function confirmItem(note: DentalNote, kind: ChangeKind, key: string): DentalNote {
  switch (kind) {
    case 'complaint':
      return note.chiefComplaint ? { ...note, chiefComplaint: settle(note.chiefComplaint) } : note;
    case 'nextVisit':
      return note.nextVisit ? { ...note, nextVisit: settle(note.nextVisit) } : note;
    case 'tooth': {
      const t = note.teeth[key];
      return t ? { ...note, teeth: { ...note.teeth, [key]: settle(t) } } : note;
    }
    case 'plan':
      return { ...note, plan: note.plan.map((p) => (p.id === key ? settle(p) : p)) };
    case 'rx':
      return { ...note, prescriptions: note.prescriptions.map((r) => (r.id === key ? settle(r) : r)) };
    case 'alert': {
      // "Keep anyway": recorded in the note as the doctor's decision
      const kept = alertKeptNote(key);
      return {
        ...note,
        alertsAcknowledged: [...new Set([...(note.alertsAcknowledged ?? []), key])],
        notes: note.notes.includes(kept) ? note.notes : [...note.notes, kept],
      };
    }
    default:
      return note;
  }
}

/** Manual status from clicking a tooth on the chart. */
export function setToothStatus(note: DentalNote, tooth: string, status: ToothStatus): DentalNote {
  const teeth = { ...note.teeth };
  const existing = teeth[tooth];
  if (status === 'healthy' && (!existing || existing.findings.length === 0)) {
    delete teeth[tooth];
  } else {
    const base: ToothEntry = existing ?? { tooth, status, findings: [], confidence: 1, needsConfirm: false };
    teeth[tooth] = settle({ ...base, tooth, status, source: 'Set manually on the chart' });
  }
  return { ...note, teeth };
}

export interface EditValues {
  tooth?: string;
  status?: ToothStatus;
  findings?: string;
  procedure?: string;
  drug?: string;
  dose?: string;
  frequency?: string;
  duration?: string;
  value?: string;
}

/** Current values for the inline editor. */
export function editorDefaults(note: DentalNote, kind: ChangeKind, key: string): EditValues {
  switch (kind) {
    case 'tooth': {
      const t = note.teeth[key];
      return t ? { tooth: t.tooth, status: t.status, findings: t.findings.join(', ') } : { tooth: key };
    }
    case 'plan': {
      const p = note.plan.find((x) => x.id === key);
      return p ? { procedure: p.procedure, tooth: p.tooth ?? '' } : {};
    }
    case 'rx': {
      const r = note.prescriptions.find((x) => x.id === key);
      return r ? { drug: r.drug, dose: r.dose ?? '', frequency: r.frequency ?? '', duration: r.duration ?? '' } : {};
    }
    case 'complaint':
      return { value: note.chiefComplaint?.value ?? '' };
    case 'nextVisit':
      return { value: note.nextVisit?.value ?? '' };
    default:
      return {};
  }
}

function opt(s: string | undefined): string | undefined {
  const t = s?.trim();
  return t ? t : undefined;
}

/** Applies an inline edit; the item counts as confirmed afterwards. */
export function editItem(
  note: DentalNote,
  kind: ChangeKind,
  key: string,
  v: EditValues,
): { note: DentalNote; changes: Change[] } {
  switch (kind) {
    case 'tooth': {
      const old = note.teeth[key];
      if (!old) return { note, changes: [] };
      const num = opt(v.tooth) && isFdi(v.tooth ?? '') ? (v.tooth as string).trim() : key;
      const teeth = { ...note.teeth };
      delete teeth[key];
      const entry = settle({
        ...old,
        tooth: num,
        status: v.status ?? old.status,
        findings: v.findings != null ? splitList(v.findings) : old.findings,
      });
      teeth[num] = entry;
      const plan = num !== key ? note.plan.map((p) => (p.tooth === key ? { ...p, tooth: num } : p)) : note.plan;
      const label = `${num}: ${TOOTH_STATUS_LABEL[entry.status]}${num !== key ? ` (was ${key})` : ''}`;
      return { note: { ...note, teeth, plan }, changes: [{ kind: 'tooth', key: num, label, needsConfirm: false }] };
    }
    case 'plan': {
      const plan = note.plan.map((p) =>
        p.id === key ? settle({ ...p, procedure: opt(v.procedure) ?? p.procedure, tooth: opt(v.tooth) }) : p,
      );
      const p = plan.find((x) => x.id === key);
      return {
        note: { ...note, plan },
        changes: p ? [{ kind: 'plan', key, label: `${p.procedure}${p.tooth ? ' on ' + p.tooth : ''}`, needsConfirm: false }] : [],
      };
    }
    case 'rx': {
      const prescriptions = note.prescriptions.map((r) => {
        if (r.id !== key) return r;
        const dose = opt(v.dose);
        const drug = opt(v.drug) ?? r.drug;
        let previous = r.previous;
        if (r.dose && dose !== r.dose) previous = r.dose;
        else if (drug !== r.drug) previous = r.drug;
        return settle({ ...r, drug, dose, frequency: opt(v.frequency), duration: opt(v.duration), previous });
      });
      const r = prescriptions.find((x) => x.id === key);
      const label = r ? [r.drug, r.dose, r.frequency, r.duration].filter(Boolean).join(', ') : '';
      return { note: { ...note, prescriptions }, changes: r ? [{ kind: 'rx', key, label, needsConfirm: false }] : [] };
    }
    case 'alert': {
      // "Remove medicine"
      const gone = note.prescriptions.filter((r) => alertIsAbout(key, r.drug));
      return {
        note: { ...note, prescriptions: note.prescriptions.filter((r) => !gone.includes(r)), alerts: note.alerts.filter((a) => a !== key) },
        changes: gone.map((r) => ({ kind: 'rx' as const, key: r.id, label: `Removed ${r.drug}`, needsConfirm: false })),
      };
    }
    case 'complaint':
    case 'nextVisit': {
      const field = kind === 'complaint' ? note.chiefComplaint : note.nextVisit;
      if (!field) return { note, changes: [] };
      const value = opt(v.value) ?? field.value;
      const next = settle({ ...field, value, previous: value !== field.value ? field.value : field.previous });
      const n = kind === 'complaint' ? { ...note, chiefComplaint: next } : { ...note, nextVisit: next };
      return { note: n, changes: [{ kind, key, label: value, needsConfirm: false }] };
    }
    default:
      return { note, changes: [] };
  }
}
