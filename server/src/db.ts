// SQLite storage for patients and saved visits (built-in node:sqlite, no native deps).
// Owned by Backend/DevOps.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { emptyNote } from '../../shared/types.ts';
import type {
  ConsultMode,
  DentalNote,
  Lang,
  Patient,
  PatientDetail,
  SaveVisitRequest,
  Speaker,
  TranscriptLine,
  Visit,
} from '../../shared/types.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

/** `$DATA_DIR` (Docker: /app/data) or `<repo>/data` for local dev. Created if missing. */
export function dataDir(): string {
  const dir = path.resolve(process.env.DATA_DIR || path.join(REPO_ROOT, 'data'));
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function defaultDbFile(): string {
  return path.join(dataDir(), 'clinicscribe.db');
}

export interface NewPatient {
  name: string;
  age: number | null;
  phone: string | null;
}

export interface Store {
  listPatients(q?: string): Patient[];
  createPatient(input: NewPatient): Patient;
  getPatient(id: string): Patient | null;
  getPatientDetail(id: string): PatientDetail | null;
  /** Input must already be validated (see routes/validate.ts). */
  saveVisit(input: SaveVisitRequest): Visit;
  getVisit(id: string): Visit | null;
  patientCount(): number;
  close(): void;
}

interface PatientRow {
  id: string;
  name: string;
  age: number | null;
  phone: string | null;
  created_at: string;
  last_visit_at: string | null;
  visit_count: number;
}

interface VisitRow {
  id: string;
  patient_id: string;
  created_at: string;
  mode: string;
  consent_at: string | null;
  lang: string;
  transcript: string;
  note: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS patients (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  age        INTEGER,
  phone      TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS visits (
  id         TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  mode       TEXT NOT NULL,
  consent_at TEXT,
  lang       TEXT NOT NULL,
  transcript TEXT NOT NULL, -- JSON TranscriptLine[]
  note       TEXT NOT NULL  -- JSON DentalNote
);
CREATE INDEX IF NOT EXISTS idx_visits_patient ON visits (patient_id, created_at);
`;

const PATIENT_SELECT = `
SELECT p.id, p.name, p.age, p.phone, p.created_at,
       MAX(v.created_at) AS last_visit_at,
       COUNT(v.id)       AS visit_count
FROM patients p
LEFT JOIN visits v ON v.patient_id = p.id
`;

function toPatient(r: PatientRow): Patient {
  return {
    id: r.id,
    name: r.name,
    age: r.age === null || r.age === undefined ? null : Number(r.age),
    phone: r.phone ?? null,
    createdAt: r.created_at,
    lastVisitAt: r.last_visit_at ?? null,
    visitCount: Number(r.visit_count ?? 0),
  };
}

function parseJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function toVisit(r: VisitRow): Visit {
  return {
    id: r.id,
    patientId: r.patient_id,
    createdAt: r.created_at,
    mode: r.mode as ConsultMode,
    consentAt: r.consent_at ?? null,
    lang: r.lang as Lang,
    transcript: parseJson<TranscriptLine[]>(r.transcript, []),
    note: { ...emptyNote(), ...parseJson<Partial<DentalNote>>(r.note, {}) },
    status: 'saved',
  };
}

/** Case-insensitive search: every word of q must appear somewhere in the name. */
function matchesQuery(name: string, q: string): boolean {
  const hay = name.toLocaleLowerCase();
  return q
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

/** Sorted by lastVisitAt desc (never-visited last), then name. */
function comparePatients(a: Patient, b: Patient): number {
  const la = a.lastVisitAt ?? '';
  const lb = b.lastVisitAt ?? '';
  if (la !== lb) return la < lb ? 1 : -1;
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
}

export function openStore(location: string, opts: { seed?: boolean } = {}): Store {
  const db = new DatabaseSync(location);
  let open = true;
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  if (location !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  const seeded = db.prepare(`SELECT value FROM meta WHERE key = 'seeded'`).get() as { value: string } | undefined;
  if (!seeded && opts.seed !== false) {
    transaction(db, () => {
      seedDemoData(db);
      db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', ?)`).run(new Date().toISOString());
    });
  }

  const stmt = {
    allPatients: db.prepare(`${PATIENT_SELECT} GROUP BY p.id`),
    patientById: db.prepare(`${PATIENT_SELECT} WHERE p.id = ? GROUP BY p.id`),
    insertPatient: db.prepare(`INSERT INTO patients (id, name, age, phone, created_at) VALUES (?, ?, ?, ?, ?)`),
    visitsForPatient: db.prepare(`SELECT * FROM visits WHERE patient_id = ? ORDER BY created_at DESC, rowid DESC`),
    visitById: db.prepare(`SELECT * FROM visits WHERE id = ?`),
    insertVisit: db.prepare(
      `INSERT INTO visits (id, patient_id, created_at, mode, consent_at, lang, transcript, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    countPatients: db.prepare(`SELECT COUNT(*) AS n FROM patients`),
  };

  function getPatient(id: string): Patient | null {
    const row = stmt.patientById.get(id) as PatientRow | undefined;
    return row ? toPatient(row) : null;
  }

  return {
    listPatients(q = '') {
      const all = (stmt.allPatients.all() as unknown as PatientRow[]).map(toPatient);
      const query = q.trim();
      return (query ? all.filter((p) => matchesQuery(p.name, query)) : all).sort(comparePatients);
    },

    createPatient(input) {
      const id = randomUUID();
      stmt.insertPatient.run(id, input.name, input.age, input.phone, new Date().toISOString());
      return getPatient(id) as Patient;
    },

    getPatient,

    getPatientDetail(id) {
      const patient = getPatient(id);
      if (!patient) return null;
      const visits = (stmt.visitsForPatient.all(id) as unknown as VisitRow[]).map(toVisit);
      return { patient, visits };
    },

    saveVisit(input) {
      const id = randomUUID();
      stmt.insertVisit.run(
        id,
        input.patientId,
        new Date().toISOString(),
        input.mode,
        input.consentAt,
        input.lang,
        JSON.stringify(input.transcript),
        JSON.stringify(input.note),
      );
      return toVisit(stmt.visitById.get(id) as unknown as VisitRow);
    },

    getVisit(id) {
      const row = stmt.visitById.get(id) as VisitRow | undefined;
      return row ? toVisit(row) : null;
    },

    patientCount() {
      return Number((stmt.countPatients.get() as { n: number }).n);
    },

    close() {
      if (open) {
        open = false;
        db.close();
      }
    },
  };
}

function transaction(db: DatabaseSync, fn: () => void): void {
  db.exec('BEGIN');
  try {
    fn();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Demo seed: 5 fictional patients, a saved past visit for 2 of them.
// Dates are relative to the first start so the history always looks recent.
// ---------------------------------------------------------------------------

const DAY = 86_400_000;
const IST_OFFSET = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A moment `days` ago at the given India time (IST). */
function istDaysAgo(days: number, hour: number, minute: number): Date {
  const ist = new Date(Date.now() + IST_OFFSET - days * DAY);
  ist.setUTCHours(hour, minute, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET);
}

/** "12 Nov 2026" in IST. */
function istDate(d: Date): string {
  const ist = new Date(d.getTime() + IST_OFFSET);
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

function transcript(start: Date, lines: Array<[Speaker, string]>): TranscriptLine[] {
  return lines.map(([speaker, text], i) => ({
    id: randomUUID(),
    speaker,
    text,
    at: new Date(start.getTime() + (i + 1) * 25_000).toISOString(),
    confidence: 0.9,
    kind: 'speech',
  }));
}

const ok = (confidence: number, source?: string) => ({ confidence, needsConfirm: false, ...(source ? { source } : {}) });

function seedDemoData(db: DatabaseSync): void {
  const insertPatient = db.prepare(`INSERT INTO patients (id, name, age, phone, created_at) VALUES (?, ?, ?, ?, ?)`);
  const insertVisit = db.prepare(
    `INSERT INTO visits (id, patient_id, created_at, mode, consent_at, lang, transcript, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const ids = {
    ramesh: randomUUID(),
    priya: randomUUID(),
    irfan: randomUUID(),
    lakshmi: randomUUID(),
    arjun: randomUUID(),
  };

  const rameshVisitAt = istDaysAgo(41, 11, 15);
  const lakshmiVisitAt = istDaysAgo(6, 17, 40);

  const patients: Array<[string, string, number, Date]> = [
    [ids.ramesh, 'Ramesh Kumar', 42, rameshVisitAt],
    [ids.priya, 'Priya Sharma', 29, istDaysAgo(20, 10, 5)],
    [ids.irfan, 'Mohammed Irfan', 55, istDaysAgo(15, 12, 30)],
    [ids.lakshmi, 'Lakshmi Iyer', 67, istDaysAgo(90, 16, 0)],
    [ids.arjun, 'Arjun Verma', 19, istDaysAgo(3, 18, 20)],
  ];
  for (const [id, name, age, createdAt] of patients) {
    insertPatient.run(id, name, age, null, new Date(createdAt.getTime() - 60_000).toISOString());
  }

  // --- Ramesh Kumar: Hinglish conversation, consent given, filling done today ---
  const r = transcript(rameshVisitAt, [
    ['patient', 'Haan, theek hai.'],
    ['patient', 'Doctor sahab, upar right side mein khana chabate waqt dard hota hai, ek hafte se.'],
    ['doctor', 'Upar right six mein occlusal caries hai, aaj hi composite filling kar dete hain.'],
    ['doctor', 'Upar left seven mein purani amalgam filling hai, woh theek hai.'],
    ['doctor', 'Calculus bhi hai, agli baar scaling karenge.'],
    ['doctor', 'Ibuprofen 400 mg, zarurat ho toh, teen din.'],
    ['doctor', 'Teen mahine baad scaling ke liye aaiye.'],
  ]);
  const rameshNote: DentalNote = {
    ...emptyNote(),
    chiefComplaint: { value: 'Pain on chewing in upper right region for 1 week', ...ok(0.92, r[1].text) },
    teeth: {
      '16': { tooth: '16', status: 'filled', findings: ['occlusal caries', 'composite filling done'], ...ok(1, r[2].text) },
      '27': { tooth: '27', status: 'filled', findings: ['old amalgam filling, intact'], ...ok(1, r[3].text) },
    },
    plan: [
      { id: randomUUID(), tooth: '16', procedure: 'Composite filling', ...ok(0.95, r[2].text) },
      { id: randomUUID(), procedure: 'Scaling and polishing', ...ok(0.9, r[4].text) },
    ],
    prescriptions: [
      { id: randomUUID(), drug: 'Ibuprofen', dose: '400 mg', frequency: 'When needed (SOS)', duration: '3 days', ...ok(0.93, r[5].text) },
    ],
    nextVisit: { value: `Scaling and polishing in 3 months (${istDate(new Date(rameshVisitAt.getTime() + 91 * DAY))})`, ...ok(0.9, r[6].text) },
    notes: ['Generalised calculus; oral hygiene instructions given.'],
  };
  insertVisit.run(
    randomUUID(),
    ids.ramesh,
    rameshVisitAt.toISOString(),
    'conversation',
    new Date(rameshVisitAt.getTime() + 20_000).toISOString(),
    'hi-IN',
    JSON.stringify(r),
    JSON.stringify(rameshNote),
  );

  // --- Lakshmi Iyer: English dictation by the doctor (no conversation recorded) ---
  const l = transcript(lakshmiVisitAt, [
    ['doctor', 'Sixty seven year old, loose lower front teeth and bleeding gums while brushing for one month.'],
    ['doctor', '31 and 41 grade two mobility, advised extraction.'],
    ['doctor', '46 missing. 36 has a crown, intact.'],
    ['doctor', 'Scribe, note: known diabetic on metformin, check blood sugar before extraction.'],
    ['doctor', 'Hexidine mouthwash 10 ml, twice daily, two weeks.'],
    ['doctor', 'Full mouth scaling next visit. Review after one week.'],
  ]);
  const lakshmiNote: DentalNote = {
    ...emptyNote(),
    chiefComplaint: { value: 'Loose lower front teeth; bleeding gums while brushing for 1 month', ...ok(0.9, l[0].text) },
    teeth: {
      '31': { tooth: '31', status: 'extraction_planned', findings: ['grade II mobility'], ...ok(1, l[1].text) },
      '41': { tooth: '41', status: 'extraction_planned', findings: ['grade II mobility'], ...ok(1, l[1].text) },
      '46': { tooth: '46', status: 'missing', findings: [], ...ok(1, l[2].text) },
      '36': { tooth: '36', status: 'crown', findings: ['crown intact'], ...ok(1, l[2].text) },
    },
    plan: [
      { id: randomUUID(), tooth: '31', procedure: 'Extraction', ...ok(0.95, l[1].text) },
      { id: randomUUID(), tooth: '41', procedure: 'Extraction', ...ok(0.95, l[1].text) },
      { id: randomUUID(), procedure: 'Full mouth scaling', ...ok(0.9, l[5].text) },
    ],
    prescriptions: [
      { id: randomUUID(), drug: 'Hexidine mouthwash', dose: '10 ml', frequency: 'Twice daily', duration: '2 weeks', ...ok(0.94, l[4].text) },
    ],
    nextVisit: { value: `Review in 1 week (${istDate(new Date(lakshmiVisitAt.getTime() + 7 * DAY))})`, ...ok(0.9, l[5].text) },
    notes: ['Known diabetic on metformin. Check blood sugar before extraction.'],
  };
  insertVisit.run(
    randomUUID(),
    ids.lakshmi,
    lakshmiVisitAt.toISOString(),
    'dictation',
    null,
    'en-IN',
    JSON.stringify(l),
    JSON.stringify(lakshmiNote),
  );
}
