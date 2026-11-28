// Clean A4 visit summary, shown only when printing (see @media print in styles.css).
import { TOOTH_STATUS_LABEL } from '../../../shared/types.ts';
import type { Patient, Visit } from '../../../shared/types.ts';
import { sortTeeth } from '../consult/noteOps.ts';
import { formatClock, formatDate, formatDateTime } from '../lib/util.ts';
import { LogoMark } from './Logo.tsx';
import { ToothChart } from './ToothChart.tsx';

export function PrintSummary({
  patient,
  visit,
  clinicName,
  doctorName,
}: {
  patient: Patient;
  visit: Visit;
  clinicName: string;
  doctorName: string;
}) {
  const n = visit.note;
  const teeth = sortTeeth(Object.keys(n.teeth)).map((k) => n.teeth[k]);
  return (
    <article className="print-sheet">
      <header className="print-head">
        <LogoMark size={40} />
        <div>
          <h1>{clinicName || 'Dental Clinic'}</h1>
          <p>Dental visit summary</p>
        </div>
        <div className="print-date">
          <div>{formatDate(visit.createdAt)}</div>
          <div>{formatClock(visit.createdAt)}</div>
        </div>
      </header>

      <table className="print-meta">
        <tbody>
          <tr>
            <th>Patient</th>
            <td>{patient.name}</td>
            <th>Age</th>
            <td>{patient.age ?? '—'}</td>
          </tr>
          <tr>
            <th>Visit</th>
            <td>{formatDateTime(visit.createdAt)}</td>
            <th>Recording</th>
            <td>{visit.consentAt ? `Consent given ${formatClock(visit.consentAt)}` : 'Dictated by doctor'}</td>
          </tr>
        </tbody>
      </table>

      {n.alerts.length > 0 && (
        <div className="print-alerts">
          <strong>Alerts:</strong> {n.alerts.join('; ')}
        </div>
      )}

      <h2>Chief complaint</h2>
      <p>{n.chiefComplaint?.value || '—'}</p>

      <h2>Findings</h2>
      {teeth.length ? (
        <>
          <div className="print-chart">
            <ToothChart teeth={n.teeth} size="mini" label="Tooth chart" />
          </div>
          <table className="print-table">
            <thead>
              <tr>
                <th>Tooth (FDI)</th>
                <th>Status</th>
                <th>Findings</th>
              </tr>
            </thead>
            <tbody>
              {teeth.map((t) => (
                <tr key={t.tooth}>
                  <td>{t.tooth}</td>
                  <td>{TOOTH_STATUS_LABEL[t.status]}</td>
                  <td>{t.findings.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p>—</p>
      )}

      <h2>Treatment plan</h2>
      {n.plan.length ? (
        <ol>
          {n.plan.map((p) => (
            <li key={p.id}>
              {p.procedure}
              {p.tooth ? ` on ${p.tooth}` : ''}
            </li>
          ))}
        </ol>
      ) : (
        <p>—</p>
      )}

      <h2>Prescription</h2>
      {n.prescriptions.length ? (
        <table className="print-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Medicine</th>
              <th>Dose</th>
              <th>Frequency</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {n.prescriptions.map((r, i) => (
              <tr key={r.id}>
                <td>{i + 1}</td>
                <td>{r.drug}</td>
                <td>{r.dose || '—'}</td>
                <td>{r.frequency || '—'}</td>
                <td>{r.duration || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>—</p>
      )}

      <div className="print-two">
        <div>
          <h2>Allergies</h2>
          <p>{n.allergies.length ? n.allergies.join(', ') : 'None recorded'}</p>
        </div>
        <div>
          <h2>Next visit</h2>
          <p>{n.nextVisit?.value || '—'}</p>
        </div>
      </div>

      {n.notes.length > 0 && (
        <>
          <h2>Notes</h2>
          <ul>
            {n.notes.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </>
      )}

      <footer className="print-foot">
        <div className="sign">
          <div className="sign-line" />
          <div>Doctor&rsquo;s signature{doctorName ? ` — ${doctorName}` : ''}</div>
        </div>
        <div className="print-generated">Prepared with ClinicScribe</div>
      </footer>
    </article>
  );
}
