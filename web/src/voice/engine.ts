// Speech recognition engine: Web Speech API + mic level meter + unclear detection + auto-restart.
// Framework-free; the useVoice hook owns one instance and mirrors its snapshot into React state.
import type { Lang } from '../../../shared/types.ts';
import type { MicState, RecognizedSpeech, VoiceErrorInfo } from './types.ts';
import { getSpeechRecognitionCtor } from './speech-api.ts';
import type { SpeechRecognitionLike, SpeechResultEventLike } from './speech-api.ts';
import { MicLevelMeter } from './meter.ts';
import type { MeterStartResult } from './meter.ts';
import { UNCLEAR_CONFIDENCE, VOICE_MESSAGES, langNotSupportedMessage } from './messages.ts';
import { splitAtWakeWord } from './wake.ts';
import { trimEdgePunct } from './text.ts';
import { logVoice } from './diag.ts';
import { detectSingleMic, mergeMobileFinals } from './platform.ts';

export interface EngineSnapshot {
  state: MicState;
  interim: string;
  level: number;
  error: VoiceErrorInfo | null;
  unclearReason: string | null;
  phoneHelp: string | null;
  phoneBlocked: boolean;
}

export interface EngineCallbacks {
  onChange: (snapshot: EngineSnapshot) => void;
  onFinal: (speech: RecognizedSpeech) => void;
}

export interface EngineOptions {
  listenWhilePaused: boolean;
  unclearConfidence: number;
}

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  listenWhilePaused: false,
  unclearConfidence: UNCLEAR_CONFIDENCE,
};

/** State 'unclear' lasts this long after a low-confidence final. */
const LOW_CONF_MS = 3000;
/** Mic level (0..1, about -40 dBFS) that counts as "there is sound". */
const NOISE_LEVEL = 0.4;
/** Sound with no interim or final result for longer than this -> unclear. */
const NOISE_MS = 5000;
/** A dip shorter than this does not end a stretch of sound. */
const QUIET_GAP_MS = 600;
/** Noise-unclear clears after this much quiet. */
const NOISE_CLEAR_QUIET_MS = 2000;
/** After a bare "Scribe", the next final within this window is the command. */
const ARM_MS = 6000;
/** A session that runs this long without an error resets the failure counters. */
const HEALTHY_MS = 3000;
/** A session that ends sooner than this with no result is a failed start. */
const FAST_FAIL_MS = 1500;
const MAX_FAST_FAILS = 8;
const MAX_NETWORK_FAILS = 6;
/** Gap between TTS ending and recognition restarting, so the tail of our own voice is not heard. */
const RESUME_AFTER_SPEAK_MS = 200;
/** Phones: the speech service needs a moment to release the mic between sessions. */
const MOBILE_RESTART_MS = 350;
/** Phones: each failed start shows a system message, so give up (and offer the keyboard) quickly. */
const MAX_PHONE_FAST_FAILS = 2;
/** Phones: this many sessions with no words at all, and never any before -> offer the keyboard. */
const SILENT_SESSIONS = 3;

const E_NOT_SUPPORTED: VoiceErrorInfo = { code: 'not-supported', message: VOICE_MESSAGES.notSupported };
const E_NOT_ALLOWED: VoiceErrorInfo = { code: 'not-allowed', message: VOICE_MESSAGES.notAllowed };
const E_SERVICE_NOT_ALLOWED: VoiceErrorInfo = { code: 'not-allowed', message: VOICE_MESSAGES.serviceNotAllowed };
const E_INSECURE: VoiceErrorInfo = { code: 'not-allowed', message: VOICE_MESSAGES.insecure };
const E_NO_MIC: VoiceErrorInfo = { code: 'no-mic', message: VOICE_MESSAGES.noMic };
const E_MIC_BUSY: VoiceErrorInfo = { code: 'mic-busy', message: VOICE_MESSAGES.micBusy };
const E_MIC_BUSY_PHONE: VoiceErrorInfo = { code: 'mic-busy', message: VOICE_MESSAGES.micBusyPhone };
const E_NOT_ALLOWED_PHONE: VoiceErrorInfo = { code: 'not-allowed', message: VOICE_MESSAGES.notAllowedPhone };
const E_STOPS_PHONE: VoiceErrorInfo = { code: 'other', message: VOICE_MESSAGES.stopsPhone };
const E_NETWORK: VoiceErrorInfo = { code: 'network', message: VOICE_MESSAGES.network };
const E_KEEPS_STOPPING: VoiceErrorInfo = { code: 'other', message: VOICE_MESSAGES.keepsStopping };

type Mode = 'off' | 'running' | 'paused';
type Timer = ReturnType<typeof setTimeout>;

interface Part {
  text: string;
  isCommand: boolean;
  command: string | null;
}

function backoff(failures: number): number {
  return Math.min(250 * 2 ** Math.max(0, failures - 1), 4000);
}

export class VoiceEngine {
  private readonly cb: EngineCallbacks;
  private opts: EngineOptions;
  private lang: Lang;
  private mode: Mode = 'off';
  private destroyed = false;
  private error: VoiceErrorInfo | null = null;
  private speakingDepth = 0;
  private interim = '';
  private level = 0;
  /** This run has had at least one recognition session start (state leaves 'starting'). */
  private everListened = false;
  /** Mic permission was checked for this run (getUserMedia succeeded or is unavailable). */
  private micChecked = false;
  private meter: MicLevelMeter | null = null;
  /** A phone or tablet. */
  private readonly phone = detectSingleMic();
  /** Recognition owns the mic, so there is no level meter: every phone, and any device where the two clashed. */
  private singleMic = this.phone;
  private everHeard = false;
  /** Phones: why the mic was refused; cleared once words are heard. */
  private blockedReason: string | null = null;
  private silentSessions = 0;
  /** When the last session was let go; phones need a moment before the next one. */
  private releasedAt = 0;
  private readonly onVisibility = (): void => {
    logVoice(document.hidden ? 'page hidden' : 'page visible');
    this.sync();
  };

  // current recognition session
  private rec: SpeechRecognitionLike | null = null;
  private recStopping = false;
  private sessionStartedAt = 0;
  private sessionHadResult = false;
  private sessionError: string | null = null;
  private emittedFinals = new Set<number>();
  /** Phones: finals of the current session, delivered once when it ends. */
  private mobileFinals = new Map<number, { text: string; confidence: number | undefined }>();
  private restartTimer: Timer | null = null;
  private healthyTimer: Timer | null = null;
  private fastFailures = 0;
  private networkFailures = 0;

  // unclear detection
  private lowConfUntil = 0;
  private lowConfTimer: Timer | null = null;
  private noiseUnclear = false;
  private lastResultAt = 0;
  private soundSince = 0;
  private lastLoudAt = 0;

  private armedUntil = 0;
  private last: EngineSnapshot | null = null;

  constructor(lang: Lang, cb: EngineCallbacks, opts: Partial<EngineOptions> = {}) {
    this.lang = lang;
    this.cb = cb;
    this.opts = { ...DEFAULT_ENGINE_OPTIONS, ...opts };
    if (!getSpeechRecognitionCtor()) this.error = E_NOT_SUPPORTED;
    if (this.phone && typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
  }

  // ---------- public ----------

  snapshot(): EngineSnapshot {
    const live = this.mode === 'running' && this.speakingDepth === 0;
    let state: MicState;
    if (this.speakingDepth > 0) state = 'speaking';
    else if (this.mode === 'off') state = this.error && this.error.code !== 'not-supported' ? 'error' : 'off';
    else if (this.mode === 'paused') state = 'paused';
    else if (this.error) state = 'error';
    else if (!this.everListened) state = 'starting';
    else if (this.isUnclear()) state = 'unclear';
    else state = 'listening';
    return {
      state,
      interim: live ? this.interim : '',
      level: live ? this.level : 0,
      error: this.error,
      unclearReason: state === 'unclear' ? VOICE_MESSAGES.unclear : null,
      phoneHelp: this.phoneHelp(),
      phoneBlocked: this.blockedReason !== null,
    };
  }

  private phoneHelp(): string | null {
    if (!this.phone) return null;
    if (this.error) return this.error.message;
    if (this.blockedReason) return this.blockedReason;
    return !this.everHeard && this.silentSessions >= SILENT_SESSIONS ? VOICE_MESSAGES.silentPhone : null;
  }

  start(): void {
    if (this.destroyed) return;
    if (!getSpeechRecognitionCtor()) {
      this.error = E_NOT_SUPPORTED;
      this.emit();
      return;
    }
    if (this.mode === 'paused') {
      this.resume();
      return;
    }
    if (this.mode === 'running' && !this.error) return;
    this.teardown();
    this.mode = 'running';
    this.error = null;
    this.fastFailures = 0;
    this.networkFailures = 0;
    this.silentSessions = 0;
    logVoice(`start, ${this.singleMic ? 'no meter' : 'with meter'}, ${this.lang}`);
    this.emit();
    this.openMic();
  }

  stop(): void {
    if (this.destroyed) return;
    this.teardown();
    this.mode = 'off';
    this.error = getSpeechRecognitionCtor() ? null : E_NOT_SUPPORTED;
    this.emit();
  }

  pause(): void {
    if (this.destroyed || this.mode !== 'running') return;
    this.mode = 'paused';
    this.closeMeter();
    this.resetUnclear();
    this.interim = '';
    this.armedUntil = 0;
    this.sync();
  }

  resume(): void {
    if (this.destroyed) return;
    if (this.mode !== 'paused') {
      this.start(); // from 'off' or an error this is a fresh start; no-op while running
      return;
    }
    this.mode = 'running';
    this.error = null;
    this.fastFailures = 0;
    this.networkFailures = 0;
    if (!this.rec) this.everListened = false;
    this.resetUnclear();
    this.openMic(); // the meter; permission was already checked, so recognition starts right away
    this.sync();
  }

  setLang(lang: Lang): void {
    if (this.destroyed || lang === this.lang) return;
    this.lang = lang;
    if (this.rec || this.restartTimer) {
      this.killSession();
      this.clearRestart();
      if (this.wantRecognition()) this.scheduleRestart(150);
    }
    this.emit();
  }

  setOptions(opts: Partial<EngineOptions>): void {
    if (this.destroyed) return;
    this.opts = { ...this.opts, ...opts };
    this.sync();
  }

  /** Pauses recognition while the app speaks (nested calls are counted). */
  beginSpeaking(): void {
    if (this.destroyed) return;
    this.speakingDepth++;
    this.interim = '';
    this.resetUnclear();
    this.sync();
  }

  /** Resumes recognition shortly after the last overlapping speak() ends. */
  endSpeaking(): void {
    if (this.destroyed) return;
    setTimeout(() => {
      if (this.destroyed) return;
      this.speakingDepth = Math.max(0, this.speakingDepth - 1);
      if (this.speakingDepth === 0) this.resetUnclear();
      this.sync();
    }, RESUME_AFTER_SPEAK_MS);
  }

  /** Releases everything; the instance is unusable afterwards. */
  destroy(): void {
    if (this.destroyed) return;
    this.teardown();
    this.mode = 'off';
    if (this.phone && typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.destroyed = true;
  }

  // ---------- mic and meter ----------

  private openMic(): void {
    this.closeMeter();
    if (this.singleMic) {
      // Never open the mic ourselves: recognition asks for permission and reports 'not-allowed' itself.
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        this.fail(E_INSECURE);
        return;
      }
      this.micChecked = true;
      this.sync();
      return;
    }
    const meter = new MicLevelMeter((lvl) => this.onLevel(meter, lvl));
    this.meter = meter;
    void meter.start().then((res) => this.onMicResult(meter, res));
  }

  private onMicResult(meter: MicLevelMeter, res: MeterStartResult): void {
    logVoice(`meter ${res}`);
    if (this.destroyed || this.meter !== meter) {
      meter.stop();
      return;
    }
    switch (res) {
      case 'denied':
        this.fail(E_NOT_ALLOWED);
        return;
      case 'insecure':
        this.fail(E_INSECURE);
        return;
      case 'no-device':
        this.fail(E_NO_MIC);
        return;
      case 'busy':
        this.fail(E_MIC_BUSY);
        return;
      case 'unavailable':
        // No getUserMedia: try recognition anyway, just without a level meter / noise detection.
        meter.stop();
        this.meter = null;
        break;
      case 'ok':
        break;
    }
    this.micChecked = true;
    this.sync();
  }

  /** The meter and the speech service may be fighting over the mic: carry on without the meter. */
  private dropMeter(): void {
    logVoice('meter dropped');
    this.closeMeter();
    this.singleMic = true;
  }

  private closeMeter(): void {
    this.meter?.stop();
    this.meter = null;
    this.level = 0;
    this.soundSince = 0;
  }

  /** ~10 Hz: level for the UI, plus "sound but nothing recognised for 5 s" detection. */
  private onLevel(meter: MicLevelMeter, lvl: number): void {
    if (this.destroyed || this.meter !== meter) return;
    const now = Date.now();
    this.level = Math.round(lvl * 100) / 100;
    if (lvl >= NOISE_LEVEL) {
      if (!this.soundSince) this.soundSince = now;
      this.lastLoudAt = now;
    } else if (this.soundSince && now - this.lastLoudAt > QUIET_GAP_MS) {
      this.soundSince = 0;
    }
    const listening = this.mode === 'running' && this.speakingDepth === 0 && this.everListened && !this.error;
    if (!listening) {
      this.noiseUnclear = false;
      this.lastResultAt = now;
    } else if (!this.noiseUnclear) {
      if (this.soundSince && now - this.soundSince > NOISE_MS && now - this.lastResultAt > NOISE_MS) {
        this.noiseUnclear = true;
      }
    } else if (!this.soundSince && now - this.lastLoudAt > NOISE_CLEAR_QUIET_MS) {
      this.noiseUnclear = false;
      this.lastResultAt = now;
    }
    this.emit();
  }

  // ---------- recognition sessions ----------

  private wantRecognition(): boolean {
    if (this.destroyed || !this.micChecked || this.speakingDepth > 0) return false;
    if (this.phone && typeof document !== 'undefined' && document.hidden) return false; // not allowed there
    return this.mode === 'running' || (this.mode === 'paused' && this.opts.listenWhilePaused);
  }

  /** Starts or stops the recogniser to match the wanted state. */
  private sync(): void {
    if (this.destroyed) return;
    if (this.wantRecognition()) {
      if (!this.rec && !this.restartTimer) {
        if (this.singleMic && Date.now() - this.releasedAt < MOBILE_RESTART_MS) this.scheduleRestart(MOBILE_RESTART_MS);
        else this.startSession();
      }
    } else {
      this.clearRestart();
      if (this.rec && !this.recStopping) {
        // stop() (not abort) so words already spoken still arrive as a final result.
        this.recStopping = true;
        try {
          this.rec.stop();
        } catch {
          this.killSession();
        }
      }
    }
    this.emit();
  }

  private startSession(): void {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      this.fail(E_NOT_SUPPORTED);
      return;
    }
    let rec: SpeechRecognitionLike;
    try {
      rec = new Ctor();
    } catch {
      this.fail(E_NOT_SUPPORTED);
      return;
    }
    rec.lang = this.lang;
    rec.continuous = !this.singleMic; // phones: one utterance per session, restarted automatically
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this.rec = rec;
    this.recStopping = false;
    this.sessionStartedAt = Date.now();
    this.sessionHadResult = false;
    this.sessionError = null;
    this.emittedFinals = new Set();
    this.mobileFinals = new Map();
    rec.onstart = () => {
      if (this.rec === rec) this.onSessionStart(rec);
    };
    rec.onresult = (ev) => {
      if (this.rec === rec) this.onResult(ev);
    };
    rec.onerror = (ev) => {
      if (this.rec === rec) this.onError(ev.error);
    };
    rec.onend = () => {
      if (this.rec === rec) this.onSessionEnd(rec);
    };
    try {
      rec.start();
    } catch {
      // e.g. InvalidStateError when Chrome has not fully released the previous session
      this.detach(rec);
      this.rec = null;
      this.fastFailures++;
      if (this.fastFailures > MAX_FAST_FAILS) {
        this.fail(E_KEEPS_STOPPING);
        return;
      }
      this.scheduleRestart(backoff(this.fastFailures));
    }
  }

  private onSessionStart(rec: SpeechRecognitionLike): void {
    logVoice('listening');
    this.everListened = true;
    this.clearHealthy();
    this.healthyTimer = setTimeout(() => {
      this.healthyTimer = null;
      if (this.rec !== rec || this.sessionError) return;
      this.fastFailures = 0;
      this.networkFailures = 0;
      if (this.error?.code === 'network') this.error = null;
      this.emit();
    }, HEALTHY_MS);
    this.emit();
  }

  private onResult(ev: SpeechResultEventLike): void {
    const now = Date.now();
    this.sessionHadResult = true;
    this.everHeard = true;
    this.blockedReason = null;
    this.silentSessions = 0;
    this.fastFailures = 0;
    this.networkFailures = 0;
    if (this.error?.code === 'network') this.error = null;
    this.lastResultAt = now;
    this.noiseUnclear = false;

    let interim = '';
    const finals: Array<{ text: string; confidence: number | undefined }> = [];
    const results = ev.results;
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const alt = r ? r[0] : undefined;
      if (!r || !alt) continue;
      if (r.isFinal) {
        if (this.singleMic) {
          this.mobileFinals.set(i, { text: alt.transcript, confidence: alt.confidence });
          interim += ` ${alt.transcript}`;
        } else if (!this.emittedFinals.has(i)) {
          this.emittedFinals.add(i);
          finals.push({ text: alt.transcript, confidence: alt.confidence });
        }
      } else {
        interim += ` ${alt.transcript}`; // pieces come without spaces between them
      }
    }
    const live = this.mode === 'running' && this.speakingDepth === 0;
    this.interim = live ? interim.replace(/\s+/g, ' ').trim() : '';
    for (const f of finals) {
      if (this.destroyed || this.mode === 'off') break;
      this.deliver(f.text, f.confidence);
    }
    this.emit();
  }

  private deliver(rawText: string, rawConfidence: number | undefined): void {
    const text = (rawText ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    // Confidence 0 or missing means the engine did not say: unknown, not unclear.
    const confidence =
      typeof rawConfidence === 'number' && Number.isFinite(rawConfidence) && rawConfidence > 0 ? rawConfidence : null;
    const unclear = confidence !== null && confidence < this.opts.unclearConfidence;
    const paused = this.mode === 'paused';
    if (!paused) {
      if (unclear) this.markLowConfidence();
      else this.clearLowConfidence();
    }
    for (const part of this.splitCommands(text)) {
      if (paused && !part.isCommand) continue; // listenWhilePaused: only commands get through
      try {
        this.cb.onFinal({ text: part.text, confidence, unclear, isCommand: part.isCommand, command: part.command });
      } catch (e) {
        console.error('[voice] onFinal handler threw', e);
      }
      if (this.destroyed || this.mode === 'off') break;
    }
  }

  /** Wake word at the start, in the middle ("… Scribe mark 46 missing"), or armed by a bare "Scribe". */
  private splitCommands(text: string): Part[] {
    const now = Date.now();
    const { speech, wake, command } = splitAtWakeWord(text);
    if (wake === null || command === null) {
      if (now < this.armedUntil) {
        this.armedUntil = 0;
        return [{ text, isCommand: true, command: trimEdgePunct(text) }];
      }
      return [{ text, isCommand: false, command: null }];
    }
    this.armedUntil = command === '' ? now + ARM_MS : 0;
    const parts: Part[] = [];
    if (speech) parts.push({ text: speech, isCommand: false, command: null });
    parts.push({ text: wake, isCommand: true, command });
    return parts;
  }

  private onError(code: string): void {
    logVoice(`error ${code}`);
    if (code !== 'no-speech' && code !== 'aborted' && code !== 'bad-grammar') this.sessionError = code;
    switch (code) {
      case 'no-speech': // silence: Chrome ends the session and onend restarts it
      case 'aborted': // ours (pause / speak / language change) or transient; onend decides
      case 'bad-grammar':
        return;
      case 'audio-capture':
        if (this.meter) this.dropMeter(); // our own meter may be in the way: onend retries without it
        else if (this.phone && this.fastFailures < MAX_PHONE_FAST_FAILS) return; // busy: onend retries
        else this.fail(this.phone ? E_MIC_BUSY_PHONE : this.singleMic ? E_MIC_BUSY : E_NO_MIC);
        return;
      case 'not-allowed':
        if (typeof window !== 'undefined' && window.isSecureContext === false) this.fail(E_INSECURE);
        else this.fail(this.phone ? E_NOT_ALLOWED_PHONE : E_NOT_ALLOWED);
        return;
      case 'service-not-allowed':
        this.fail(this.phone ? E_NOT_ALLOWED_PHONE : E_SERVICE_NOT_ALLOWED);
        return;
      case 'language-not-supported':
        this.fail({ code: 'other', message: langNotSupportedMessage(this.lang) });
        return;
      case 'network':
        this.error = E_NETWORK; // keep retrying with backoff; cleared by the next result
        this.emit();
        return;
      default:
        return; // transient; onend restarts with backoff
    }
  }

  private onSessionEnd(rec: SpeechRecognitionLike): void {
    this.detach(rec);
    this.rec = null;
    this.releasedAt = Date.now();
    this.clearHealthy();
    const ms = Date.now() - this.sessionStartedAt;
    logVoice(`end after ${ms} ms, ${this.sessionHadResult ? 'heard words' : 'no words'}`);
    const deliberate = this.recStopping;
    this.recStopping = false;
    this.interim = '';
    this.flushMobileFinals();
    if (this.destroyed || this.rec) return; // the handler stopped or restarted us
    if (!this.wantRecognition()) {
      this.emit();
      return;
    }
    let delay: number;
    if (deliberate) {
      delay = 50; // we stopped it (pause / speak) and want it back
    } else if (this.sessionError === 'network') {
      this.networkFailures++;
      if (this.networkFailures > MAX_NETWORK_FAILS) {
        this.fail(E_NETWORK);
        return;
      }
      delay = Math.min(1000 * 2 ** (this.networkFailures - 1), 8000);
    } else if (!this.sessionHadResult && (ms < FAST_FAIL_MS || this.sessionError === 'audio-capture')) {
      this.fastFailures++;
      if (this.meter && this.fastFailures > 2) this.dropMeter();
      if (this.fastFailures > (this.phone ? MAX_PHONE_FAST_FAILS : MAX_FAST_FAILS)) {
        this.fail(this.phone ? E_STOPS_PHONE : E_KEEPS_STOPPING);
        return;
      }
      delay = backoff(this.fastFailures) * (this.phone ? 3 : 1);
    } else {
      if (!this.sessionHadResult) this.silentSessions++;
      // Normal end: Chrome stops after silence or ~60 s. Restart quickly.
      this.fastFailures = 0;
      delay = 100;
    }
    this.scheduleRestart(delay);
    this.emit();
  }

  /** Phones: deliver what this session heard, once, without Android's repeats. */
  private flushMobileFinals(): void {
    if (!this.mobileFinals.size) return;
    const finals = [...this.mobileFinals.entries()].sort((a, b) => a[0] - b[0]).map(([, f]) => f);
    this.mobileFinals = new Map();
    const known = finals.map((f) => f.confidence).filter((c): c is number => typeof c === 'number' && c > 0);
    if (this.mode !== 'off') this.deliver(mergeMobileFinals(finals.map((f) => f.text)), known.length ? Math.min(...known) : undefined);
  }

  private scheduleRestart(ms: number): void {
    this.clearRestart();
    if (this.singleMic) ms = Math.max(ms, MOBILE_RESTART_MS);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.wantRecognition() && !this.rec) this.startSession();
      this.emit();
    }, ms);
  }

  private clearRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private clearHealthy(): void {
    if (this.healthyTimer) clearTimeout(this.healthyTimer);
    this.healthyTimer = null;
  }

  private detach(rec: SpeechRecognitionLike): void {
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
  }

  /** Aborts the current session at once, ignoring anything it would still send. */
  private killSession(): void {
    const rec = this.rec;
    if (!rec) return;
    this.detach(rec);
    this.rec = null;
    this.releasedAt = Date.now();
    this.recStopping = false;
    this.clearHealthy();
    try {
      rec.abort();
    } catch {
      /* already stopped */
    }
  }

  // ---------- unclear ----------

  private isUnclear(): boolean {
    return Date.now() < this.lowConfUntil || this.noiseUnclear;
  }

  private markLowConfidence(): void {
    this.lowConfUntil = Date.now() + LOW_CONF_MS;
    if (this.lowConfTimer) clearTimeout(this.lowConfTimer);
    this.lowConfTimer = setTimeout(() => {
      this.lowConfTimer = null;
      this.lowConfUntil = 0;
      this.emit();
    }, LOW_CONF_MS);
  }

  private clearLowConfidence(): void {
    this.lowConfUntil = 0;
    if (this.lowConfTimer) clearTimeout(this.lowConfTimer);
    this.lowConfTimer = null;
  }

  private resetUnclear(): void {
    this.clearLowConfidence();
    this.noiseUnclear = false;
    this.lastResultAt = Date.now();
  }

  // ---------- lifecycle ----------

  private fail(error: VoiceErrorInfo): void {
    logVoice(`stopped: ${error.code}`);
    this.teardown();
    this.mode = 'off';
    this.error = error;
    if (this.phone && error.code !== 'network') this.blockedReason = error.message;
    this.emit();
  }

  private teardown(): void {
    this.clearRestart();
    this.clearHealthy();
    this.clearLowConfidence();
    this.killSession();
    this.closeMeter();
    this.interim = '';
    this.noiseUnclear = false;
    this.armedUntil = 0;
    this.everListened = false;
    this.micChecked = false;
  }

  private emit(): void {
    if (this.destroyed) return;
    const s = this.snapshot();
    const l = this.last;
    if (
      l &&
      l.state === s.state &&
      l.interim === s.interim &&
      l.level === s.level &&
      l.error === s.error &&
      l.unclearReason === s.unclearReason &&
      l.phoneHelp === s.phoneHelp &&
      l.phoneBlocked === s.phoneBlocked
    ) {
      return;
    }
    this.last = s;
    this.cb.onChange(s);
  }
}
