import { useEffect, useRef } from 'react';
import type { Patient } from '../../../shared/types.ts';
import { spokenPatient } from '../lib/util.ts';
import { MicIcon } from './icons.tsx';

export const CONSENT_LINES: { lang: string; label: string; text: string }[] = [
  {
    lang: 'hi',
    label: 'हिन्दी',
    text: 'क्या आप इस परामर्श को रिकॉर्ड करने की अनुमति देते हैं? यह सिर्फ़ आपके इलाज के रिकॉर्ड के लिए है।',
  },
  {
    lang: 'en',
    label: 'English',
    text: 'Do you agree to this consultation being recorded? It is only for your treatment record.',
  },
  {
    lang: 'ta',
    label: 'தமிழ்',
    text: 'இந்த ஆலோசனையைப் பதிவு செய்ய நீங்கள் சம்மதிக்கிறீர்களா? இது உங்கள் சிகிச்சைப் பதிவுக்காக மட்டுமே.',
  },
];

export function ConsentOverlay({
  patient,
  heard,
  hint,
  listening,
  onYes,
  onNo,
}: {
  patient: Patient;
  heard: string;
  hint: string | null;
  listening: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    yesRef.current?.focus();
  }, []);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="consent-title">
      <div className="overlay-card consent-card">
        <p className="eyebrow">{spokenPatient(patient)}</p>
        <h2 id="consent-title">Please take the patient&rsquo;s consent to record</h2>
        <ul className="consent-lines">
          {CONSENT_LINES.map((l) => (
            <li key={l.lang} lang={l.lang}>
              <span className="consent-lang">{l.label}</span>
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
        <div className={`consent-listen ${listening ? 'is-listening' : ''}`}>
          <MicIcon size={18} />
          <span>
            {listening ? 'Listening for ' : 'Patient can say '}
            <b>haan · yes · theek hai · sari</b> or <b>nahi · no</b>
          </span>
        </div>
        <div className="consent-heard" aria-live="polite">
          {heard ? (
            <>
              <span className="muted">Heard:</span> <em>&ldquo;{heard}&rdquo;</em>
            </>
          ) : (
            <span className="muted">Waiting for the patient&rsquo;s answer…</span>
          )}
          {hint && <div className="consent-hint">{hint}</div>}
        </div>
        <div className="consent-actions">
          <button ref={yesRef} type="button" className="btn btn-primary btn-lg" onClick={onYes}>
            Patient agrees — start recording
          </button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={onNo}>
            Patient declines — dictation mode
          </button>
        </div>
      </div>
    </div>
  );
}
