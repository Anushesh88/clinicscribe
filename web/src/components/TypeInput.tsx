// "Type what was said" — goes through exactly the same pipeline as recognised speech.
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Speaker } from '../../../shared/types.ts';
import { detectSingleMic } from '../voice/index.ts';
import { SendIcon } from './icons.tsx';

const PHONE = detectSingleMic();

export function TypeInput({
  variant,
  dictation,
  onSubmit,
  disabled,
}: {
  variant: 'consult' | 'review';
  dictation: boolean;
  onSubmit: (text: string, speaker: Speaker) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [speaker, setSpeaker] = useState<Speaker>('doctor');
  const showSpeaker = variant === 'consult' && !dictation;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    onSubmit(t, dictation ? 'doctor' : speaker);
    setText('');
  };

  const id = `type-input-${variant}`;
  return (
    <form className="type-input" onSubmit={submit}>
      <label htmlFor={id} className="type-label">
        {variant === 'review' ? 'Type an answer or command' : 'Type what was said'}
        {PHONE && ', or speak with your keyboard\u2019s mic'}
      </label>
      <div className="type-row">
        {showSpeaker && (
          <div className="seg" role="group" aria-label="Who said it">
            <button type="button" aria-pressed={speaker === 'doctor'} onClick={() => setSpeaker('doctor')}>
              Doctor
            </button>
            <button type="button" aria-pressed={speaker === 'patient'} onClick={() => setSpeaker('patient')}>
              Patient
            </button>
          </div>
        )}
        <input
          id={id}
          type="text"
          data-type-box=""
          enterKeyHint="send"
          value={text}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            variant === 'review'
              ? 'e.g. “haan”, “change 36 to 37”, “read the plan”, “save”'
              : 'e.g. “Neeche left side ka six, deep caries” or “Scribe, mark 46 missing”'
          }
        />
        <button type="submit" className="btn btn-primary" disabled={disabled || !text.trim()}>
          <SendIcon size={18} />
          <span>Send</span>
        </button>
      </div>
    </form>
  );
}
