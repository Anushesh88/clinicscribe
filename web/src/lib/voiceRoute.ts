// One useVoice() instance lives in App; the active screen registers where final results go.
import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { RecognizedSpeech } from '../voice/index.ts';

export type VoiceHandler = (speech: RecognizedSpeech) => void;
export type VoiceHandlerRef = MutableRefObject<VoiceHandler | null>;

/** Routes the app-wide voice results to `fn` while the calling component is mounted. */
export function useVoiceRoute(ref: VoiceHandlerRef, fn: VoiceHandler): void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    const h: VoiceHandler = (s) => fnRef.current(s);
    ref.current = h;
    return () => {
      if (ref.current === h) ref.current = null;
    };
  }, [ref]);
}
