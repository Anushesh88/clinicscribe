// Next visit: "do hafte baad follow up" → "Follow-up in 2 weeks (12 Dec 2026)", dates in Asia/Kolkata.
import type { Norm } from './normalize.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export type VisitUnit = 'day' | 'week' | 'month';

/** Today's calendar date in Asia/Kolkata, as a UTC-midnight Date. */
export function kolkataToday(now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const [y, m, d] = parts.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDate(d: Date): string {
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function followUpText(amount: number, unit: VisitUnit, now: Date = new Date()): string {
  const d = kolkataToday(now);
  if (unit === 'day') d.setUTCDate(d.getUTCDate() + amount);
  else if (unit === 'week') d.setUTCDate(d.getUTCDate() + amount * 7);
  else d.setUTCMonth(d.getUTCMonth() + amount);
  if (unit === 'day' && amount === 1) return `Follow-up tomorrow (${formatDate(d)})`;
  return `Follow-up in ${amount} ${unit}${amount === 1 ? '' : 's'} (${formatDate(d)})`;
}

function unitOf(w: string): VisitUnit {
  return /din|day/.test(w) ? 'day' : /hafte|week/.test(w) ? 'week' : 'month';
}

const TRIGGER = /\b(?:follow up|review|recall|checkup|dobara|phir|next visit|visit|aana|aaiye|dikhane|dikhaiye|milte|come back|come again|appointment)\b/;

/** Returns the next-visit text, or null. */
export function extractNextVisit(norm: Norm, now: Date = new Date()): { value: string; amount: number; unit: VisitUnit } | null {
  const text = norm.tokens.filter((t) => t !== ',').join(' ');
  const hasTrigger = TRIGGER.test(text);
  const make = (amount: number, unit: VisitUnit) => ({ value: followUpText(amount, unit, now), amount, unit });
  let m = /\b(\d+) (din|days?|hafte|weeks?|mahine|months?) (?:baad|bad|later|ke baad)\b/.exec(text);
  if (m) return make(Number(m[1]), unitOf(m[2]));
  m = /\b(?:after|in|within) (\d+) (days?|weeks?|months?)\b/.exec(text);
  if (m && (hasTrigger || /\bafter\b/.test(m[0]))) return make(Number(m[1]), unitOf(m[2]));
  if (hasTrigger) {
    m = /\b(\d+) (din|days?|hafte|weeks?|mahine|months?)\b/.exec(text);
    if (m) return make(Number(m[1]), unitOf(m[2]));
    if (/\b(?:after |in )?(?:a|one) week\b/.test(text)) return make(1, 'week');
  }
  if (/\b(?:agle hafte|next week)\b/.test(text)) return make(1, 'week');
  if (/\b(?:agle mahine|next month)\b/.test(text)) return make(1, 'month');
  // "somvaar ko aana": the coming Monday (never today)
  const wd = WEEKDAYS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(text));
  if (hasTrigger && wd >= 0) {
    const d = kolkataToday(now);
    const days = ((wd - d.getUTCDay() + 6) % 7) + 1;
    d.setUTCDate(d.getUTCDate() + days);
    const name = WEEKDAYS[wd][0].toUpperCase() + WEEKDAYS[wd].slice(1);
    return { value: `Follow-up on ${name} (${formatDate(d)})`, amount: days, unit: 'day' };
  }
  if (hasTrigger && /\b(?:kal|tomorrow)\b/.test(text)) return make(1, 'day');
  if (hasTrigger && /\bparson\b/.test(text)) return make(2, 'day');
  return null;
}
