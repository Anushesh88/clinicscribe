import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.ts';
import { TOOTH_STATUS_LABEL } from '../../../shared/types.ts';
import type { Patient, PatientDetail, Visit } from '../../../shared/types.ts';
import { sortTeeth } from '../consult/noteOps.ts';
import { BackIcon, MicIcon, PrintIcon } from '../components/icons.tsx';
import { PrintSummary } from '../components/PrintSummary.tsx';
import { StatusSwatch, ToothChart } from '../components/ToothChart.tsx';
import { errorMessage, formatClock, formatDateTime, storageGet, storageSet } from '../lib/util.ts';

const CLINIC_KEY = 'clinicscribe.clinicName';
const DOCTOR_KEY = 'clinicscribe.doctorName';

export function HistoryScreen({
  patientId,
  onStartConsult,
  onBack,
  onLoaded,
}: {
  patientId: string;
  onStartConsult: (p: Patient) => void;
  onBack: () => void;
  onLoaded?: (p: Patient) => void;
}) {
  const [detail, setDetail] = useState<PatientDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [printVisit, setPrintVisit] = useState<Visit | null>(null);
  const [printNonce, setPrintNonce] = useState(0);
  const [clinicName, setClinicName] = useState(() => storageGet(CLINIC_KEY) ?? 'Dental Clinic');
  const [doctorName, setDoctorName] = useState(() => storageGet(DOCTOR_KEY) ?? '');
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .getPatient(patientId)
      .then((d) => {
        if (cancelled) return;
        setDetail(d);
        onLoadedRef.current?.(d.patient);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, reload]);

  useEffect(() => {
    if (!printNonce) return;
    const h = window.setTimeout(() => window.print(), 60);
    return () => window.clearTimeout(h);
  }, [printNonce]);

  const print = (v: Visit) => {
    setPrintVisit(v);
    setPrintNonce((n) => n + 1);
  };

  if (error) {
    return (
      <div className="history">
        <div className="card list-error" role="alert">
          <strong>Can&rsquo;t load this patient.</strong> {error}{' '}
          <button type="button" className="link-btn" onClick={() => setReload((r) => r + 1)}>
            Retry
          </button>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          <BackIcon size={18} />
          Back to patients
        </button>
      </div>
    );
  }
  if (!detail) return <p className="muted history-loading">Loading history…</p>;

  const { patient, visits } = detail;

  return (
    <div className="history">
      <div className="card history-head">
        <div>
          <h2>{patient.name}</h2>
          <p className="muted">
            {patient.age != null ? `${patient.age} years` : 'Age not set'} · {visits.length} visit{visits.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="history-actions">
          <button type="button" className="btn btn-ghost" onClick={onBack}>
            <BackIcon size={18} />
            Patients
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onStartConsult(patient)}>
            <MicIcon size={18} />
            New consultation
          </button>
        </div>
      </div>

      <details className="card print-settings">
        <summary>Printout details</summary>
        <div className="print-settings-row">
          <label className="field" htmlFor="clinic-name">
            <span>Clinic name</span>
            <input
              id="clinic-name"
              type="text"
              value={clinicName}
              onChange={(e) => {
                setClinicName(e.target.value);
                storageSet(CLINIC_KEY, e.target.value);
              }}
            />
          </label>
          <label className="field" htmlFor="doctor-name">
            <span>Doctor&rsquo;s name</span>
            <input
              id="doctor-name"
              type="text"
              value={doctorName}
              placeholder="Dr. …"
              onChange={(e) => {
                setDoctorName(e.target.value);
                storageSet(DOCTOR_KEY, e.target.value);
              }}
            />
          </label>
        </div>
      </details>

      {visits.length === 0 && <p className="card muted list-empty">No saved visits yet.</p>}

      <ol className="visit-list">
        {visits.map((v) => (
          <li key={v.id}>
            <VisitCard visit={v} onPrint={() => print(v)} />
          </li>
        ))}
      </ol>

      {printVisit &&
        createPortal(
          <div className="print-root">
            <PrintSummary patient={patient} visit={printVisit} clinicName={clinicName} doctorName={doctorName} />
          </div>,
          document.body,
        )}
    </div>
  );
}

function VisitCard({ visit, onPrint }: { visit: Visit; onPrint: () => void }) {
  const n = visit.note;
  const teeth = sortTeeth(Object.keys(n.teeth)).map((k) => n.teeth[k]);
  return (
    <article className="card visit-card">
      <header className="visit-head">
        <div>
          <h3>{formatDateTime(visit.createdAt)}</h3>
          <p className="muted small">
            {visit.mode === 'dictation' ? 'Dictation' : 'Conversation'} ·{' '}
            {visit.consentAt ? `Consent recorded ${formatClock(visit.consentAt)}` : 'No recording consent (dictated)'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onPrint}>
          <PrintIcon size={18} />
          Print summary
        </button>
      </header>
      {n.alerts.length > 0 && (
        <p className="visit-alert" role="note">
          {n.alerts.join(' · ')}
        </p>
      )}
      <div className="visit-body">
        <div className="visit-chart">
          <ToothChart teeth={n.teeth} size="mini" label={`Tooth chart, ${formatDateTime(visit.createdAt)}`} />
        </div>
        <dl className="visit-details">
          {n.chiefComplaint && (
            <>
              <dt>Chief complaint</dt>
              <dd>{n.chiefComplaint.value}</dd>
            </>
          )}
          <dt>Findings</dt>
          <dd>
            {teeth.length ? (
              <ul className="plain-list">
                {teeth.map((t) => (
                  <li key={t.tooth}>
                    <span className="tooth-chip">
                      <StatusSwatch status={t.status} />
                      {t.tooth}
                    </span>{' '}
                    {TOOTH_STATUS_LABEL[t.status]}
                    {t.findings.length > 0 && <span className="muted"> — {t.findings.join(', ')}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              '—'
            )}
          </dd>
          <dt>Plan</dt>
          <dd>
            {n.plan.length ? (
              <ul className="plain-list">
                {n.plan.map((p) => (
                  <li key={p.id}>
                    {p.procedure}
                    {p.tooth ? ` on ${p.tooth}` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              '—'
            )}
          </dd>
          <dt>Prescriptions</dt>
          <dd>
            {n.prescriptions.length ? (
              <ul className="plain-list">
                {n.prescriptions.map((r) => (
                  <li key={r.id}>
                    <strong>{r.drug}</strong> {[r.dose, r.frequency, r.duration].filter(Boolean).join(' · ')}
                  </li>
                ))}
              </ul>
            ) : (
              '—'
            )}
          </dd>
          <dt>Next visit</dt>
          <dd>{n.nextVisit?.value || '—'}</dd>
          {n.allergies.length > 0 && (
            <>
              <dt>Allergies</dt>
              <dd>
                <div className="chips">
                  {n.allergies.map((a) => (
                    <span key={a} className="chip chip-danger">
                      {a}
                    </span>
                  ))}
                </div>
              </dd>
            </>
          )}
          {n.notes.length > 0 && (
            <>
              <dt>Notes</dt>
              <dd>
                <ul className="plain-list">
                  {n.notes.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </dd>
            </>
          )}
        </dl>
      </div>
    </article>
  );
}
