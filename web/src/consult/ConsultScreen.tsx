import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pendingConfirmations } from '../../../shared/types.ts';
import type { Lang, Patient, Visit } from '../../../shared/types.ts';
import type { UseVoice } from '../voice/index.ts';
import { Banner } from '../components/Banner.tsx';
import { CommandHelp } from '../components/CommandHelp.tsx';
import { ConsentOverlay } from '../components/ConsentOverlay.tsx';
import { MicIcon, PauseIcon, PlayIcon, StopIcon } from '../components/icons.tsx';
import { MicPill, Timer } from '../components/MicPill.tsx';
import { NotePanel } from '../components/NotePanel.tsx';
import type { PushToast } from '../components/Toasts.tsx';
import { ToothChart, ToothStatusPicker } from '../components/ToothChart.tsx';
import { Transcript } from '../components/Transcript.tsx';
import type { InterimLine } from '../components/Transcript.tsx';
import { TypeInput } from '../components/TypeInput.tsx';
import { DemoControl } from '../demo/DemoControl.tsx';
import { useDemoRunner } from '../demo/useDemoRunner.ts';
import { useVoiceRoute } from '../lib/voiceRoute.ts';
import type { VoiceHandlerRef } from '../lib/voiceRoute.ts';
import { ReviewPanel } from './ReviewPanel.tsx';
import { useConsult } from './useConsult.ts';
import type { DemoDriver, Phase } from './useConsult.ts';

export function ConsultScreen({
  patient,
  lang,
  voice,
  handlerRef,
  toast,
  demo,
  onSaved,
  onPhaseChange,
  onDirtyChange,
}: {
  patient: Patient;
  lang: Lang;
  voice: UseVoice;
  handlerRef: VoiceHandlerRef;
  toast: PushToast;
  demo: boolean;
  onSaved: (visit: Visit) => void;
  onPhaseChange: (phase: Phase) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const driverRef = useRef<DemoDriver | null>(null);
  const runner = useDemoRunner(demo, driverRef);
  const demoActive = runner.status === 'running' || runner.status === 'paused';

  const c = useConsult({ patient, lang, voice, toast, demoActive, onSaved });
  driverRef.current = c.demoDriver;
  useVoiceRoute(handlerRef, c.onVoice);

  const [selectedTooth, setSelectedTooth] = useState<string | null>(null);
  const pending = useMemo(() => pendingConfirmations(c.note), [c.note]);
  const dirty = !c.saved && (c.transcript.some((l) => l.kind !== 'system') || Object.keys(c.note.teeth).length > 0);

  useEffect(() => onPhaseChange(c.phase), [c.phase, onPhaseChange]);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const prevStatus = useRef(runner.status);
  useEffect(() => {
    if (prevStatus.current === runner.status) return;
    prevStatus.current = runner.status;
    if (runner.status === 'stopped') toast({ kind: 'info', title: 'Demo stopped', lines: ['You are in control: type, use the mic or the buttons.'] });
  }, [runner.status, toast]);

  const dictation = c.mode === 'dictation';
  const liveInterim: InterimLine | null = useMemo(
    () => (voice.interim ? { text: voice.interim, speaker: dictation || c.phase === 'review' ? 'doctor' : null } : c.interim),
    [voice.interim, dictation, c.phase, c.interim],
  );
  const { isHighlighted } = c;
  const isToothChanged = useCallback((t: string) => isHighlighted('tooth', t), [isHighlighted]);
  const onToothClick = useCallback((t: string) => setSelectedTooth((cur) => (cur === t ? null : t)), []);
  const unclear = !demoActive && voice.state === 'unclear';
  const focusTooth = c.focus?.kind === 'tooth' ? c.focus.key : null;

  const micControl = () => {
    if (c.phase === 'consent' || demoActive) return null;
    if (voice.supported && !c.micStarted) {
      return (
        <button type="button" className="btn btn-secondary" onClick={c.resumeListening}>
          <MicIcon size={18} />
          {dictation ? 'Start dictation' : 'Start mic'}
        </button>
      );
    }
    if (voice.state === 'error') {
      return (
        <button type="button" className="btn btn-secondary" onClick={c.resumeListening}>
          <MicIcon size={18} />
          Try mic again
        </button>
      );
    }
    return c.paused ? (
      <button type="button" className="btn btn-secondary" onClick={c.resumeListening}>
        <PlayIcon size={18} />
        Resume
      </button>
    ) : (
      <button type="button" className="btn btn-secondary" onClick={c.pauseListening}>
        <PauseIcon size={18} />
        Pause
      </button>
    );
  };

  return (
    <div className="consult">
      <div className="consult-bar">
        <div className="cb-patient">
          <h2>{patient.name}</h2>
          <span className="muted">{patient.age != null ? `${patient.age} y` : 'Age not set'}</span>
        </div>
        <div className="cb-status">
          <MicPill
            state={voice.state}
            level={demoActive ? (c.interim ? 0.55 : 0.05) : voice.level}
            supported={voice.supported}
            demo={demoActive}
            paused={c.paused}
            started={c.micStarted}
          />
          <Timer startedAt={c.startedAt} />
          <span className={`mode-pill ${dictation ? 'is-dictation' : ''}`}>{dictation ? 'Dictation' : 'Conversation'}</span>
          {c.busy > 0 && (
            <span className="busy" role="status">
              <span className="spinner" aria-hidden="true" />
              Processing
            </span>
          )}
        </div>
        <div className="cb-actions">
          {micControl()}
          {c.phase === 'consult' && (
            <button type="button" className="btn btn-danger" onClick={c.endConsultation}>
              <StopIcon size={18} />
              End
            </button>
          )}
          {c.phase === 'review' && (
            <button type="button" className="btn btn-ghost" onClick={c.backToConsult}>
              Back to consultation
            </button>
          )}
        </div>
      </div>

      <div className="consult-banners">
        {c.note.alerts.length > 0 && (
          <Banner tone="alert" title={c.note.alerts.length === 1 ? 'Safety alert' : `${c.note.alerts.length} safety alerts`}>
            <ul className="alert-list">
              {c.note.alerts.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Banner>
        )}
        {unclear && (
          <Banner tone="warn" icon="mic" title={voice.unclearReason || "Can't hear clearly. Move the mic closer."} />
        )}
        {dictation && c.phase !== 'consent' && (
          <Banner
            tone="info"
            title="Dictation mode: the patient did not consent to recording."
            action={
              voice.supported && !c.micStarted && c.phase === 'consult' && !demoActive ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={c.resumeListening}>
                  <MicIcon size={16} />
                  Start dictation
                </button>
              ) : undefined
            }
          >
            Dictate after the patient leaves. Every line is saved as the doctor&rsquo;s.
          </Banner>
        )}
        {c.paused && c.micStarted && c.phase !== 'consent' && (
          <Banner tone="neutral" icon="mic" title="Paused: not listening.">
            Say &ldquo;Scribe, resume&rdquo; or tap Resume.
          </Banner>
        )}
      </div>

      <div className="consult-grid">
        <section className="panel panel-left" aria-label={c.phase === 'review' ? 'Review' : 'Transcript'}>
          {c.phase === 'review' ? (
            <ReviewPanel
              note={c.note}
              pending={pending}
              focus={c.focus}
              log={c.reviewLog}
              interim={liveInterim}
              saving={c.saving}
              transcript={c.transcript}
              helpOpen={c.helpOpen}
              onHelpToggle={c.setHelpOpen}
              onAsk={c.askItem}
              onConfirm={c.confirmPending}
              onEdit={c.editPending}
              onCommand={(t) => c.submitTyped(t, 'doctor')}
              onSave={c.saveVisit}
            />
          ) : (
            <>
              <div className="panel-head">
                <h3>Live transcript</h3>
                <span className="muted">{c.transcript.filter((l) => l.kind !== 'system').length} lines</span>
              </div>
              <Transcript
                lines={c.transcript}
                interim={c.phase === 'consult' ? liveInterim : null}
                failed={c.failed}
                onRetry={c.retryLine}
                unused={c.unused}
                onAddNote={c.addLineToNotes}
                emptyHint={
                  dictation
                    ? 'Start dictation when the patient has left, or type below.'
                    : 'Speak normally. Start commands with “Scribe”, e.g. “Scribe, mark 46 missing”.'
                }
              />
              <TypeInput variant="consult" dictation={dictation} onSubmit={c.submitTyped} disabled={c.phase === 'consent'} />
              <CommandHelp open={c.helpOpen} onToggle={c.setHelpOpen} phase="consult" />
            </>
          )}
        </section>

        <section className="panel panel-right" aria-label="Tooth chart and note">
          <div className="panel-head">
            <h3>Tooth chart</h3>
            <span className="muted">Tap a tooth to set its status</span>
          </div>
          <ToothChart
            teeth={c.note.teeth}
            onToothClick={onToothClick}
            ticks={c.toothTicks}
            isChanged={isToothChanged}
            focusTooth={focusTooth}
            selectedTooth={selectedTooth}
          />
          {selectedTooth && (
            <ToothStatusPicker
              tooth={selectedTooth}
              current={c.note.teeth[selectedTooth]?.status ?? 'healthy'}
              onPick={(s) => {
                c.setToothStatus(selectedTooth, s);
                setSelectedTooth(null);
              }}
              onClose={() => setSelectedTooth(null)}
            />
          )}
          <NotePanel note={c.note} isHighlighted={c.isHighlighted} focus={c.phase === 'review' ? c.focus : null} />
        </section>
      </div>

      {c.phase === 'consent' && (
        <ConsentOverlay
          patient={patient}
          heard={c.interim?.text || voice.interim || c.consentHeard}
          hint={c.consentHint}
          listening={c.micStarted && voice.state === 'listening'}
          onYes={c.acceptConsent}
          onNo={c.declineConsent}
        />
      )}

      <DemoControl
        status={runner.status}
        step={runner.step}
        total={runner.total}
        onPause={runner.pause}
        onResume={runner.resume}
        onStop={runner.stop}
      />
    </div>
  );
}
