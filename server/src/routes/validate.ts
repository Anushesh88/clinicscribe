// Request body validation. Every failure throws HttpError(400) with a readable message.
// Owned by Backend/DevOps.
import { randomUUID } from 'node:crypto';
import { emptyNote } from '../../../shared/types.ts';
import type {
  ChangeKind,
  CommandRequest,
  ConsultMode,
  CreatePatientRequest,
  DentalNote,
  ExtractRequest,
  Lang,
  SaveVisitRequest,
  Speaker,
  TextField,
  TranscriptLine,
} from '../../../shared/types.ts';
import { badRequest } from './util.ts';

export const MAX_TEXT = 2000;
const MAX_NAME = 100;
const MAX_RECENT = 10;
const MAX_TRANSCRIPT_LINES = 5000;

const LANGS: readonly Lang[] = ['hi-IN', 'en-IN', 'ta-IN'];
const MODES: readonly ConsultMode[] = ['conversation', 'dictation'];
const SPEAKERS: readonly Speaker[] = ['doctor', 'patient', 'unknown'];
const PHASES: readonly CommandRequest['phase'][] = ['consult', 'review'];
const CHANGE_KINDS: readonly ChangeKind[] = ['tooth', 'plan', 'rx', 'complaint', 'nextVisit', 'note', 'allergy', 'alert'];
const LINE_KINDS: readonly NonNullable<TranscriptLine['kind']>[] = ['speech', 'command', 'system'];

type Obj = Record<string, unknown>;

export function isObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function asBody(v: unknown): Obj {
  if (!isObject(v)) badRequest('Request body must be a JSON object (send Content-Type: application/json).');
  return v;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    badRequest(`${field} must be one of: ${allowed.join(', ')}.`);
  }
  return v as T;
}

function optionalOneOf<T extends string>(v: unknown, allowed: readonly T[], field: string): T | undefined {
  return v === undefined || v === null ? undefined : oneOf(v, allowed, field);
}

/** Non-empty (after trim) string up to `max` characters. Returns the trimmed text. */
function text(v: unknown, field: string, max = MAX_TEXT): string {
  if (typeof v !== 'string') badRequest(`${field} must be a string.`);
  const t = v.trim();
  if (!t) badRequest(`${field} must not be empty.`);
  if (t.length > max) badRequest(`${field} must be at most ${max} characters.`);
  return t;
}

function isoDateOrNull(v: unknown, field: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || v.length > 40 || Number.isNaN(Date.parse(v))) {
    badRequest(`${field} must be an ISO date string or null.`);
  }
  return new Date(v).toISOString();
}

function stringArray(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || !v.every((s) => typeof s === 'string')) badRequest(`${field} must be an array of strings.`);
  return v as string[];
}

function objectArray<T>(v: unknown, field: string): T[] {
  if (!Array.isArray(v) || !v.every(isObject)) badRequest(`${field} must be an array of objects.`);
  return v as T[];
}

function textFieldOrNull(v: unknown, field: string): TextField | null {
  if (v === undefined || v === null) return null;
  if (!isObject(v) || typeof v.value !== 'string') badRequest(`${field} must be null or an object with a string "value".`);
  return v as unknown as TextField;
}

/**
 * Accepts a DentalNote. Missing keys are filled from emptyNote(); keys that are present
 * must have the right shape, so downstream code (extractor, pendingConfirmations) can trust it.
 */
export function parseNote(v: unknown, field = 'note'): DentalNote {
  if (!isObject(v)) badRequest(`${field} must be an object.`);
  const base = emptyNote();
  const teeth = v.teeth ?? base.teeth;
  if (!isObject(teeth) || !Object.values(teeth).every(isObject)) {
    badRequest(`${field}.teeth must be an object keyed by FDI tooth number.`);
  }
  return {
    chiefComplaint: textFieldOrNull(v.chiefComplaint, `${field}.chiefComplaint`),
    teeth: teeth as DentalNote['teeth'],
    plan: objectArray(v.plan ?? base.plan, `${field}.plan`),
    prescriptions: objectArray(v.prescriptions ?? base.prescriptions, `${field}.prescriptions`),
    nextVisit: textFieldOrNull(v.nextVisit, `${field}.nextVisit`),
    allergies: stringArray(v.allergies ?? base.allergies, `${field}.allergies`),
    notes: stringArray(v.notes ?? base.notes, `${field}.notes`),
    alerts: stringArray(v.alerts ?? base.alerts, `${field}.alerts`),
    ...(v.alertsAcknowledged === undefined ? {} : { alertsAcknowledged: stringArray(v.alertsAcknowledged, `${field}.alertsAcknowledged`) }),
  };
}

export function parseCreatePatient(body: unknown): CreatePatientRequest {
  const b = asBody(body);
  if (typeof b.name !== 'string' || !b.name.trim()) badRequest('Patient name is required.');
  let name = b.name.trim().replace(/\s+/g, ' ');
  if (name.length > MAX_NAME) badRequest(`Patient name must be at most ${MAX_NAME} characters.`);
  // Speech engines often return names in lower case ("ramesh kumar"): capitalise each word then.
  if (name === name.toLocaleLowerCase() && /[a-z]/.test(name)) {
    name = name.replace(/(^|\s)(\p{Ll})/gu, (_m, sp: string, ch: string) => sp + ch.toLocaleUpperCase());
  }

  let age: number | null = null;
  if (b.age !== undefined && b.age !== null && b.age !== '') {
    const n = typeof b.age === 'string' && /^\d{1,3}$/.test(b.age.trim()) ? Number(b.age) : b.age;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 130) {
      badRequest('age must be a whole number from 0 to 130, or null.');
    }
    age = n;
  }

  let phone: string | null = null;
  if (b.phone !== undefined && b.phone !== null && b.phone !== '') {
    if (typeof b.phone !== 'string' || !/^[0-9+\-\s()]{3,20}$/.test(b.phone.trim())) {
      badRequest('phone must be up to 20 digits (spaces, +, - and brackets allowed), or null.');
    }
    phone = b.phone.trim();
  }
  return { name, age, phone };
}

function parseTranscript(v: unknown): TranscriptLine[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) badRequest('transcript must be an array.');
  if (v.length > MAX_TRANSCRIPT_LINES) badRequest(`transcript must have at most ${MAX_TRANSCRIPT_LINES} lines.`);
  return v.map((raw, i): TranscriptLine => {
    const f = `transcript[${i}]`;
    if (!isObject(raw)) badRequest(`${f} must be an object.`);
    if (typeof raw.text !== 'string') badRequest(`${f}.text must be a string.`);
    if (raw.text.length > MAX_TEXT) badRequest(`${f}.text must be at most ${MAX_TEXT} characters.`);
    if (raw.confidence !== undefined && raw.confidence !== null && typeof raw.confidence !== 'number') {
      badRequest(`${f}.confidence must be a number or null.`);
    }
    const line: TranscriptLine = {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 100) : randomUUID(),
      speaker: optionalOneOf(raw.speaker, SPEAKERS, `${f}.speaker`) ?? 'unknown',
      text: raw.text,
      at: isoDateOrNull(raw.at, `${f}.at`) ?? new Date().toISOString(),
    };
    if (raw.confidence !== undefined) line.confidence = raw.confidence as number | null;
    if (raw.unclear === true) line.unclear = true;
    const kind = optionalOneOf(raw.kind, LINE_KINDS, `${f}.kind`);
    if (kind) line.kind = kind;
    return line;
  });
}

export function parseSaveVisit(body: unknown): SaveVisitRequest {
  const b = asBody(body);
  if (typeof b.patientId !== 'string' || !b.patientId.trim()) badRequest('patientId is required.');
  return {
    patientId: b.patientId.trim(),
    mode: oneOf(b.mode, MODES, 'mode'),
    consentAt: isoDateOrNull(b.consentAt, 'consentAt'),
    lang: oneOf(b.lang, LANGS, 'lang'),
    transcript: parseTranscript(b.transcript),
    note: parseNote(b.note),
  };
}

export function parseExtract(body: unknown): ExtractRequest {
  const b = asBody(body);
  const req: ExtractRequest = {
    text: text(b.text, 'text'),
    note: parseNote(b.note),
    lang: oneOf(b.lang, LANGS, 'lang'),
    mode: oneOf(b.mode, MODES, 'mode'),
  };
  const speakerHint = optionalOneOf(b.speakerHint, SPEAKERS, 'speakerHint');
  if (speakerHint) req.speakerHint = speakerHint;
  if (b.recent !== undefined && b.recent !== null) {
    req.recent = stringArray(b.recent, 'recent')
      .slice(-MAX_RECENT)
      .map((s) => s.slice(0, MAX_TEXT));
  }
  return req;
}

export function parseCommand(body: unknown): CommandRequest {
  const b = asBody(body);
  const req: CommandRequest = {
    text: text(b.text, 'text'),
    note: parseNote(b.note),
    phase: oneOf(b.phase, PHASES, 'phase'),
    lang: oneOf(b.lang, LANGS, 'lang'),
    focus: null,
  };
  if (b.focus !== undefined && b.focus !== null) {
    if (!isObject(b.focus) || typeof b.focus.key !== 'string') {
      badRequest('focus must be null or { kind, key }.');
    }
    req.focus = { kind: oneOf(b.focus.kind, CHANGE_KINDS, 'focus.kind'), key: b.focus.key.slice(0, 100) };
  }
  return req;
}
