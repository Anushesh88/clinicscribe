// Public types of the voice module. Type-only file (no runtime code), safe to import anywhere.
import type { Lang } from '../../../shared/types.ts';

export type MicState = 'off' | 'starting' | 'listening' | 'unclear' | 'paused' | 'speaking' | 'error';

export interface VoiceErrorInfo {
  code: 'not-supported' | 'not-allowed' | 'no-mic' | 'mic-busy' | 'network' | 'other';
  message: string;
}

/** One final recognition result. */
export interface RecognizedSpeech {
  text: string; // what people see: Devanagari shown as Hinglish
  /** Exactly what was recognised (original script); the rules read this. Absent = same as text. */
  raw?: string;
  confidence: number | null; // null when the engine gives none
  unclear: boolean; // true => low confidence; Frontend shows [unclear] and does not extract it
  isCommand: boolean; // started with the wake word "Scribe"
  command: string | null; // text after the wake word, e.g. "mark 46 missing"
}

export interface UseVoiceOptions {
  lang: Lang;
  onFinal: (speech: RecognizedSpeech) => void;
  /**
   * Optional (addition). When true, pause() keeps the recogniser running but drops everything
   * except wake-word commands, so "Scribe, resume" can be heard while paused. Default false:
   * pause() fully stops recognition and releases the mic (a Resume button is then needed).
   */
  listenWhilePaused?: boolean;
  /** Optional (addition). Final results with 0 < confidence < this are unclear. Default 0.45. */
  unclearConfidence?: number;
}

export interface UseVoice {
  supported: boolean;
  state: MicState;
  interim: string; // live partial text
  level: number; // mic input level 0..1
  error: VoiceErrorInfo | null;
  unclearReason: string | null; // e.g. "Can't hear clearly. Move the mic closer."
  /** Phones: why live voice isn't working (the keyboard's own mic is offered instead), or null. */
  phoneHelp: string | null;
  /** Phones: the mic was refused and has not worked since. Don't start it again without a tap. */
  phoneBlocked: boolean;
  start: () => void;
  stop: () => void;
  pause: () => void;
  resume: () => void;
  /** Speaks text; recognition is paused while speaking so the app doesn't hear itself. */
  speak: (text: string, lang?: Lang) => Promise<void>;
}

export type LocalCommand = 'pause' | 'resume' | 'end' | 'save' | 'help' | 'cancel';

export type PatientVoiceCommand =
  | { kind: 'new'; name: string; age: number | null }
  /** `age` (addition) is present only when one was said, e.g. "Open Ramesh 42". */
  | { kind: 'open'; name: string; age?: number | null };
