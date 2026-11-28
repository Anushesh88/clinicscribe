import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { TOOTH_STATUS_LABEL } from '../../../shared/types.ts';
import type { DentalNote, PendingItem, ToothStatus, TranscriptLine } from '../../../shared/types.ts';
import { CommandHelp } from '../components/CommandHelp.tsx';
import { CheckIcon, EditIcon, SaveIcon } from '../components/icons.tsx';
import { STATUS_ORDER } from '../components/ToothChart.tsx';
import { Transcript } from '../components/Transcript.tsx';
import type { InterimLine } from '../components/Transcript.tsx';
import { TypeInput } from '../components/TypeInput.tsx';
import { itemsNeedCheck } from '../lib/util.ts';
import { editorDefaults, isFdi, KIND_LABEL } from './noteOps.ts';
import type { EditValues } from './noteOps.ts';
import { sameItem } from './useConsult.ts';
import type { ReviewLogEntry } from './useConsult.ts';

export function ReviewPanel({
  note,
  pending,
  focus,
  log,
  interim,
  saving,
  transcript,
  helpOpen,
  onHelpToggle,
  onAsk,
  onConfirm,
  onEdit,
  onCommand,
  onSave,
}: {
  note: DentalNote;
  pending: PendingItem[];
  focus: PendingItem | null;
  log: ReviewLogEntry[];
  interim: InterimLine | null;
  saving: boolean;
  transcript: TranscriptLine[];
  helpOpen: boolean;
  onHelpToggle: (open: boolean) => void;
  onAsk: (item: PendingItem) => void;
  onConfirm: (item: PendingItem) => void;
  onEdit: (item: PendingItem, values: EditValues) => void;
  onCommand: (text: string) => void;
  onSave: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log, interim?.text]);

  return (
    <div className="review">
      <div className="review-head">
        <h3>Review</h3>
        {pending.length > 0 ? (
          <span className="pill pill-warn">{itemsNeedCheck(pending.length)}</span>
        ) : (
          <span className="pill pill-ok">
            <CheckIcon size={16} /> All checked
          </span>
        )}
      </div>

      {pending.length > 0 ? (
        <ol className="pending-list">
          {pending.map((item) => {
            const k = `${item.kind}:${item.key}`;
            const isFocus = sameItem(item, focus);
            return (
              <li key={k} className={`pending-item ${isFocus ? 'is-focus' : ''}`} aria-current={isFocus ? 'step' : undefined}>
                <div className="pending-top">
                  <span className="pending-kind">{KIND_LABEL[item.kind]}</span>
                  {isFocus && <span className="asking">Asking now</span>}
                </div>
                <div className="pending-label">{item.label}</div>
                <div className="pending-ask">&ldquo;{item.ask}&rdquo;</div>
                {editing === k ? (
                  <ItemEditor
                    note={note}
                    item={item}
                    onCancel={() => setEditing(null)}
                    onSave={(v) => {
                      onEdit(item, v);
                      setEditing(null);
                    }}
                  />
                ) : (
                  <div className="pending-actions">
                    {item.kind === 'alert' ? (
                      <>
                        <button type="button" className="btn btn-primary" onClick={() => onEdit(item, {})}>
                          Remove medicine
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => onConfirm(item)}>
                          Keep anyway
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn btn-primary" onClick={() => onConfirm(item)}>
                          <CheckIcon size={18} />
                          Confirm
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => setEditing(k)}>
                          <EditIcon size={18} />
                          Edit
                        </button>
                      </>
                    )}
                    {!isFocus && (
                      <button type="button" className="btn btn-ghost" onClick={() => onAsk(item)}>
                        Ask
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="review-done">
          <CheckIcon size={20} /> Everything is checked. Say &ldquo;save&rdquo; or tap Save visit.
        </p>
      )}

      <div className="review-log" ref={logRef} aria-live="polite" aria-label="Review conversation">
        {log.length === 0 && !interim?.text && <p className="muted">Answers and commands appear here.</p>}
        {log.map((e) => (
          <div key={e.id} className={`rl rl-${e.who} ${e.unclear ? 'rl-unclear' : ''}`}>
            <span className="rl-who">{e.who === 'scribe' ? 'Scribe' : 'Doctor'}</span>
            <span className="rl-text">
              {e.unclear && <span className="t-tag">[unclear]</span>} {e.text}
            </span>
          </div>
        ))}
        {interim?.text && (
          <div className="rl rl-doctor rl-interim">
            <span className="rl-who">Doctor</span>
            <em className="rl-text">{interim.text}</em>
          </div>
        )}
      </div>

      <TypeInput variant="review" dictation onSubmit={(t) => onCommand(t)} />
      <CommandHelp open={helpOpen} onToggle={onHelpToggle} phase="review" />

      <details className="review-transcript">
        <summary>Consultation transcript ({transcript.length} lines)</summary>
        <Transcript lines={transcript} interim={null} />
      </details>

      <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onSave} disabled={saving}>
        <SaveIcon size={20} />
        {saving ? 'Saving…' : 'Save visit'}
      </button>
    </div>
  );
}

function ItemEditor({
  note,
  item,
  onSave,
  onCancel,
}: {
  note: DentalNote;
  item: PendingItem;
  onSave: (v: EditValues) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [v, setV] = useState<EditValues>(() => editorDefaults(note, item.kind, item.key));
  const set = (k: keyof EditValues) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV((prev) => ({ ...prev, [k]: e.target.value }));
  const toothInvalid = (item.kind === 'tooth' || item.kind === 'plan') && !!v.tooth?.trim() && !isFdi(v.tooth);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (toothInvalid) return;
    onSave(v);
  };

  const field = (k: keyof EditValues, label: string, extra?: { placeholder?: string; inputMode?: 'numeric' | 'text'; wide?: boolean }) => (
    <label className={`field ${extra?.wide ? 'field-wide' : ''}`} htmlFor={`${id}-${k}`}>
      <span>{label}</span>
      <input
        id={`${id}-${k}`}
        type="text"
        value={(v[k] as string | undefined) ?? ''}
        onChange={set(k)}
        placeholder={extra?.placeholder}
        inputMode={extra?.inputMode}
        autoComplete="off"
      />
    </label>
  );

  return (
    <form className="item-editor" onSubmit={submit}>
      <div className="item-editor-fields">
        {item.kind === 'tooth' && (
          <>
            {field('tooth', 'Tooth (FDI)', { inputMode: 'numeric', placeholder: '36' })}
            <label className="field" htmlFor={`${id}-status`}>
              <span>Status</span>
              <select id={`${id}-status`} value={v.status ?? 'healthy'} onChange={set('status')}>
                {STATUS_ORDER.map((s: ToothStatus) => (
                  <option key={s} value={s}>
                    {TOOTH_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            {field('findings', 'Findings', { placeholder: 'deep caries', wide: true })}
          </>
        )}
        {item.kind === 'plan' && (
          <>
            {field('procedure', 'Procedure', { wide: true })}
            {field('tooth', 'Tooth (FDI)', { inputMode: 'numeric' })}
          </>
        )}
        {item.kind === 'rx' && (
          <>
            {field('drug', 'Medicine')}
            {field('dose', 'Dose', { placeholder: '15 ml' })}
            {field('frequency', 'Frequency', { placeholder: 'Twice daily' })}
            {field('duration', 'Duration', { placeholder: '5 days' })}
          </>
        )}
        {(item.kind === 'complaint' || item.kind === 'nextVisit') && field('value', KIND_LABEL[item.kind], { wide: true })}
      </div>
      {toothInvalid && <p className="field-error">Use an FDI tooth number, 11–18, 21–28, 31–38 or 41–48.</p>}
      <div className="item-editor-actions">
        <button type="submit" className="btn btn-primary" disabled={toothInvalid}>
          <CheckIcon size={18} />
          Save and confirm
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
