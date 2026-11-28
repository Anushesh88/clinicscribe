// Browser-only API for the public demo (GitHub Pages): no server, no shared database.
// It runs the same rule-based extractor as the server and keeps records in this browser's
// localStorage. Only bundled when VITE_STATIC=1; Docker and dev builds use the real server.
import { extractSegment, runCommand } from '../../../server/src/extract/index.ts';
import { finalizeNote } from '../../../server/src/extract/note.ts';
import { pendingConfirmations } from '../../../shared/types.ts';
import type {
  CommandRequest,
  CreatePatientRequest,
  ExtractRequest,
  HealthResponse,
  Patient,
  PatientDetail,
  SaveVisitRequest,
  Visit,
} from '../../../shared/types.ts';
import { ApiError } from '../api.ts';

const KEY = 'clinicscribe.demo.v1';

interface Data {
  patients: Patient[];
  visits: Visit[];
}

function seed(): Data {
  const createdAt = new Date().toISOString();
  const people: Array<[string, number]> = [
    ['Ramesh Kumar', 42],
    ['Priya Sharma', 29],
    ['Mohammed Irfan', 55],
    ['Lakshmi Iyer', 67],
    ['Arjun Verma', 19],
  ];
  return {
    patients: people.map(([name, age], i) => ({ id: `demo-${i + 1}`, name, age, phone: null, createdAt })),
    visits: [],
  };
}

let memory: Data | null = null;

function load(): Data {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    const d = raw ? (JSON.parse(raw) as Partial<Data>) : null;
    if (d && Array.isArray(d.patients) && Array.isArray(d.visits)) memory = { patients: d.patients, visits: d.visits };
  } catch {
    /* storage blocked or damaged: start fresh in memory */
  }
  return (memory ??= seed());
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    /* private window or full storage: the demo keeps working until the tab closes */
  }
}

/** Deletes everything the demo stored in this browser. */
export function clearDemoData(): void {
  memory = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

function withCounts(d: Data, p: Patient): Patient {
  const mine = d.visits.filter((v) => v.patientId === p.id);
  const last = mine.reduce<string | null>((m, v) => (m === null || v.createdAt > m ? v.createdAt : m), null);
  return { ...p, lastVisitAt: last, visitCount: mine.length };
}

function matches(name: string, q: string): boolean {
  const hay = name.toLocaleLowerCase();
  return q.toLocaleLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** A name said in lower case ("ramesh kumar") is capitalised, as on the server. */
function tidyName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ').slice(0, 100);
  return name === name.toLowerCase() ? name.replace(/(^|\s)([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase()) : name;
}

export const staticApi = {
  async health(): Promise<HealthResponse> {
    return { ok: true, version: 'demo', llm: { keySet: false, provider: null, model: null } };
  },

  async listPatients(q = ''): Promise<Patient[]> {
    const d = load();
    return d.patients
      .filter((p) => matches(p.name, q))
      .map((p) => withCounts(d, p))
      .sort((a, b) => (b.lastVisitAt ?? '').localeCompare(a.lastVisitAt ?? '') || a.name.localeCompare(b.name));
  },

  async createPatient(body: CreatePatientRequest): Promise<Patient> {
    const name = tidyName(body.name ?? '');
    if (!name) throw new ApiError('Patient name is required.', 400);
    const age = body.age ?? null;
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 130)) throw new ApiError('Age must be between 0 and 130.', 400);
    const p: Patient = { id: crypto.randomUUID(), name, age, phone: body.phone ?? null, createdAt: new Date().toISOString() };
    const d = load();
    d.patients.push(p);
    persist();
    return withCounts(d, p);
  },

  async getPatient(id: string): Promise<PatientDetail> {
    const d = load();
    const p = d.patients.find((x) => x.id === id);
    if (!p) throw new ApiError('Patient not found.', 404);
    const visits = d.visits.filter((v) => v.patientId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { patient: withCounts(d, p), visits };
  },

  async saveVisit(body: SaveVisitRequest): Promise<Visit> {
    const d = load();
    if (!d.patients.some((p) => p.id === body.patientId)) throw new ApiError('Patient not found.', 404);
    const note = structuredClone(body.note);
    finalizeNote(note, []);
    const n = pendingConfirmations(note).length; // same safety gate as POST /api/visits
    if (n > 0) throw new ApiError(`${n} ${n === 1 ? 'item still needs' : 'items still need'} your check.`, 400);
    const v: Visit = { ...structuredClone(body), note, id: crypto.randomUUID(), createdAt: new Date().toISOString(), status: 'saved' };
    d.visits.push(v);
    persist();
    return v;
  },

  async getVisit(id: string): Promise<Visit> {
    const v = load().visits.find((x) => x.id === id);
    if (!v) throw new ApiError('Visit not found.', 404);
    return v;
  },

  // structuredClone: the extractor edits the note it is given, which is React state here.
  extract: (body: ExtractRequest) => extractSegment(structuredClone(body)),
  command: (body: CommandRequest) => runCommand(structuredClone(body)),
};
