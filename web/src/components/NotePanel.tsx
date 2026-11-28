import { memo } from 'react';
// Structured note sections, filled live from /api/extract and /api/command responses.
import type { ReactNode } from 'react';
import { TOOTH_STATUS_LABEL } from '../../../shared/types.ts';
import type { ChangeKind, Confidence, DentalNote } from '../../../shared/types.ts';
import { sortTeeth } from '../consult/noteOps.ts';
import { StatusSwatch } from './ToothChart.tsx';

export interface NotePanelProps {
  note: DentalNote;
  isHighlighted?: (kind: ChangeKind, key: string) => boolean;
  focus?: { kind: ChangeKind; key: string } | null;
  /** Read-only rendering for history (no highlight/focus). */
  compact?: boolean;
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="note-section">
      <h3>
        {title}
        {count != null && count > 0 && <span className="count">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function Empty({ children = 'Nothing yet' }: { children?: ReactNode }) {
  return <p className="note-empty">{children}</p>;
}

export function ConfirmMark({ c }: { c: Confidence }) {
  if (!c.needsConfirm) return null;
  return (
    <span className="confirm-mark">
      <span className="q-badge" aria-label="Needs your check">
        ?
      </span>
      {c.ask && <span className="ask">{c.ask}</span>}
    </span>
  );
}

export const NotePanel = memo(function NotePanel({ note, isHighlighted, focus, compact }: NotePanelProps) {
  const cls = (kind: ChangeKind, key: string, c?: Confidence) => {
    const out = ['note-item'];
    if (c?.needsConfirm) out.push('needs-confirm');
    if (isHighlighted?.(kind, key)) out.push('is-changed');
    if (focus && focus.kind === kind && focus.key === key) out.push('is-focus');
    return out.join(' ');
  };
  const teethKeys = sortTeeth(Object.keys(note.teeth));
  const cc = note.chiefComplaint;
  const nv = note.nextVisit;

  return (
    <div className={`note-panel ${compact ? 'note-compact' : ''}`}>
      <Section title="Chief complaint">
        {cc ? (
          <div className={cls('complaint', 'chiefComplaint', cc)}>
            {cc.previous && <s className="prev">{cc.previous}</s>} <span>{cc.value}</span>
            <ConfirmMark c={cc} />
          </div>
        ) : (
          <Empty />
        )}
      </Section>

      <Section title="Findings" count={teethKeys.length}>
        {teethKeys.length ? (
          <ul className="note-list">
            {teethKeys.map((k) => {
              const t = note.teeth[k];
              return (
                <li key={k} className={cls('tooth', k, t)}>
                  <span className="tooth-chip">
                    <StatusSwatch status={t.status} />
                    {t.tooth}
                  </span>
                  <span>
                    {TOOTH_STATUS_LABEL[t.status]}
                    {t.findings.length > 0 && <span className="muted"> — {t.findings.join(', ')}</span>}
                  </span>
                  <ConfirmMark c={t} />
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty />
        )}
      </Section>

      <Section title="Treatment plan" count={note.plan.length}>
        {note.plan.length ? (
          <ul className="note-list">
            {note.plan.map((p) => (
              <li key={p.id} className={cls('plan', p.id, p)}>
                <span>
                  {p.procedure}
                  {p.tooth && <span className="tooth-ref"> on {p.tooth}</span>}
                </span>
                <ConfirmMark c={p} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty />
        )}
      </Section>

      <Section title="Prescriptions" count={note.prescriptions.length}>
        {note.prescriptions.length ? (
          <ul className="note-list rx-list">
            {note.prescriptions.map((r) => (
              <li key={r.id} className={cls('rx', r.id, r)}>
                <div className="rx-main">
                  <strong className="rx-drug">{r.drug}</strong>
                  {r.previous && <s className="prev">{r.previous}</s>}
                  {r.dose && <span className="rx-dose">{r.dose}</span>}
                </div>
                <div className="rx-sub muted">{[r.frequency, r.duration].filter(Boolean).join(' · ') || '—'}</div>
                <ConfirmMark c={r} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty />
        )}
      </Section>

      <Section title="Next visit">
        {nv ? (
          <div className={cls('nextVisit', 'nextVisit', nv)}>
            {nv.previous && <s className="prev">{nv.previous}</s>} <span>{nv.value}</span>
            <ConfirmMark c={nv} />
          </div>
        ) : (
          <Empty>Not set</Empty>
        )}
      </Section>

      <Section title="Allergies" count={note.allergies.length}>
        {note.allergies.length ? (
          <div className="chips">
            {note.allergies.map((a) => (
              <span key={a} className={`chip chip-danger ${isHighlighted?.('allergy', a) ? 'is-changed' : ''}`}>
                {a}
              </span>
            ))}
          </div>
        ) : (
          <Empty>None recorded</Empty>
        )}
      </Section>

      {(!compact || note.notes.length > 0) && (
        <Section title="Notes" count={note.notes.length}>
          {note.notes.length ? (
            <ul className="note-list">
              {note.notes.map((n, i) => (
                <li key={i} className={cls('note', String(i))}>
                  {n}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Say &ldquo;Scribe, note: …&rdquo; to add one</Empty>
          )}
        </Section>
      )}
    </div>
  );
});
