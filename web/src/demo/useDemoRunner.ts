// Plays the demo script through the consultation pipeline as if each line had been recognised.
// Needs no mic, no key and no speech synthesis (speech is awaited with a timeout, never required).
import { useEffect, useRef, useState } from 'react';
import type { Speaker } from '../../../shared/types.ts';
import type { DemoDriver } from '../consult/useConsult.ts';
import { sleep } from '../lib/util.ts';
import { CONSENT_LINE, CONSULT_LINES, DEMO_TOTAL_STEPS, REVIEW_LINES } from './script.ts';

export type DemoStatus = 'off' | 'running' | 'paused' | 'stopped' | 'done';

const STOP = Symbol('demo-stop');

export function useDemoRunner(enabled: boolean, driverRef: { current: DemoDriver | null }) {
  const [status, setStatus] = useState<DemoStatus>(enabled ? 'running' : 'off');
  const [step, setStep] = useState(0);
  const pausedRef = useRef(false);
  const stoppedRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const d = (): DemoDriver => {
      if (!driverRef.current) throw STOP;
      return driverRef.current;
    };
    const gate = async () => {
      if (cancelled || stoppedRef.current) throw STOP;
      while (pausedRef.current) {
        await sleep(120);
        if (cancelled || stoppedRef.current) throw STOP;
      }
    };
    const wait = async (ms: number) => {
      const end = Date.now() + ms;
      await gate();
      while (Date.now() < end) {
        await sleep(Math.min(100, Math.max(0, end - Date.now())));
        await gate();
      }
    };
    const idle = async () => {
      await gate();
      await d().waitIdle();
      await gate();
    };
    /** Typing animation in the transcript, like live interim recognition. */
    const type = async (text: string, speaker: Speaker) => {
      const total = Math.min(1300, Math.max(500, text.length * 20));
      const steps = Math.max(1, Math.min(text.length, 28));
      for (let i = 1; i <= steps; i++) {
        await gate();
        d().setInterim({ text: text.slice(0, Math.ceil((text.length * i) / steps)), speaker });
        await sleep(total / steps);
      }
      d().setInterim(null);
    };

    (async () => {
      try {
        await wait(700);
        await idle(); // the consent prompt is spoken first
        setStep(1);
        await wait(500);
        await type(CONSENT_LINE.text, CONSENT_LINE.speaker);
        d().consent(CONSENT_LINE.text);
        await idle();
        await wait(900);

        for (let i = 0; i < CONSULT_LINES.length; i++) {
          const line = CONSULT_LINES[i];
          setStep(2 + i);
          await type(line.text, line.speaker);
          d().consultLine(line.text, line.speaker);
          await wait(250);
          await idle();
          await wait(i === CONSULT_LINES.length - 1 ? 500 : 1200);
        }

        // Review: "Done. N items need your check." and the first ask have been spoken.
        for (let i = 0; i < REVIEW_LINES.length; i++) {
          const line = REVIEW_LINES[i];
          setStep(2 + CONSULT_LINES.length + i);
          if (d().phase() !== 'review') break;
          if (!line.isSave && !d().focus()) continue; // nothing is being asked: skip the scripted answer
          await wait(1100);
          await type(line.text, line.speaker);
          d().reviewLine(line.text);
          await wait(250);
          await idle();
        }
        if (!cancelled) setStatus('done');
      } catch (e) {
        if (e !== STOP) {
          console.error('[demo] stopped on error', e);
          if (!cancelled) setStatus('stopped');
        }
        try {
          driverRef.current?.setInterim(null);
        } catch {
          /* ignore */
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, driverRef]);

  const pause = () => {
    pausedRef.current = true;
    setStatus('paused');
  };
  const resume = () => {
    pausedRef.current = false;
    setStatus('running');
  };
  const stop = () => {
    stoppedRef.current = true;
    pausedRef.current = false;
    setStatus('stopped');
    driverRef.current?.setInterim(null);
  };

  return { status, step, total: DEMO_TOTAL_STEPS, pause, resume, stop };
}
