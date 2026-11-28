import type { DemoStatus } from './useDemoRunner.ts';
import { PauseIcon, PlayIcon, StopIcon } from '../components/icons.tsx';

export function DemoControl({
  status,
  step,
  total,
  onPause,
  onResume,
  onStop,
}: {
  status: DemoStatus;
  step: number;
  total: number;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}) {
  if (status !== 'running' && status !== 'paused') return null;
  return (
    <div className="demo-control" role="region" aria-label="Demo controls">
      <span className={`demo-dot ${status === 'paused' ? 'is-paused' : ''}`} aria-hidden="true" />
      <span className="demo-text">
        {status === 'paused' ? 'Demo paused' : 'Demo running'}
        <span className="demo-step">
          {' '}
          · step {Math.max(1, Math.min(step, total))} of {total}
        </span>
      </span>
      {status === 'running' ? (
        <button type="button" className="demo-btn" onClick={onPause}>
          <PauseIcon size={16} />
          Pause
        </button>
      ) : (
        <button type="button" className="demo-btn" onClick={onResume}>
          <PlayIcon size={16} />
          Resume
        </button>
      )}
      <button type="button" className="demo-btn demo-btn-stop" onClick={onStop}>
        <StopIcon size={16} />
        Stop
      </button>
    </div>
  );
}
