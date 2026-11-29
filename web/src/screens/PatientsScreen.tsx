import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { api } from '../api.ts';
import type { Patient } from '../../../shared/types.ts';
import {
  asksForNewPatient,
  detectSingleMic,
  formAnswer,
  parsePatientCommand,
  parsePatientDetails,
  parseSpokenNumber,
  playChime,
  soundsLike,
  toHinglishName,
} from '../voice/index.ts';
import type { PatientDetails, PatientVoiceCommand, RecognizedSpeech, UseVoice } from '../voice/index.ts';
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

/** The new-patient form, filled by typing or by voice. */
interface Draft {
  name: string;
  age: string;
  phone: string;
}
const EMPTY_DRAFT: Draft = { name: '', age: '', phone: '' };

/** Speech that was not a clear command: what the doctor can do with it. */
interface HeardChoice {
  message: string;
  details: PatientDetails;
  matches: Patient[];
}

const PHONE_OK = /^[0-9+\-\s()]{3,20}$/;

function draftProblem(d: Draft): string | null {
  if (!d.name.trim()) return 'Say the patient’s name.';
  const n = Number(d.age);
  if (d.age.trim() !== '' && (!Number.isInteger(n) || n < 0 || n > 120)) return 'Check the age.';
  if (d.phone.trim() !== '' && !PHONE_OK.test(d.phone.trim())) return 'Check the mobile number.';
  return null;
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
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [byVoice, setByVoice] = useState(false);
  const [choice, setChoiceState] = useState<HeardChoice | null>(null);
  const [opening, setOpening] = useState(false);
  const [typed, setTyped] = useState('');
  const openingRef = useRef(false);

  const patientsRef = useRef<Patient[]>([]);
  const candidatesRef = useRef<string[]>([]);
  const listeningRef = useRef(false);
  const busyRef = useRef(false);
  const draftRef = useRef<Draft | null>(null);
  const choiceRef = useRef<HeardChoice | null>(null);

  const setDraft = (d: Draft | null) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const setChoice = (c: HeardChoice | null) => {
    choiceRef.current = c;
    setChoiceState(c);
  };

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

  /** Opens the new-patient form with whatever was heard, and asks for what is missing. */
  const openDraft = async (d: PatientDetails | null) => {
    setChoice(null);
    setByVoice(d !== null);
    const next: Draft = { name: d?.name ?? '', age: d?.age != null ? String(d.age) : '', phone: d?.phone ?? '' };
    setDraft(next);
    if (d) await askForMissing(next);
  };

  const askForMissing = async (d: Draft) => {
    if (!d.name.trim()) await speakSafe(voice, "Say the patient's name.");
    else if (!d.age.trim()) await speakSafe(voice, `${d.name}. What is the age?`);
    else await speakSafe(voice, `${d.name}, ${d.age}. Say add, or change it.`);
  };

  /** Speech while the form is open: details fill it, "add" saves it, "cancel" closes it. */
  const fillDraftByVoice = async (text: string) => {
    const cur = draftRef.current ?? EMPTY_DRAFT;
    const answer = formAnswer(text);
    if (answer === 'cancel') {
      setDraft(null);
      toast({ kind: 'info', title: 'Not added' });
      return;
    }
    if (answer === 'add') {
      const problem = draftProblem(cur);
      if (problem) {
        chime('error');
        await speakSafe(voice, problem);
      } else await submitDraft(cur, true);
      return;
    }
    const bare = safeNumber(text); // just "42" / "paintees"
    const d = bare != null ? { name: null, age: null, phone: null, namedClearly: false } : parsePatientDetails(text);
    const age = d.age ?? (bare != null && bare >= 1 && bare <= 120 ? bare : null);
    const name = d.name && (d.namedClearly || !cur.name.trim()) ? d.name : null;
    if (!name && age == null && !d.phone) {
      chime('error');
      toast({ kind: 'warn', title: 'Say the name, age or mobile number, then “add”.' });
      return;
    }
    const next: Draft = { name: name ?? cur.name, age: age != null ? String(age) : cur.age, phone: d.phone ?? cur.phone };
    setDraft(next);
    chime('ok');
    await askForMissing(next);
  };

  /** Speech while a choice is shown. Returns false when it was not an answer to it. */
  const answerChoice = async (text: string): Promise<boolean> => {
    const c = choiceRef.current;
    if (!c) return false;
    const answer = formAnswer(text);
    if (answer === 'cancel') {
      setChoice(null);
      return true;
    }
    if (asksForNewPatient(text) && !parsePatientDetails(text).name) {
      await openDraft(c.details);
      return true;
    }
    if (c.matches.length === 1 && /^(?:open|kholo|khol do|haan|yes)$/i.test(toHinglishName(text).trim())) {
      await openWithReady(c.matches[0]);
      return true;
    }
    if (c.matches.length === 0 && answer === 'add') {
      await openDraft(c.details);
      return true;
    }
    return false;
  };

  const openByName = async (name: string) => {
    const list = await api.listPatients(name);
    if (list.length === 1) {
      await openWithReady(list[0]);
      return;
    }
    if (list.length > 1) {
      setQuery(name);
      setPatients(list);
      patientsRef.current = list;
      setCands(list.map((p) => p.id));
      await speakSafe(voice, disambiguation(list));
      return;
    }
    chime('error');
    const matches = soundsLike(name, await api.listPatients());
    setChoice({
      message: matches.length ? `No “${name}” on the list. Did you mean:` : `No patient named “${name}”.`,
      details: { name, age: null, phone: null, namedClearly: true },
      matches,
    });
    await speakSafe(voice, matches.length === 1 ? `Did you mean ${matches[0].name}?` : `No patient named ${name}. Add as a new patient?`);
  };

  const handleVoice = async (speech: RecognizedSpeech) => {
    if (busyRef.current) return;
    setHeard(speech.text);
    if (speech.unclear) {
      toast({ kind: 'warn', title: "Can't hear clearly. Move the mic closer." });
      return;
    }
    const text = speech.isCommand ? speech.command ?? '' : (speech.raw ?? speech.text);
    busyRef.current = true;
    try {
      // After "Ramesh Kumar, 42 or 67?", the doctor can just say the age.
      if (candidatesRef.current.length) {
        const nums = (text.match(/\d+/g) ?? []).map(Number);
        const spoken = safeNumber(text); // "forty two" / "बयालीस"
        if (spoken != null) nums.push(spoken);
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
      const opening = cmd?.kind === 'open' ? cmd.name : null;
      if (draftRef.current && !opening) {
        await fillDraftByVoice(text);
        return;
      }
      if (choiceRef.current && !opening && (await answerChoice(text))) return;
      setChoice(null);

      if (opening) {
        setDraft(null);
        await openByName(toHinglishName(opening));
        return;
      }
      const d = parsePatientDetails(text);
      if (cmd?.kind === 'new' || asksForNewPatient(text)) {
        // "New patient, Ramesh Kumar, 42": everything needed was said, so go straight in.
        if (d.name && d.age != null) {
          const p = await api.createPatient({ name: d.name, age: d.age, phone: d.phone });
          toast({ kind: 'ok', title: `Added ${spokenPatient(p)}` });
          await openWithReady(p);
        } else await openDraft(d);
        return;
      }
      if (!d.name) {
        if (d.age != null || d.phone) await openDraft(d);
        else {
          chime('error');
          setChoice({ message: `Heard: “${speech.text}”. Say “Open Ramesh”, or say the new patient’s name and age.`, details: d, matches: [] });
        }
        return;
      }
      const all = await api.listPatients();
      const matches = soundsLike(d.name, all);
      if (matches.length) {
        setChoice({
          message: matches.length === 1 ? `${spokenPatient(matches[0])} is already on the list.` : `${matches.length} patients sound like ${d.name}.`,
          details: d,
          matches,
        });
        await speakSafe(voice, matches.length === 1 ? `${spokenPatient(matches[0])}. Say open, or new patient.` : `${matches.length} patients match.`);
      } else if (d.namedClearly || d.age != null || d.phone) await openDraft(d);
      else {
        setChoice({ message: `Heard: “${speech.text}”. Add ${d.name} as a new patient?`, details: d, matches: [] });
        await speakSafe(voice, `Add ${d.name} as a new patient?`);
      }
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

  const submitDraft = async (d: Draft, start: boolean) => {
    try {
      const p = await api.createPatient({
        name: titleCaseName(toHinglishName(d.name.trim())),
        age: d.age.trim() === '' ? null : Number(d.age),
        phone: d.phone.trim() || null,
      });
      setDraft(null);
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

  // Filled by voice, the form sits right under the mic; opened by tap, it sits above the list.
  const newPatientForm = draft && (
    <NewPatientForm
      draft={draft}
      byVoice={byVoice}
      listening={micOn}
      onChange={setDraft}
      onSubmit={submitDraft}
      onCancel={() => setDraft(null)}
    />
  );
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
          {byVoice && newPatientForm}
          {choice && (
            <div className="heard-choice" role="status">
              <p>{choice.message}</p>
              <div className="heard-choice-actions">
                {choice.matches.slice(0, 4).map((p) => (
                  <button key={p.id} type="button" className="btn btn-primary" onClick={() => void openWithReady(p)} disabled={opening}>
                    Open {spokenPatient(p)}
                  </button>
                ))}
                <button type="button" className="btn btn-secondary" onClick={() => void openDraft(choice.details)}>
                  <PlusIcon size={18} />
                  {choice.details.name ? `Add ${choice.details.name} as new` : 'Add new patient'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setChoice(null)}>
                  Dismiss
                </button>
              </div>
            </div>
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
            <button type="button" className="btn btn-secondary" onClick={() => {
                setByVoice(false);
                setDraft(draft && !byVoice ? null : (draft ?? EMPTY_DRAFT));
              }} aria-expanded={draft !== null}>
              <PlusIcon size={18} />
              New patient
            </button>
          </div>
        </div>

        {!byVoice && newPatientForm}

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
                      {p.phone && ` · ${p.phone}`}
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

function safeNumber(text: string): number | null {
  try {
    return parseSpokenNumber(text);
  } catch {
    return null;
  }
}

function NewPatientForm({
  draft,
  byVoice,
  listening,
  onChange,
  onSubmit,
  onCancel,
}: {
  draft: Draft;
  byVoice: boolean;
  listening: boolean;
  onChange: (d: Draft) => void;
  onSubmit: (d: Draft, start: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const startRef = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const problem = draftProblem(draft);
  const ageNum = Number(draft.age);
  const ageInvalid = draft.age.trim() !== '' && (!Number.isInteger(ageNum) || ageNum < 0 || ageNum > 120);
  const phoneInvalid = draft.phone.trim() !== '' && !PHONE_OK.test(draft.phone.trim());

  useEffect(() => {
    if (byVoice) formRef.current?.scrollIntoView({ block: 'nearest' });
  }, [byVoice]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem) return;
    setBusy(true);
    await onSubmit(draft, startRef.current);
    setBusy(false);
  };

  return (
    <form className="new-patient" onSubmit={submit} ref={formRef}>
      <label className="field field-wide" htmlFor="np-name">
        <span>Full name</span>
        <input
          id="np-name"
          type="text"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          autoFocus={!byVoice}
          required
          autoComplete="off"
        />
      </label>
      <label className="field" htmlFor="np-age">
        <span>Age</span>
        <input
          id="np-age"
          type="number"
          inputMode="numeric"
          min={0}
          max={120}
          value={draft.age}
          onChange={(e) => onChange({ ...draft, age: e.target.value })}
          aria-invalid={ageInvalid}
        />
      </label>
      <label className="field" htmlFor="np-phone">
        <span>Mobile (optional)</span>
        <input
          id="np-phone"
          type="tel"
          inputMode="tel"
          value={draft.phone}
          onChange={(e) => onChange({ ...draft, phone: e.target.value })}
          aria-invalid={phoneInvalid}
          autoComplete="off"
        />
      </label>
      {listening && (
        <p className="np-hint muted small">
          Or say it: &ldquo;naam Sunita Devi&rdquo;, &ldquo;umar 35&rdquo;, &ldquo;mobile 98…&rdquo;, then &ldquo;add&rdquo;.
        </p>
      )}
      <div className="new-patient-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || problem !== null} onClick={() => (startRef.current = true)}>
          Add and start consult
        </button>
        <button type="submit" className="btn btn-secondary" disabled={busy || problem !== null} onClick={() => (startRef.current = false)}>
          Add only
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
