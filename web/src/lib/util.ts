// Small UI helpers (no React).
import type { Lang, Patient } from '../../../shared/types.ts';

export function uid(prefix = 'id'): string {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    if (c && typeof c.randomUUID === 'function') return `${prefix}_${c.randomUUID()}`;
  } catch {
    /* insecure context: fall through */
  }
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function nowIso(): string {
  return new Date().toISOString();
}

function validDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatClock(iso: string | null | undefined): string {
  const d = validDate(iso);
  return d ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
}

export function formatDate(iso: string | null | undefined): string {
  const d = validDate(iso);
  return d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

export function formatDateTime(iso: string | null | undefined): string {
  const d = validDate(iso);
  return d ? `${formatDate(iso)}, ${formatClock(iso)}` : '';
}

export function formatToday(): string {
  return new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function isToday(iso: string | null | undefined): boolean {
  const d = validDate(iso);
  if (!d) return false;
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** "Ramesh Kumar, 42" — the way the app says a patient aloud. */
export function spokenPatient(p: Pick<Patient, 'name' | 'age'>): string {
  return p.age != null ? `${p.name}, ${p.age}` : p.name;
}

/** "Ramesh Kumar, 42 or 67?" / "Ramesh Kumar, 42 or Ramesh Iyer, 35?" */
export function disambiguation(list: Pick<Patient, 'name' | 'age'>[]): string {
  const top = list.slice(0, 4);
  if (top.length === 0) return '';
  const same = top.every((p) => p.name.toLowerCase() === top[0].name.toLowerCase());
  if (same) return `${top[0].name}, ${top.map((p) => (p.age != null ? String(p.age) : 'age not set')).join(' or ')}?`;
  return `${top.map(spokenPatient).join(' or ')}?`;
}

/** "2 items need your check." / "1 item still needs your check." */
export function itemsNeedCheck(n: number, still = false): string {
  const s = still ? ' still' : '';
  if (n === 0) return 'No items need your check.';
  return n === 1 ? `1 item${s} needs your check.` : `${n} items${s} need your check.`;
}

export function titleCaseName(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return typeof e === 'string' ? e : 'Something went wrong.';
}

export function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode / blocked storage: ignore */
  }
}

export const LANG_OPTIONS: { value: Lang; label: string }[] = [
  { value: 'hi-IN', label: 'Hindi + English (hi-IN)' },
  { value: 'en-IN', label: 'English (en-IN)' },
  { value: 'ta-IN', label: 'Tamil (ta-IN)' },
];

export function isLang(v: unknown): v is Lang {
  return v === 'hi-IN' || v === 'en-IN' || v === 'ta-IN';
}

export function speakerLabel(s: string | null | undefined): string {
  if (s === 'doctor') return 'Doctor';
  if (s === 'patient') return 'Patient';
  return 'Speaker ?';
}
