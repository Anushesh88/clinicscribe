import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { api } from '../api.ts';
import type { Patient } from '../../../shared/types.ts';
import { detectSingleMic, parsePatientCommand, parseSpokenNumber, playChime } from '../voice/index.ts';
import type { PatientVoiceCommand, RecognizedSpeech, UseVoice } from '../voice/index.ts';
import { HistoryIcon, MicIcon, PlayIcon, PlusIcon, SearchIcon, SendIcon, SparkIcon } from '../components/icons.tsx';
import type { PushToast } from '../components/Toasts.tsx';
import { disambiguation, errorMessage, formatDate, formatToday, isToday, spokenPatient, titleCaseName } from '../lib/util.ts';
import { speakSafe, typedSpeech } from '../lib/voiceHelpers.ts';
import { useVoiceRoute } from '../lib/voiceRoute.ts';
import type { VoiceHandlerRef } from '../lib/voiceRoute.ts';

const PHONE = detectSingleMic();

function chime(kind: 'ok' | 'error' | 'alert') {
  try {
    playChime(kind);
  } catch {
    /* ignore */
  }
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

export function PatientsScreen({
  voice,
  handlerRef,
  toast,
  onOpenConsult,
  onOpenHistory,
  onRunDemo,
  demoStarting,
}: {
  voice: UseVoice;
  handlerRef: VoiceHandlerRef;
  toast: PushToast;
  onOpenConsult: (p: Patient) => void;
  onOpenHistory: (patientId: string) => void;
  onRunDemo: () => void;
  demoStarting: boolean;
}) {
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState<Patient[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [opening, setOpening] = useState(false);
  const [typed, setTyped] = useState('');
  const openingRef = useRef(false);

  const patientsRef = useRef<Patient[]>([]);
  const candidatesRef = useRef<string[]>([]);
  const listeningRef = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const h = window.setTimeout(
      async () => {
        try {
          const list = await api.listPatients(query.trim() || undefined);
          if (cancelled) return;
          setPatients(list);
          patientsRef.current = list;
          setLoadError(null);
        } catch (e) {
          if (!cancelled) setLoadError(errorMessage(e));
        }
      },
      query ? 220 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(h);
    };
  }, [query, reloadKey]);

  // Retry quietly while the server is unreachable.
  useEffect(() => {
    if (!loadError) return;
    const h = window.setTimeout(() => setReloadKey((k) => k + 1), 5000);
    return () => window.clearTimeout(h);
  }, [loadError]);

  useEffect(
    () => () => {
      if (listeningRef.current) {
        try {
          voice.stop();
        } catch {
          /* ignore */
        }
      }
    },
    // stop only on unmount
    [],
  );

  const setCands = (ids: string[]) => {
    candidatesRef.current = ids;
    setCandidates(ids);
  };

  const stopMic = () => {
    if (listeningRef.current) {
      try {
        voice.stop();
      } catch {
        /* ignore */
      }
    }
    listeningRef.current = false;
    setListening(false);
  };

  const toggleMic = () => {
    if (listeningRef.current && voice.state !== 'error') {
      stopMic();
      return;
    }
    setHeard('');
    try {
      voice.start();
    } catch {
      /* reported via voice.error */
    }
    listeningRef.current = true;
    setListening(true);
  };

  /** "Ramesh Kumar, 42. Ready." then open the consultation. */
  const openWithReady = async (p: Patient) => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    stopMic();
    setCands([]);
    await speakSafe(voice, `${spokenPatient(p)}. Ready.`);
    onOpenConsult(p);
  };

  const handleVoice = async (speech: RecognizedSpeech) => {
    if (busyRef.current) return;
    setHeard(speech.text);
    if (speech.unclear) {
      toast({ kind: 'warn', title: "Can't hear clearly. Move the mic closer." });
      return;
    }
    const text = speech.isCommand ? speech.command ?? '' : speech.text;
    busyRef.current = true;
    try {
      // After "Ramesh Kumar, 42 or 67?", the doctor can just say the age.
      if (candidatesRef.current.length) {
        const nums = (text.match(/\d+/g) ?? []).map(Number);
        try {
          const spoken = parseSpokenNumber(text); // "forty two" / "बयालीस"
          if (spoken != null) nums.push(spoken);
        } catch {
          /* ignore */
        }
        const pick = patientsRef.current.filter(
          (p) => candidatesRef.current.includes(p.id) && p.age != null && nums.includes(p.age),
        );
        if (pick.length === 1) {
          await openWithReady(pick[0]);
          return;
        }
      }
      let cmd: PatientVoiceCommand | null = null;
      try {
        cmd = parsePatientCommand(text);
      } catch {
        cmd = null;
      }
      if (!cmd) {
        chime('error');
        toast({ kind: 'warn', title: 'Try “New patient Ramesh Kumar 42” or “Open Ramesh”.', lines: [`Heard: “${speech.text}”`] });
        return;
      }
      if (cmd.kind === 'new') {
        const p = await api.createPatient({ name: titleCaseName(cmd.name), age: cmd.age });
        toast({ kind: 'ok', title: `Added ${spokenPatient(p)}` });
        await openWithReady(p);
        return;
      }
      const list = await api.listPatients(cmd.name);
      if (list.length === 0) {
        chime('error');
        setQuery(cmd.name);
        toast({ kind: 'warn', title: `No patient named “${cmd.name}”` });
        await speakSafe(voice, `No patient named ${cmd.name}.`);
        return;
      }
      if (list.length === 1) {
        await openWithReady(list[0]);
        return;
      }
      setQuery(cmd.name);
      setPatients(list);
      patientsRef.current = list;
      setCands(list.map((p) => p.id));
      await speakSafe(voice, disambiguation(list));
    } catch (e) {
      chime('error');
      toast({ kind: 'error', title: 'Something went wrong', lines: [errorMessage(e)] });
    } finally {
      busyRef.current = false;
    }
  };

  useVoiceRoute(handlerRef, (s) => {
    void handleVoice(s);
  });

  /** Typed, or spoken through the phone keyboard's mic: the same path as speech. */
  const submitTyped = (e: FormEvent) => {
    e.preventDefault();
    if (!typed.trim()) return;
    void handleVoice(typedSpeech(typed));
    setTyped('');
  };
  const micOn = listening && voice.state !== 'error';

  const createPatient = async (name: string, age: number | null, start: boolean) => {
    try {
      const p = await api.createPatient({ name: titleCaseName(name), age });
      setShowNew(false);
      toast({ kind: 'ok', title: `Added ${spokenPatient(p)}` });
      if (start) await openWithReady(p);
      else {
        setQuery('');
        setReloadKey((k) => k + 1);
      }
    } catch (e) {
      toast({ kind: 'error', title: "Couldn't add the patient", lines: [errorMessage(e)] });
    }
  };

  const todayCount = patients?.filter((p) => isToday(p.lastVisitAt)).length ?? 0;

  return (
    <div className="patients">
      <div className="hero-row">
        <section className="card voice-card" aria-labelledby="voice-card-title">
          <h2 id="voice-card-title">Speak to start</h2>
          <button
            type="button"
            className={`mic-big ${micOn ? 'is-listening' : ''}`}
            onClick={toggleMic}
            disabled={!voice.supported || opening}
            aria-pressed={micOn}
            aria-label={micOn ? 'Stop listening' : 'Start listening for a patient command'}
            style={micOn ? ({ '--lvl': String(Math.min(1, voice.level * 1.5)) } as CSSProperties) : undefined}
          >
            <MicIcon size={40} />
          </button>
          <p className="voice-hint">
            {voice.supported ? (
              micOn ? (
                <>Listening… say a command</>
              ) : (
                <>Tap the mic, then say</>
              )
            ) : (
              <>Live voice needs Chrome or Edge.</>
            )}
          </p>
          <ul className="voice-examples">
            <li>&ldquo;New patient, Ramesh Kumar, 42&rdquo;</li>
            <li>&ldquo;Naya patient Ramesh Kumar 42 saal&rdquo;</li>
            <li>&ldquo;Open Ramesh&rdquo;</li>
          </ul>
          {(voice.interim || heard) && (
            <p className="voice-heard" aria-live="polite">
              <span className="muted">Heard:</span> <em>{voice.interim || heard}</em>
            </p>
          )}
          {(PHONE || !voice.supported || voice.state === 'error') && (
            <form className="voice-typed" onSubmit={submitTyped}>
              <label htmlFor="patient-command" className="type-label">
                Type a command{PHONE && ', or speak with your keyboard\u2019s mic'}
              </label>
              <div className="type-row">
                <input
                  id="patient-command"
                  type="text"
                  data-type-box=""
                  enterKeyHint="send"
                  autoComplete="off"
                  spellCheck={false}
                  value={typed}
                  disabled={opening}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder="e.g. Open Ramesh"
                />
                <button type="submit" className="btn btn-primary" disabled={opening || !typed.trim()}>
                  <SendIcon size={18} />
                  <span>Send</span>
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="card demo-card" aria-labelledby="demo-card-title">
          <div className="demo-card-icon" aria-hidden="true">
            <SparkIcon size={28} />
          </div>
          <h2 id="demo-card-title">See it in 60 seconds</h2>
          <p>
            Plays a scripted Hinglish consultation for <strong>Ramesh Kumar, 42</strong>: consent, findings, a tooth marked
            missing, a penicillin allergy alert, prescriptions, then the voice review and save.
          </p>
          <p className="muted small">Works with no microphone and no AI key, in any browser.</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={onRunDemo} disabled={demoStarting}>
            <PlayIcon size={20} />
            {demoStarting ? 'Starting…' : 'Run demo consultation'}
          </button>
        </section>
      </div>

      <section className="card list-card" aria-labelledby="list-title">
        <div className="list-head">
          <div>
            <h2 id="list-title">Patients</h2>
            <p className="muted small">
              {formatToday()}
              {todayCount > 0 && ` · ${todayCount} seen today`}
            </p>
          </div>
          <div className="list-tools">
            <label className="search" htmlFor="patient-search">
              <SearchIcon size={18} />
              <span className="sr-only">Search patients</span>
              <input
                id="patient-search"
                type="search"
                placeholder="Search by name"
                value={query}
                autoComplete="off"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCands([]);
                }}
              />
            </label>
            <button type="button" className="btn btn-secondary" onClick={() => setShowNew((s) => !s)} aria-expanded={showNew}>
              <PlusIcon size={18} />
              New patient
            </button>
          </div>
        </div>

        {showNew && <NewPatientForm onCreate={createPatient} onCancel={() => setShowNew(false)} />}

        {candidates.length > 1 && (
          <p className="candidates-hint" role="status">
            {candidates.length} patients match. Say the age, or tap one.
          </p>
        )}

        {loadError && (
          <div className="list-error" role="alert">
            <strong>Can&rsquo;t load patients.</strong> {loadError}{' '}
            <button type="button" className="link-btn" onClick={() => setReloadKey((k) => k + 1)}>
              Retry
            </button>
          </div>
        )}

        {patients === null && !loadError && <p className="muted list-empty">Loading patients…</p>}
        {patients && patients.length === 0 && (
          <p className="muted list-empty">{query ? `No patient matches “${query}”.` : 'No patients yet. Add one, or run the demo.'}</p>
        )}

        {patients && patients.length > 0 && (
          <ul className="patient-list">
            {patients.map((p) => {
              const hl = candidates.includes(p.id);
              return (
                <li key={p.id} className={`patient-row ${hl ? 'is-candidate' : ''}`}>
                  <span className="avatar" aria-hidden="true">
                    {initials(p.name)}
                  </span>
                  <div className="patient-main">
                    <span className="patient-name">{p.name}</span>
                    <span className="patient-meta muted">
                      {p.age != null ? `${p.age} y` : 'Age not set'}
                      {' · '}
                      {p.lastVisitAt ? (isToday(p.lastVisitAt) ? 'Seen today' : `Last visit ${formatDate(p.lastVisitAt)}`) : 'No visits yet'}
                      {p.visitCount ? ` · ${p.visitCount} visit${p.visitCount === 1 ? '' : 's'}` : ''}
                    </span>
                  </div>
                  <div className="patient-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => onOpenHistory(p.id)}>
                      <HistoryIcon size={18} />
                      <span>History</span>
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => void openWithReady(p)} disabled={opening}>
                      <MicIcon size={18} />
                      <span>Start consult</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function NewPatientForm({
  onCreate,
  onCancel,
}: {
  onCreate: (name: string, age: number | null, start: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [busy, setBusy] = useState(false);
  const startRef = useRef(true);
  const ageNum = age.trim() === '' ? null : Number(age);
  const ageInvalid = ageNum != null && (!Number.isInteger(ageNum) || ageNum < 0 || ageNum > 120);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || ageInvalid) return;
    setBusy(true);
    await onCreate(name.trim(), ageNum, startRef.current);
    setBusy(false);
  };

  return (
    <form className="new-patient" onSubmit={submit}>
      <label className="field field-wide" htmlFor="np-name">
        <span>Full name</span>
        <input id="np-name" type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus required autoComplete="off" />
      </label>
      <label className="field" htmlFor="np-age">
        <span>Age</span>
        <input
          id="np-age"
          type="number"
          inputMode="numeric"
          min={0}
          max={120}
          value={age}
          onChange={(e) => setAge(e.target.value)}
          aria-invalid={ageInvalid}
        />
      </label>
      <div className="new-patient-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim() || ageInvalid} onClick={() => (startRef.current = true)}>
          Add and start consult
        </button>
        <button type="submit" className="btn btn-secondary" disabled={busy || !name.trim() || ageInvalid} onClick={() => (startRef.current = false)}>
          Add only
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
