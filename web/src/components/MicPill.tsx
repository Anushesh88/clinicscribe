import { useEffect, useState } from 'react';
import type { MicState } from '../voice/index.ts';
import { formatElapsed } from '../lib/util.ts';

export function MicPill({
  state,
  level,
  supported,
  demo,
  paused,
  started,
}: {
  state: MicState;
  level: number;
  supported: boolean;
  demo: boolean;
  paused: boolean;
  started: boolean;
}) {
  let tone = 'off';
  let label = 'Mic off';
  if (demo) {
    tone = 'demo';
    label = 'Demo playback';
  } else if (!supported) {
    tone = 'off';
    label = 'Typing only';
  } else if (state === 'error') {
    tone = 'error';
    label = 'Mic error';
  } else if (paused) {
    tone = 'off';
    label = 'Paused';
  } else if (state === 'listening') {
    tone = 'ok';
    label = 'Listening';
  } else if (state === 'unclear') {
    tone = 'warn';
    label = 'Unclear';
  } else if (state === 'speaking') {
    tone = 'info';
    label = 'Speaking';
  } else if (state === 'starting') {
    tone = 'off';
    label = 'Starting…';
  } else if (state === 'paused') {
    tone = 'off';
    label = 'Paused';
  } else if (!started) {
    tone = 'off';
    label = 'Mic off';
  }
  const pct = Math.round(Math.max(0, Math.min(1, level)) * 100);
  return (
    <span className={`mic-pill tone-${tone}`} role="status" aria-label={`Microphone: ${label}`}>
      <span className="mic-dot" aria-hidden="true" />
      <span className="mic-label">{label}</span>
      <span className="mic-level" aria-hidden="true">
        <span style={{ width: `${tone === 'ok' || tone === 'warn' || tone === 'demo' ? pct : 0}%` }} />
      </span>
    </span>
  );
}

export function Timer({ startedAt }: { startedAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt == null) return;
    const h = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(h);
  }, [startedAt]);
  return (
    <span className="timer" aria-label="Consultation time">
      {startedAt == null ? '00:00' : formatElapsed(now - startedAt)}
    </span>
  );
}
