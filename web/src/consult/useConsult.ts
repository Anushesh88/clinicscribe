// The consultation engine: one session (consent -> consult -> review -> save), one pipeline for
// mic, typed input and demo, and one serialized request queue so the note never races.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { emptyNote, pendingConfirmations, TOOTH_STATUS_LABEL } from '../../../shared/types.ts';
import type {
  Change,
  ChangeKind,
  CommandResponse,
  ConsultMode,
  DentalNote,
  Lang,
  Patient,
  PendingItem,
  Speaker,
  ToothStatus,
  TranscriptLine,
  Visit,
} from '../../../shared/types.ts';
import { playChime } from '../voice/index.ts';
import type { LocalCommand, RecognizedSpeech, UseVoice } from '../voice/index.ts';
import type { PushToast } from '../components/Toasts.tsx';
import type { InterimLine } from '../components/Transcript.tsx';
import { cleanCommand, consentAnswer, localCommand, reviewYesNo, speakSafe, typedSpeech } from '../lib/voiceHelpers.ts';
import { errorMessage, formatClock, itemsNeedCheck, nowIso, uid } from '../lib/util.ts';
import { confirmItem, editItem as editItemOp, setToothStatus as setToothStatusOp } from './noteOps.ts';
import type { EditValues } from './noteOps.ts';

export type Phase = 'consent' | 'consult' | 'review';
export type InputSource = 'mic' | 'typed' | 'demo';

export interface ReviewLogEntry {
  id: string;
  who: 'scribe' | 'doctor';
  text: string;
  unclear?: boolean;
}

export interface ConsultOptions {
  patient: Patient;
  lang: Lang;
  voice: UseVoice;
  toast: PushToast;
  /** True while the scripted demo drives the session: the mic is never started. */
  demoActive: boolean;
  onSaved: (visit: Visit) => void;
}

/** What the demo runner needs to drive a session through the same pipeline. */
export interface DemoDriver {
  phase: () => Phase;
  focus: () => PendingItem | null;
  setInterim: (line: InterimLine | null) => void;
  consent: (text: string) => void;
  consultLine: (text: string, speaker: Speaker) => void;
  reviewLine: (text: string) => void;
  waitIdle: () => Promise<void>;
}

const UNKNOWN_REPLY = "Sorry, I didn't get that. Try pause, resume, note, change or save.";
const UNCLEAR_TEXT = "Can't hear clearly. Move the mic closer.";

function chime(kind: 'ok' | 'error' | 'alert'): void {
  try {
    playChime(kind);
  } catch {
    /* audio blocked: ignore */
  }
}

export function sameItem(
  a: { kind: ChangeKind; key: string } | null | undefined,
  b: { kind: ChangeKind; key: string } | null | undefined,
): boolean {
  return !!a && !!b && a.kind === b.kind && a.key === b.key;
}

/** useState + a ref that always holds the latest value (async tasks read refs, never stale state). */
function useStateRef<T>(initial: T) {
  const [state, setState] = useState<T>(initial);
  const ref = useRef<T>(initial);
  const set = useCallback((v: T) => {
    ref.current = v;
    setState(v);
  }, []);
  return [state, ref, set] as const;
}

export function useConsult(opts: ConsultOptions) {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const [phase, phaseRef, setPhase] = useStateRef<Phase>('consent');
  const [note, noteRef, setNoteRaw] = useStateRef<DentalNote>(emptyNote());
  const [transcript, transcriptRef, setTranscript] = useStateRef<TranscriptLine[]>([]);
  const [mode, modeRef, setMode] = useStateRef<ConsultMode>('conversation');
  const [consentAt, consentAtRef, setConsentAt] = useStateRef<string | null>(null);
  const [paused, pausedRef, setPaused] = useStateRef(false);
  const [focus, focusRef, setFocus] = useStateRef<PendingItem | null>(null);
  const [micStarted, micStartedRef, setMicStarted] = useStateRef(false);
  const [reviewLog, reviewLogRef, setReviewLog] = useStateRef<ReviewLogEntry[]>([]);
  const [saved, savedRef, setSaved] = useStateRef(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [highlights, setHighlights] = useState<Record<string, number>>({});
  const [toothTicks, setToothTicks] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [failed, setFailed] = useState<Record<string, true>>({});
  const [saving, setSaving] = useState(false);
  const [consentHeard, setConsentHeard] = useState('');
  const [consentHint, setConsentHint] = useState<string | null>(null);
  const [interim, setInterim] = useState<InterimLine | null>(null);

  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const aliveRef = useRef(true);
  const unknownStreak = useRef(0);
  const promptedRef = useRef(false);
  const dictationStartedRef = useRef(false);
  const failedLines = useRef(new Map<string, { line: TranscriptLine; hint?: Speaker }>());
  /** Line id -> the words exactly as recognised (the transcript shows them in Hinglish). */
  const rawText = useRef(new Map<string, string>());
  /** Lines that changed nothing in the note: each offers "Add to notes". */
  const [unused, unusedRef, setUnused] = useStateRef<Record<string, true>>({});

  const toast: PushToast = (t) => optsRef.current.toast(t);

  // ---------- lifecycle ----------
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      try {
        optsRef.current.voice.stop();
      } catch {
        /* ignore */
      }
    };
  }, []);

  // ---------- serialized queue ----------
  /** Every note-changing step runs here, one at a time, reading the latest note when it starts. */
  const enqueue = useCallback((task: () => Promise<void>): Promise<void> => {
    setBusy((b) => b + 1);
    const run = queueRef.current
      .then(() => (aliveRef.current ? task() : undefined))
      .catch((err: unknown) => {
        console.error('[consult] task failed', err);
      })
      .finally(() => setBusy((b) => Math.max(0, b - 1)));
    queueRef.current = run;
    return run;
  }, []);

  const waitIdle = useCallback(async () => {
    for (;;) {
      const q = queueRef.current;
      await q;
      if (q === queueRef.current) return;
    }
  }, []);

  const say = useCallback(async (text: string) => {
    if (!aliveRef.current || !text.trim()) return;
    await speakSafe(optsRef.current.voice, text, 'en-IN');
  }, []);

  // ---------- transcript / note helpers ----------
  const addLine = (partial: Partial<TranscriptLine> & { text: string }): TranscriptLine => {
    const line: TranscriptLine = { id: uid('line'), at: nowIso(), speaker: 'unknown', kind: 'speech', ...partial };
    setTranscript([...transcriptRef.current, line]);
    return line;
  };
  const systemLine = (text: string) => addLine({ text, kind: 'system', speaker: 'unknown' });
  const updateLine = (id: string, patch: Partial<TranscriptLine>) => {
    setTranscript(transcriptRef.current.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };
  const logReview = (who: ReviewLogEntry['who'], text: string, unclear?: boolean) => {
    if (!text.trim()) return;
    setReviewLog([...reviewLogRef.current, { id: uid('rl'), who, text, unclear }]);
  };

  /** Sets the note and reacts to alert changes (chime + toast; the banner reads note.alerts). */
  const applyNote = (next: DentalNote) => {
    const prev = noteRef.current;
    setNoteRaw(next);
    const added = next.alerts.filter((a) => !prev.alerts.includes(a));
    const cleared = prev.alerts.filter((a) => !next.alerts.includes(a));
    if (added.length) {
      chime('alert');
      toast({ kind: 'alert', title: 'Safety alert', lines: added });
    }
    if (cleared.length) toast({ kind: 'ok', title: 'Alert cleared', lines: cleared });
  };

  const markChanged = (changes: Change[]) => {
    if (!changes.length) return;
    const until = Date.now() + 2000;
    setHighlights((prev) => {
      const n = { ...prev };
      for (const c of changes) n[`${c.kind}:${c.key}`] = until;
      return n;
    });
    const teeth = changes.filter((c) => c.kind === 'tooth');
    if (teeth.length) {
      setToothTicks((prev) => {
        const n = { ...prev };
        for (const c of teeth) n[c.key] = (n[c.key] ?? 0) + 1;
        return n;
      });
    }
    window.setTimeout(() => {
      const now = Date.now();
      setHighlights((prev) => {
        const n: Record<string, number> = {};
        for (const [k, v] of Object.entries(prev)) if (v > now) n[k] = v;
        return n;
      });
    }, 2100);
  };

  const isHighlighted = useCallback(
    (kind: ChangeKind, key: string) => (highlights[`${kind}:${key}`] ?? 0) > Date.now(),
    [highlights],
  );

  const toastChanges = (changes: Change[], title?: string) => {
    if (!changes.length) return;
    const needs = changes.some((c) => c.needsConfirm);
    toast({
      kind: needs ? 'warn' : 'ok',
      title: title || (changes.length === 1 ? 'Note updated' : `${changes.length} updates`),
      lines: changes.map((c) => (c.needsConfirm ? `${c.label} — needs your check` : c.label)),
    });
  };

  // ---------- mic control ----------
  const startMic = () => {
    const { voice, demoActive } = optsRef.current;
    if (demoActive || !voice.supported || !aliveRef.current) return;
    try {
      voice.start();
    } catch {
      /* the voice hook reports errors through voice.error */
    }
    setMicStarted(true);
  };

  /** Not asked for by a tap: skipped on a phone that already refused the mic (each try shows a system error). */
  const autoStartMic = () => {
    if (!optsRef.current.voice.phoneBlocked) startMic();
  };

  const pauseListening = () => {
    if (pausedRef.current) return;
    setPaused(true);
    if (micStartedRef.current) {
      try {
        optsRef.current.voice.pause();
      } catch {
        /* ignore */
      }
    }
    systemLine('Paused');
  };

  const resumeListening = () => {
    const wasPaused = pausedRef.current;
    setPaused(false);
    if (!micStartedRef.current) startMic();
    else {
      try {
        optsRef.current.voice.resume();
      } catch {
        /* ignore */
      }
    }
    if (modeRef.current === 'dictation' && !dictationStartedRef.current) {
      dictationStartedRef.current = true;
      systemLine('Dictation started');
    } else if (wasPaused) systemLine('Resumed');
  };

  // ---------- consent ----------
  useEffect(() => {
    if (promptedRef.current) return;
    promptedRef.current = true;
    enqueue(async () => {
      await say("Please take the patient's consent to record.");
      if (phaseRef.current === 'consent') autoStartMic();
    });
  }, []);

  const acceptConsent = () => {
    if (phaseRef.current !== 'consent') return;
    const at = nowIso();
    setConsentAt(at);
    setMode('conversation');
    setPhase('consult');
    setPaused(false);
    setStartedAt(Date.now());
    systemLine(`Patient consented to recording at ${formatClock(at)}`);
    enqueue(async () => {
      await say('Recording started.');
      if (phaseRef.current === 'consult' && !micStartedRef.current) autoStartMic();
    });
  };

  const declineConsent = () => {
    if (phaseRef.current !== 'consent') return;
    setConsentAt(null);
    setMode('dictation');
    setPhase('consult');
    setStartedAt(Date.now());
    setPaused(true);
    if (micStartedRef.current) {
      try {
        optsRef.current.voice.stop();
      } catch {
        /* ignore */
      }
      setMicStarted(false);
    }
    systemLine('Patient declined recording. Dictation mode: doctor only.');
    enqueue(async () => {
      await say('Okay. Dictation mode.');
    });
  };

  const handleConsentText = (text: string, raw = text) => {
    setConsentHeard(text);
    const ans = consentAnswer(raw);
    if (ans === 'yes') {
      setConsentHint(null);
      acceptConsent();
    } else if (ans === 'no') {
      setConsentHint(null);
      declineConsent();
    } else {
      setConsentHint("Didn't catch a yes or no. Ask again, or tap a button.");
    }
  };

  // ---------- consultation pipeline ----------
  const runExtract = (line: TranscriptLine, hint?: Speaker) => {
    enqueue(async () => {
      const all = transcriptRef.current;
      const idx = all.findIndex((l) => l.id === line.id);
      const recent = (idx >= 0 ? all.slice(0, idx) : all)
        .filter((l) => !l.unclear && (l.kind ?? 'speech') === 'speech')
        .slice(-4)
        .map((l) => rawText.current.get(l.id) ?? l.text);
      try {
        const res = await api.extract({
          text: rawText.current.get(line.id) ?? line.text,
          note: noteRef.current,
          lang: optsRef.current.lang,
          mode: modeRef.current,
          speakerHint: hint,
          recent,
        });
        applyNote(res.note);
        updateLine(line.id, { speaker: hint ?? res.speaker ?? 'unknown' });
        if (failedLines.current.delete(line.id)) {
          setFailed((prev) => {
            const n = { ...prev };
            delete n[line.id];
            return n;
          });
        }
        markChanged(res.changes);
        toastChanges(res.changes);
        // short fillers ("accha", "theek hai") need no offer
        if (!res.changes.length && line.text.split(/\s+/).length >= 3) setUnused({ ...unusedRef.current, [line.id]: true });
        if (res.warning) toast({ kind: 'warn', title: res.warning });
      } catch (e) {
        failedLines.current.set(line.id, { line, hint });
        setFailed((prev) => ({ ...prev, [line.id]: true }));
        toast({ kind: 'error', title: "Couldn't process that line", lines: [errorMessage(e)] });
      }
    });
  };

  // Stable identity (memoised Transcript); runExtract only reads refs, so an early closure is safe.
  const retryLine = useCallback((id: string) => {
    const f = failedLines.current.get(id);
    if (f) runExtract(f.line, f.hint);
  }, []);

  /** The doctor wants a line in the note that the rules did not use. */
  const addLineToNotes = useCallback((id: string) => {
    enqueue(async () => {
      const line = transcriptRef.current.find((l) => l.id === id);
      if (!line || !unusedRef.current[id]) return;
      const { [id]: _done, ...rest } = unusedRef.current;
      setUnused(rest);
      const n = noteRef.current;
      if (!n.notes.includes(line.text)) applyNote({ ...n, notes: [...n.notes, line.text] });
      markChanged([{ kind: 'note', key: String(noteRef.current.notes.indexOf(line.text)), label: line.text, needsConfirm: false }]);
      toast({ kind: 'ok', title: 'Added to notes', lines: [line.text] });
    });
  }, []);

  const onUnknown = (reply?: string) => {
    unknownStreak.current += 1;
    chime('error');
    toast({ kind: 'error', title: reply || UNKNOWN_REPLY });
    if (unknownStreak.current >= 2) setHelpOpen(true);
  };

  const handleLocalConsult = (cmd: LocalCommand) => {
    unknownStreak.current = 0;
    switch (cmd) {
      case 'pause':
        pauseListening();
        chime('ok');
        toast({ kind: 'info', title: 'Paused', lines: ['Say “Scribe, resume” or tap Resume.'] });
        break;
      case 'resume':
        resumeListening();
        chime('ok');
        toast({ kind: 'info', title: 'Listening again' });
        break;
      case 'end':
        endConsultation();
        break;
      case 'help':
        setHelpOpen(true);
        chime('ok');
        break;
      case 'cancel':
        setHelpOpen(false);
        chime('ok');
        toast({ kind: 'info', title: 'Cancelled' });
        break;
      case 'save':
        chime('error');
        toast({ kind: 'warn', title: 'End the consultation first', lines: ['Say “Scribe, end consultation”, then save in Review.'] });
        break;
    }
  };

  const handleConsultCommand = (raw: string, commandText: string) => {
    const cmd = cleanCommand(commandText);
    if (!cmd) {
      // A bare "Scribe": the voice engine delivers the next final as the command.
      toast({ kind: 'info', title: 'Listening for a command…', ttl: 3000 });
      return;
    }
    addLine({ speaker: 'doctor', text: raw, kind: 'command' });
    const local = localCommand(cmd);
    if (local) {
      handleLocalConsult(local);
      return;
    }
    enqueue(async () => {
      try {
        const res = await api.command({ text: cmd, note: noteRef.current, phase: 'consult', lang: optsRef.current.lang, focus: null });
        applyNote(res.note);
        markChanged(res.changes);
        if (res.action === 'unknown') {
          onUnknown(res.reply);
          return;
        }
        unknownStreak.current = 0;
        chime('ok');
        const lines = res.action === 'read' && res.readText ? [res.readText] : res.changes.map((c) => c.label);
        toast({ kind: 'ok', title: res.reply || 'Done.', lines });
      } catch (e) {
        chime('error');
        toast({ kind: 'error', title: "Couldn't run that command", lines: [errorMessage(e)] });
      }
    });
  };

  const handleConsultSpeech = (speech: RecognizedSpeech, hint: Speaker | undefined, source: InputSource) => {
    // While paused, the mic only honours commands (so "Scribe, resume" works).
    if (source === 'mic' && pausedRef.current && !speech.isCommand) return;
    const speakerHint: Speaker | undefined = modeRef.current === 'dictation' ? 'doctor' : hint;
    if (speech.unclear) {
      addLine({ speaker: speakerHint ?? 'unknown', text: speech.text, confidence: speech.confidence, unclear: true });
      return;
    }
    if (speech.isCommand) {
      handleConsultCommand(speech.text, speech.command ?? '');
      return;
    }
    const line = addLine({ speaker: speakerHint ?? 'unknown', text: speech.text, confidence: speech.confidence });
    if (speech.raw && speech.raw !== speech.text) rawText.current.set(line.id, speech.raw);
    runExtract(line, speakerHint);
  };

  // ---------- end -> review ----------
  const endConsultation = () => {
    if (phaseRef.current !== 'consult') return;
    enqueue(async () => {
      // Runs after every queued extract, so N is accurate.
      if (phaseRef.current !== 'consult') return;
      systemLine('Consultation ended');
      const pend = pendingConfirmations(noteRef.current);
      const first = pend[0] ?? null;
      unknownStreak.current = 0;
      setPhase('review');
      setFocus(first);
      if (pausedRef.current) {
        setPaused(false);
        if (micStartedRef.current) {
          try {
            optsRef.current.voice.resume();
          } catch {
            /* ignore */
          }
        }
      }
      chime('ok');
      const msg = pend.length === 0 ? 'Done. No items need your check. Say save when ready.' : `Done. ${itemsNeedCheck(pend.length)}`;
      logReview('scribe', msg);
      await say(msg);
      const f = focusRef.current;
      if (f && sameItem(f, first)) {
        logReview('scribe', f.ask);
        await say(f.ask);
      }
    });
  };

  const backToConsult = () => {
    if (phaseRef.current !== 'review') return;
    setPhase('consult');
    setFocus(null);
    systemLine('Back to consultation');
  };

  // ---------- review ----------
  /** Applies a review response, advances the pending queue when the asked item is settled, and speaks. */
  const applyReviewResult = async (res: CommandResponse, before: PendingItem | null) => {
    applyNote(res.note);
    markChanged(res.changes);
    if (res.action === 'unknown') {
      unknownStreak.current += 1;
      chime('error');
      if (unknownStreak.current >= 2) setHelpOpen(true);
      const reply = res.reply || UNKNOWN_REPLY;
      logReview('scribe', reply);
      await say(reply);
      return;
    }
    unknownStreak.current = 0;
    let spoken = res.action === 'read' ? res.readText || res.reply : res.reply;
    if (res.action !== 'read') toastChanges(res.changes, res.reply);
    const pend = pendingConfirmations(res.note);
    if (before) {
      const still = pend.find((p) => sameItem(p, before));
      if (still) {
        setFocus(still);
      } else {
        const next = pend[0] ?? null;
        setFocus(next);
        const tail = next ? next.ask : pend.length === 0 ? 'All items checked. Say save when ready.' : '';
        spoken = `${spoken ?? ''} ${tail}`.trim();
      }
    }
    logReview('scribe', spoken ?? '');
    await say(spoken ?? '');
  };

  const handleLocalReview = (cmd: LocalCommand) => {
    unknownStreak.current = 0;
    switch (cmd) {
      case 'save':
        saveVisit();
        break;
      case 'help':
        setHelpOpen(true);
        chime('ok');
        break;
      case 'pause':
        pauseListening();
        chime('ok');
        break;
      case 'resume':
        resumeListening();
        chime('ok');
        break;
      case 'cancel':
        setFocus(null);
        enqueue(async () => {
          logReview('scribe', 'Okay.');
          await say('Okay.');
        });
        break;
      case 'end':
        enqueue(async () => {
          const m = 'Already in review. Say save when ready.';
          logReview('scribe', m);
          await say(m);
        });
        break;
    }
  };

  const handleReviewUtterance = (speech: RecognizedSpeech, source: InputSource) => {
    if (source === 'mic' && pausedRef.current) {
      const cmd = cleanCommand(speech.isCommand ? speech.command ?? '' : (speech.raw ?? speech.text));
      if (localCommand(cmd) === 'resume') handleLocalReview('resume');
      return;
    }
    if (speech.unclear) {
      logReview('doctor', speech.text, true);
      toast({ kind: 'warn', title: UNCLEAR_TEXT });
      return;
    }
    // Every utterance is a command in Review; the wake word is optional.
    const text = cleanCommand(speech.isCommand ? speech.command ?? '' : (speech.raw ?? speech.text));
    if (!text) {
      if (speech.isCommand) toast({ kind: 'info', title: 'Listening for a command…', ttl: 3000 });
      return;
    }
    logReview('doctor', speech.text);
    const local = localCommand(text);
    if (local) {
      handleLocalReview(local);
      return;
    }
    enqueue(async () => {
      const before = focusRef.current;
      let res: CommandResponse | null = null;
      let err: unknown = null;
      try {
        res = await api.command({
          text,
          note: noteRef.current,
          phase: 'review',
          lang: optsRef.current.lang,
          focus: before ? { kind: before.kind, key: before.key } : null,
        });
      } catch (e) {
        err = e;
      }
      // A plain "haan / yes" to the asked item can always be settled on the client.
      if ((!res || res.action === 'unknown') && before && before.kind !== 'alert' && reviewYesNo(text) === 'yes') {
        res = {
          action: 'confirm',
          note: confirmItem(noteRef.current, before.kind, before.key),
          reply: 'Confirmed.',
          changes: [{ kind: before.kind, key: before.key, label: `${before.label} — confirmed`, needsConfirm: false }],
          engine: 'rules',
        };
      }
      if (!res) {
        chime('error');
        toast({ kind: 'error', title: "Couldn't run that command", lines: [errorMessage(err)] });
        const m = "Sorry, the server didn't respond.";
        logReview('scribe', m);
        await say(m);
        return;
      }
      await applyReviewResult(res, before);
    });
  };

  const askItem = (item: PendingItem) => {
    setFocus(item);
    enqueue(async () => {
      logReview('scribe', item.ask);
      await say(item.ask);
    });
  };

  const confirmPending = (item: PendingItem) => {
    enqueue(async () => {
      const n = confirmItem(noteRef.current, item.kind, item.key);
      await applyReviewResult(
        {
          action: 'confirm',
          note: n,
          reply: item.kind === 'alert' ? 'Kept, and noted as your decision.' : 'Confirmed.',
          changes: [{ kind: item.kind, key: item.key, label: `${item.label} — confirmed`, needsConfirm: false }],
          engine: 'rules',
        },
        focusRef.current,
      );
    });
  };

  /** Rechecks allergies after a medicine was edited by hand (saving rechecks them again). */
  const withFreshAlerts = async (note: DentalNote): Promise<DentalNote> => {
    try {
      const r = await api.command({ text: 'read pending', note, phase: 'review', lang: optsRef.current.lang, focus: null });
      return { ...note, alerts: r.note.alerts };
    } catch {
      return note;
    }
  };

  const editPending = (item: PendingItem, values: EditValues) => {
    enqueue(async () => {
      const r = editItemOp(noteRef.current, item.kind, item.key, values);
      const note = item.kind === 'rx' || item.kind === 'alert' ? await withFreshAlerts(r.note) : r.note;
      const reply = item.kind === 'alert' ? `${r.changes[0]?.label ?? 'Removed'}.` : 'Changed.';
      await applyReviewResult({ action: 'edit', note, reply, changes: r.changes, engine: 'rules' }, focusRef.current);
    });
  };

  const setToothStatus = (tooth: string, status: ToothStatus) => {
    enqueue(async () => {
      const n = setToothStatusOp(noteRef.current, tooth, status);
      const ch: Change = { kind: 'tooth', key: tooth, label: `${tooth}: ${TOOTH_STATUS_LABEL[status]}`, needsConfirm: false };
      if (phaseRef.current === 'review') {
        await applyReviewResult({ action: 'edit', note: n, reply: 'Changed.', changes: [ch], engine: 'rules' }, focusRef.current);
      } else {
        applyNote(n);
        markChanged([ch]);
        toast({ kind: 'ok', title: 'Chart updated', lines: [ch.label] });
      }
    });
  };

  // ---------- save ----------
  const saveVisit = () => {
    enqueue(async () => {
      if (savedRef.current) return;
      const pend = pendingConfirmations(noteRef.current);
      if (pend.length) {
        const f = (focusRef.current && pend.find((p) => sameItem(p, focusRef.current))) || pend[0];
        setFocus(f);
        const msg = itemsNeedCheck(pend.length, true);
        chime('error');
        toast({ kind: 'warn', title: msg });
        logReview('scribe', `${msg} ${f.ask}`);
        await say(`${msg} ${f.ask}`);
        return;
      }
      setSaving(true);
      try {
        const { patient, lang } = optsRef.current;
        const visit = await api.saveVisit({
          patientId: patient.id,
          mode: modeRef.current,
          consentAt: consentAtRef.current,
          lang,
          transcript: transcriptRef.current,
          note: noteRef.current,
        });
        setSaved(true);
        chime('ok');
        const msg = `Saved to ${patient.name}'s record.`;
        logReview('scribe', msg);
        await say(msg);
        try {
          optsRef.current.voice.stop();
        } catch {
          /* ignore */
        }
        if (aliveRef.current) optsRef.current.onSaved(visit);
      } catch (e) {
        chime('error');
        toast({ kind: 'error', title: "Couldn't save the visit", lines: [errorMessage(e)] });
        await say("Couldn't save. Please try again.");
      } finally {
        setSaving(false);
      }
    });
  };

  // ---------- entry points ----------
  /** Final results from the app-wide voice hook. */
  const onVoice = (speech: RecognizedSpeech) => {
    const p = phaseRef.current;
    if (p === 'consent') {
      if (speech.unclear) setConsentHint(UNCLEAR_TEXT);
      else handleConsentText(speech.text, speech.raw);
    } else if (p === 'consult') {
      handleConsultSpeech(speech, undefined, 'mic');
    } else {
      handleReviewUtterance(speech, 'mic');
    }
  };

  /** "Type what was said" — the exact same pipeline as speech. */
  const submitTyped = (text: string, speaker: Speaker) => {
    const p = phaseRef.current;
    if (p === 'consent') handleConsentText(text);
    else if (p === 'consult') handleConsultSpeech(typedSpeech(text), speaker, 'typed');
    else handleReviewUtterance(typedSpeech(text), 'typed');
  };

  const demoDriver: DemoDriver = {
    phase: () => phaseRef.current,
    focus: () => focusRef.current,
    setInterim: (line) => {
      if (aliveRef.current) setInterim(line);
    },
    consent: (text) => handleConsentText(text),
    consultLine: (text, speaker) => handleConsultSpeech(typedSpeech(text), speaker, 'demo'),
    reviewLine: (text) => handleReviewUtterance(typedSpeech(text), 'demo'),
    waitIdle,
  };

  return {
    // state
    phase,
    note,
    transcript,
    mode,
    consentAt,
    paused,
    focus,
    micStarted,
    reviewLog,
    saved,
    startedAt,
    toothTicks,
    busy,
    helpOpen,
    failed,
    unused,
    addLineToNotes,
    saving,
    consentHeard,
    consentHint,
    interim,
    // queries
    isHighlighted,
    // actions
    setHelpOpen,
    acceptConsent,
    declineConsent,
    pauseListening,
    resumeListening,
    endConsultation,
    backToConsult,
    saveVisit,
    askItem,
    confirmPending,
    editPending,
    setToothStatus,
    retryLine,
    submitTyped,
    onVoice,
    demoDriver,
  };
}

export type ConsultSession = ReturnType<typeof useConsult>;
