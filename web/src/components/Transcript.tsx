import { memo, useEffect, useRef } from 'react';
import type { Speaker, TranscriptLine } from '../../../shared/types.ts';
import { formatClock, speakerLabel } from '../lib/util.ts';

export interface InterimLine {
  text: string;
  speaker: Speaker | null;
}

function speakerClass(s: Speaker): string {
  return s === 'doctor' ? 'spk-doctor' : s === 'patient' ? 'spk-patient' : 'spk-unknown';
}

export const Transcript = memo(function Transcript({
  lines,
  interim,
  failed,
  onRetry,
  unused,
  onAddNote,
  emptyHint,
}: {
  lines: TranscriptLine[];
  interim: InterimLine | null;
  failed?: Record<string, true>;
  onRetry?: (id: string) => void;
  /** Lines that changed nothing in the note. */
  unused?: Record<string, true>;
  onAddNote?: (id: string) => void;
  emptyHint?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const onScroll = () => {
    const el = boxRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  useEffect(() => {
    const el = boxRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [lines, interim?.text]);

  return (
    <div className="transcript" ref={boxRef} onScroll={onScroll} aria-live="polite" aria-label="Live transcript">
      {lines.length === 0 && !interim?.text && <p className="transcript-empty">{emptyHint ?? 'The conversation will appear here.'}</p>}
      {lines.map((l) => {
        if (l.kind === 'system') {
          return (
            <div key={l.id} className="t-line t-system">
              <span>{l.text}</span>
              <time>{formatClock(l.at)}</time>
            </div>
          );
        }
        const isCmd = l.kind === 'command';
        const cls = ['t-line', isCmd ? 't-command' : speakerClass(l.speaker)];
        if (l.unclear) cls.push('t-unclear');
        if (failed?.[l.id]) cls.push('t-failed');
        return (
          <div key={l.id} className={cls.join(' ')}>
            <div className="t-meta">
              <span className={`t-speaker ${isCmd ? 'spk-command' : speakerClass(l.speaker)}`}>
                {isCmd ? 'Command' : speakerLabel(l.speaker)}
              </span>
              <time>{formatClock(l.at)}</time>
            </div>
            <p className="t-text">
              {l.unclear && <span className="t-tag">[unclear]</span>} {l.text}
            </p>
            {failed?.[l.id] && onRetry && (
              <div className="t-failed-row">
                Not processed.{' '}
                <button type="button" className="link-btn" onClick={() => onRetry(l.id)}>
                  Retry
                </button>
              </div>
            )}
            {unused?.[l.id] && onAddNote && (
              <div className="t-unused-row">
                Nothing added from this.{' '}
                <button type="button" className="link-btn" onClick={() => onAddNote(l.id)}>
                  Add to notes
                </button>
              </div>
            )}
          </div>
        );
      })}
      {interim?.text && (
        <div className={`t-line t-interim ${interim.speaker ? speakerClass(interim.speaker) : 'spk-unknown'}`}>
          <div className="t-meta">
            <span className={`t-speaker ${interim.speaker ? speakerClass(interim.speaker) : 'spk-unknown'}`}>
              {interim.speaker ? speakerLabel(interim.speaker) : 'Hearing…'}
            </span>
          </div>
          <p className="t-text">
            <em>{interim.text}</em>
            <span className="caret" aria-hidden="true" />
          </p>
        </div>
      )}
    </div>
  );
});
