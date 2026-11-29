// ClinicScribe app shell: header, banners, state-based navigation (no router) and the one voice hook.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { api, clearDemoData, IS_STATIC } from './api.ts';
import type { HealthResponse, Lang, Patient, Visit } from '../../shared/types.ts';
import { BUILD_ID, useVoice } from './voice/index.ts';
import type { RecognizedSpeech, UseVoice, VoiceErrorInfo } from './voice/index.ts';
import { Banner } from './components/Banner.tsx';
import type { BannerTone } from './components/Banner.tsx';
import { LogoMark } from './components/Logo.tsx';
import { PhoneVoiceHelp } from './components/PhoneVoiceHelp.tsx';
import { ToastStack, useToasts } from './components/Toasts.tsx';
import { ConsultScreen } from './consult/ConsultScreen.tsx';
import type { Phase } from './consult/useConsult.ts';
import { DEMO_PATIENT } from './demo/script.ts';
import { HistoryScreen } from './screens/HistoryScreen.tsx';
import { PatientsScreen } from './screens/PatientsScreen.tsx';
import { errorMessage, isLang, LANG_OPTIONS, spokenPatient, storageGet, storageSet, uid } from './lib/util.ts';
import { speakSafe } from './lib/voiceHelpers.ts';
import type { VoiceHandler } from './lib/voiceRoute.ts';

type View =
  | { name: 'patients' }
  | { name: 'consult'; patient: Patient; demo: boolean; key: string }
  | { name: 'history'; patientId: string };

const LANG_KEY = 'clinicscribe.lang';

interface VoiceBanner {
  code: string;
  tone: BannerTone;
  title: string;
  body?: string;
}

function voiceBanner(supported: boolean, err: VoiceErrorInfo | null): VoiceBanner | null {
  if (!supported || err?.code === 'not-supported') {
    return { code: 'not-supported', tone: 'neutral', title: 'Live voice needs Chrome or Edge. You can still type or run the demo.' };
  }
  if (!err) return null;
  switch (err.code) {
    case 'not-allowed':
      return {
        code: 'not-allowed',
        tone: 'error',
        title: 'Microphone access is blocked.',
        body: 'Click the lock or microphone icon in the address bar, allow the microphone for this site, then tap Start mic or Resume. You can keep typing meanwhile.',
      };
    case 'no-mic':
      return { code: 'no-mic', tone: 'error', title: 'No microphone found.', body: 'Connect a microphone, or type what was said.' };
    case 'mic-busy':
      return { code: 'mic-busy', tone: 'error', title: err.message, body: 'You can type what was said meanwhile.' };
    case 'network':
      return { code: 'network', tone: 'error', title: 'Speech service unreachable. Check your internet.', body: 'The transcript so far is kept.' };
    default:
      return { code: `other:${err.message}`, tone: 'warn', title: err.message || 'Voice error.' };
  }
}

function EngineBadge({ health, serverDown }: { health: HealthResponse | null; serverDown: boolean }) {
  if (serverDown && !health) return <span className="badge badge-error">Server offline</span>;
  if (!health) return <span className="badge">Connecting…</span>;
  if (!health.llm.keySet) return <span className="badge badge-neutral">AI key not set: using built-in rules</span>;
  const provider = health.llm.provider ?? 'LLM';
  return (
    <span className="badge badge-ai" title={health.llm.model ? `Model: ${health.llm.model}` : undefined}>
      AI: {provider}
    </span>
  );
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const v = storageGet(LANG_KEY);
    return isLang(v) ? v : 'hi-IN';
  });
  const handlerRef = useRef<VoiceHandler | null>(null);
  const onFinal = useCallback((s: RecognizedSpeech) => {
    handlerRef.current?.(s);
  }, []);
  const voice: UseVoice = useVoice({ lang, onFinal, listenWhilePaused: true });
  const { toasts, push: toast, dismiss } = useToasts();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [serverDown, setServerDown] = useState(false);
  const [view, setView] = useState<View>({ name: 'patients' });
  const [phase, setPhase] = useState<Phase>('consent');
  const [historyName, setHistoryName] = useState<string | null>(null);
  const [dismissedBanner, setDismissedBanner] = useState<string | null>(null);
  const [demoStarting, setDemoStarting] = useState(false);
  const dirtyRef = useRef(false);

  // Engine badge; retries while the server is unreachable.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const check = async () => {
      try {
        const h = await api.health();
        if (cancelled) return;
        setHealth(h);
        setServerDown(false);
      } catch {
        if (cancelled) return;
        setServerDown(true);
        timer = window.setTimeout(check, 5000);
      }
    };
    void check();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const changeLang = (l: Lang) => {
    setLang(l);
    storageSet(LANG_KEY, l);
  };

  const navigate = useCallback(
    (next: View, force = false) => {
      if (!force && view.name === 'consult' && dirtyRef.current) {
        if (!window.confirm('Leave this consultation? The note has not been saved.')) return;
      }
      dirtyRef.current = false;
      if (next.name === 'consult') setPhase('consent');
      if (next.name === 'history') setHistoryName(null);
      setView(next);
      try {
        window.scrollTo(0, 0);
      } catch {
        /* ignore */
      }
    },
    [view.name],
  );

  const openConsult = useCallback(
    (patient: Patient, demo = false) => navigate({ name: 'consult', patient, demo, key: uid('consult') }),
    [navigate],
  );

  const onSaved = useCallback(
    (visit: Visit) => {
      toast({ kind: 'ok', title: 'Visit saved' });
      navigate({ name: 'history', patientId: visit.patientId }, true);
    },
    [navigate, toast],
  );

  const onDirtyChange = useCallback((d: boolean) => {
    dirtyRef.current = d;
  }, []);

  const runDemo = async () => {
    if (demoStarting) return;
    setDemoStarting(true);
    try {
      const list = await api.listPatients(DEMO_PATIENT.name);
      let p = list.find((x) => x.name.trim().toLowerCase() === DEMO_PATIENT.name.toLowerCase() && x.age === DEMO_PATIENT.age);
      if (!p) p = await api.createPatient({ name: DEMO_PATIENT.name, age: DEMO_PATIENT.age });
      await speakSafe(voice, `${spokenPatient(p)}. Ready.`);
      openConsult(p, true);
    } catch (e) {
      toast({ kind: 'error', title: "Couldn't start the demo", lines: [errorMessage(e)] });
    } finally {
      setDemoStarting(false);
    }
  };

  const screenLabel =
    view.name === 'patients'
      ? 'Patients'
      : view.name === 'history'
        ? 'History'
        : phase === 'consent'
          ? 'Consent'
          : phase === 'review'
            ? 'Review'
            : 'Consultation';
  const subject = view.name === 'consult' ? view.patient.name : view.name === 'history' ? historyName : null;

  useEffect(() => {
    document.title = `ClinicScribe · ${screenLabel}${subject ? ` · ${subject}` : ''}`;
  }, [screenLabel, subject]);

  const vb = voiceBanner(voice.supported, voice.error);
  const phoneHelpCode = `phone:${voice.phoneHelp}`;
  useEffect(() => {
    if (!voice.phoneHelp && dismissedBanner?.startsWith('phone:')) setDismissedBanner(null); // show it again next time
  }, [voice.phoneHelp, dismissedBanner]);
  const goHome = (e?: MouseEvent) => {
    e?.preventDefault();
    if (view.name !== 'patients') navigate({ name: 'patients' });
  };

  return (
    <>
      <div className="app-shell">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="app-header">
          <a className="brand" href="#patients" onClick={goHome} aria-label="ClinicScribe home: patients">
            <LogoMark />
            <span className="brand-text">
              <h1>ClinicScribe</h1>
              <span className="brand-sub">Voice scribe for dental clinics</span>
            </span>
          </a>
          <nav className="crumbs" aria-label="Current screen">
            {view.name !== 'patients' && (
              <>
                <button type="button" className="crumb-link" onClick={() => goHome()}>
                  Patients
                </button>
                <span className="crumb-sep" aria-hidden="true">
                  /
                </span>
              </>
            )}
            <span className="crumb-current" aria-current="page">
              {screenLabel}
              {subject && <span className="crumb-subject"> · {subject}</span>}
            </span>
          </nav>
          <div className="header-right">
            <EngineBadge health={health} serverDown={serverDown} />
            <label className="lang-select" htmlFor="lang-select">
              <span className="sr-only">Speech language</span>
              <select id="lang-select" value={lang} onChange={(e) => changeLang(e.target.value as Lang)}>
                {LANG_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>

        <div className="banners" aria-live="polite">
          {IS_STATIC && view.name === 'patients' && (
            <Banner tone="neutral" title="Public demo: please don't enter real patient details.">
              Notes are kept only in this browser. Live voice sends audio to your browser's speech service.{' '}
              <button
                type="button"
                className="crumb-link"
                onClick={() => void clearDemoData().then(() => window.location.reload())}
              >
                Clear demo data
              </button>{' '}
              <span className="muted small">Version {BUILD_ID}</span>
            </Banner>
          )}
          {serverDown && (
            <Banner tone="error" title="Can't reach the ClinicScribe server.">
              Start it with <code>npm run dev</code> or <code>docker compose up</code>. Retrying…
            </Banner>
          )}
          {voice.phoneHelp && dismissedBanner !== phoneHelpCode && (
            <PhoneVoiceHelp
              reason={voice.phoneHelp}
              onDismiss={() => setDismissedBanner(phoneHelpCode)}
            />
          )}
          {vb && !voice.phoneHelp && dismissedBanner !== vb.code && (
            <Banner
              tone={vb.tone}
              icon="mic"
              title={vb.title}
              onDismiss={() => setDismissedBanner(vb.code)}
            >
              {vb.body}
            </Banner>
          )}
        </div>

        <main id="main" className="app-main" tabIndex={-1}>
          {view.name === 'patients' && (
            <PatientsScreen
              voice={voice}
              handlerRef={handlerRef}
              toast={toast}
              onOpenConsult={(p) => openConsult(p)}
              onOpenHistory={(id) => navigate({ name: 'history', patientId: id })}
              onRunDemo={() => void runDemo()}
              demoStarting={demoStarting}
            />
          )}
          {view.name === 'consult' && (
            <ConsultScreen
              key={view.key}
              patient={view.patient}
              lang={lang}
              voice={voice}
              handlerRef={handlerRef}
              toast={toast}
              demo={view.demo}
              onSaved={onSaved}
              onPhaseChange={setPhase}
              onDirtyChange={onDirtyChange}
            />
          )}
          {view.name === 'history' && (
            <HistoryScreen
              key={view.patientId}
              patientId={view.patientId}
              onStartConsult={(p) => openConsult(p)}
              onBack={() => navigate({ name: 'patients' })}
              onLoaded={(p) => setHistoryName(p.name)}
            />
          )}
        </main>
      </div>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
