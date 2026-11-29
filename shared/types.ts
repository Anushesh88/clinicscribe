// ClinicScribe shared contract — used by both web (Vite) and server (Node type stripping).
// Rules: erasable TypeScript only (no enums / namespaces / parameter properties), no imports.

export type Lang = 'hi-IN' | 'en-IN' | 'ta-IN';
export type Speaker = 'doctor' | 'patient' | 'unknown';
export type ConsultMode = 'conversation' | 'dictation';
export type Engine = 'rules' | 'llm';

export type ToothStatus =
  | 'healthy'
  | 'caries'
  | 'filled'
  | 'missing'
  | 'rct_planned'
  | 'rct_done'
  | 'crown_planned'
  | 'crown'
  | 'extraction_planned';

export const TOOTH_STATUS_LABEL: Record<ToothStatus, string> = {
  healthy: 'Healthy',
  caries: 'Caries',
  filled: 'Filled',
  missing: 'Missing',
  rct_planned: 'Root canal planned',
  rct_done: 'Root canal done',
  crown_planned: 'Crown planned',
  crown: 'Crown',
  extraction_planned: 'Extraction planned',
};

/** Every AI-filled item carries this. confidence is 0..1. */
export interface Confidence {
  confidence: number;
  /** true => shown yellow with "?" in Review; saving is blocked until confirmed or edited. */
  needsConfirm: boolean;
  /** Question read aloud in Review when needsConfirm, e.g. "You said lower left six. Tooth 36?" */
  ask?: string;
  /** The transcript snippet this value came from. */
  source?: string;
}

export interface ToothEntry extends Confidence {
  tooth: string; // FDI number '11'..'48'
  status: ToothStatus;
  findings: string[]; // e.g. ["deep caries"]
}

export interface PlanItem extends Confidence {
  id: string;
  tooth?: string;
  procedure: string; // e.g. "Root canal treatment"
}

export interface Prescription extends Confidence {
  id: string;
  drug: string; // e.g. "Azithral"
  dose?: string; // e.g. "500 mg", "15 ml"
  frequency?: string; // e.g. "Once daily", "Twice daily", "1-0-1"
  duration?: string; // e.g. "3 days"
  /** Value replaced by a self-correction ("500 mg... nahi, 625 mg"); UI shows it struck through. */
  previous?: string;
}

export interface TextField extends Confidence {
  value: string;
  previous?: string;
}

export interface DentalNote {
  chiefComplaint: TextField | null;
  teeth: Record<string, ToothEntry>; // key = FDI number
  plan: PlanItem[];
  prescriptions: Prescription[];
  nextVisit: TextField | null;
  allergies: string[]; // e.g. ["Penicillin"]
  notes: string[]; // free notes, e.g. from "Scribe, note: ..."
  /** Derived safety alerts, recomputed on every extract/command, e.g. allergy–drug conflicts. */
  alerts: string[];
  /** Alerts the doctor chose to keep. Any other alert blocks saving (see pendingConfirmations). */
  alertsAcknowledged?: string[];
}

export interface TranscriptLine {
  id: string;
  speaker: Speaker;
  text: string;
  at: string; // ISO timestamp
  confidence?: number | null;
  unclear?: boolean; // low-confidence audio; shown as [unclear], never sent to /api/extract
  kind?: 'speech' | 'command' | 'system';
}

export type ChangeKind = 'tooth' | 'plan' | 'rx' | 'complaint' | 'nextVisit' | 'note' | 'allergy' | 'alert';

export interface Change {
  kind: ChangeKind;
  /** tooth number, plan id, rx id, 'chiefComplaint', 'nextVisit', allergy name, note index */
  key: string;
  label: string; // human readable, e.g. "36: deep caries — root canal planned"
  needsConfirm: boolean;
}

// POST /api/extract — one final speech segment from the consultation.
export interface ExtractRequest {
  text: string;
  note: DentalNote;
  lang: Lang;
  mode: ConsultMode;
  speakerHint?: Speaker; // demo mode / dictation mode pass the known speaker
  recent?: string[]; // last few transcript lines for context
}
export interface ExtractResponse {
  note: DentalNote;
  changes: Change[];
  speaker: Speaker;
  engine: Engine;
  warning?: string; // e.g. "AI unavailable, used built-in rules"
}

// POST /api/command — text with the wake word already removed, e.g. "change 36 to 37".
export interface CommandRequest {
  text: string;
  note: DentalNote;
  phase: 'consult' | 'review';
  lang: Lang;
  /** The pending item the app just asked about in Review (answers like "haan", "nahi, 37", "fifteen"). */
  focus?: { kind: ChangeKind; key: string } | null;
}
export type CommandAction = 'edit' | 'note' | 'read' | 'confirm' | 'reject' | 'unknown';
export interface CommandResponse {
  action: CommandAction;
  note: DentalNote;
  reply: string; // short text the app may speak, e.g. "Changed." / "Confirmed."
  changes: Change[];
  readText?: string; // for action 'read'
  engine: Engine;
}

// GET /api/health
export interface HealthResponse {
  ok: true;
  version: string;
  llm: { keySet: boolean; provider: string | null; model: string | null };
}

export interface Patient {
  id: string;
  name: string;
  age: number | null;
  phone?: string | null;
  createdAt: string;
  lastVisitAt?: string | null;
  visitCount?: number;
}

export interface Visit {
  id: string;
  patientId: string;
  createdAt: string;
  mode: ConsultMode;
  consentAt: string | null;
  lang: Lang;
  transcript: TranscriptLine[];
  note: DentalNote;
  status: 'saved';
}

export interface PatientDetail {
  patient: Patient;
  visits: Visit[]; // newest first
}

export interface CreatePatientRequest {
  name: string;
  age: number | null;
  phone?: string | null;
}

export interface SaveVisitRequest {
  patientId: string;
  mode: ConsultMode;
  consentAt: string | null;
  lang: Lang;
  transcript: TranscriptLine[];
  note: DentalNote;
}

export interface ApiError {
  error: string;
}

// ---------- tiny runtime helpers (shared) ----------

export function emptyNote(): DentalNote {
  return {
    chiefComplaint: null,
    teeth: {},
    plan: [],
    prescriptions: [],
    nextVisit: null,
    allergies: [],
    notes: [],
    alerts: [],
  };
}

/** Status for display: a tooth with a finding but no status yet is not called "Healthy". */
export function toothStatusText(t: Pick<ToothEntry, 'status' | 'findings'>): string {
  return t.status === 'healthy' && t.findings.length > 0 ? 'Finding' : TOOTH_STATUS_LABEL[t.status];
}

/** Chart rows as seen facing the patient: patient's right is on the viewer's left. */
export const FDI_UPPER: string[] = ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28'];
export const FDI_LOWER: string[] = ['48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38'];

export interface PendingItem {
  kind: ChangeKind;
  key: string;
  label: string;
  ask: string;
}

/** What the note says when the doctor keeps a medicine despite an alert. */
export const alertKeptNote = (alert: string): string => `Doctor kept despite alert: ${alert}`;

/** Is this prescription the one an alert is about? ("Penicillin allergy: Augmentin prescribed…") */
export function alertIsAbout(alert: string, drug: string): boolean {
  return alert.includes(`: ${drug} prescribed`);
}

/** Items that still need the doctor's confirmation, in the order Review should ask about them. */
export function pendingConfirmations(note: DentalNote): PendingItem[] {
  const out: PendingItem[] = [];
  for (const a of note.alerts) {
    if (!note.alertsAcknowledged?.includes(a)) out.push({ kind: 'alert', key: a, label: a, ask: `${a}. Say keep, or remove.` });
  }
  if (note.chiefComplaint?.needsConfirm) {
    out.push({ kind: 'complaint', key: 'chiefComplaint', label: note.chiefComplaint.value, ask: note.chiefComplaint.ask ?? `Chief complaint: ${note.chiefComplaint.value}. Correct?` });
  }
  for (const t of Object.values(note.teeth)) {
    if (t.needsConfirm) {
      out.push({ kind: 'tooth', key: t.tooth, label: `Tooth ${t.tooth}`, ask: t.ask ?? `Tooth ${t.tooth}. Correct?` });
    }
  }
  for (const p of note.plan) {
    if (p.needsConfirm) {
      out.push({ kind: 'plan', key: p.id, label: p.procedure, ask: p.ask ?? `${p.procedure}${p.tooth ? ' on ' + p.tooth : ''}. Correct?` });
    }
  }
  for (const r of note.prescriptions) {
    if (r.needsConfirm) {
      const label = [r.drug, r.dose, r.frequency, r.duration].filter(Boolean).join(', ');
      out.push({ kind: 'rx', key: r.id, label, ask: r.ask ?? `${label}. Correct?` });
    }
  }
  if (note.nextVisit?.needsConfirm) {
    out.push({ kind: 'nextVisit', key: 'nextVisit', label: note.nextVisit.value, ask: note.nextVisit.ask ?? `Next visit: ${note.nextVisit.value}. Correct?` });
  }
  return out;
}
