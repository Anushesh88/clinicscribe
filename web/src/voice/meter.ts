// Microphone level meter: getUserMedia + AnalyserNode RMS -> level 0..1 at ~10 Hz.
// It also doubles as the microphone permission check before recognition starts.

export type MeterStartResult = 'ok' | 'denied' | 'no-device' | 'busy' | 'insecure' | 'unavailable';

const TICK_MS = 100;
// RMS in dBFS mapped linearly: -60 dB (quiet room) -> 0, -10 dB (very loud) -> 1.
const FLOOR_DB = -60;
const RANGE_DB = 50;

type AudioContextCtor = new () => AudioContext;

export class MicLevelMeter {
  private readonly onLevel: (level: number) => void;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private smoothed = 0;

  constructor(onLevel: (level: number) => void) {
    this.onLevel = onLevel;
  }

  /** Opens the mic. 'unavailable' means no getUserMedia: recognition may still work, without a level. */
  async start(): Promise<MeterStartResult> {
    if (typeof window !== 'undefined' && window.isSecureContext === false) return 'insecure';
    const md: MediaDevices | undefined = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md || typeof md.getUserMedia !== 'function') return 'unavailable';
    let stream: MediaStream;
    try {
      stream = await md.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      const name = err instanceof Error || err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'denied';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'no-device';
      if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
      return 'unavailable';
    }
    if (this.stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return 'ok';
    }
    this.stream = stream;
    try {
      const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
      const AC = w.AudioContext ?? w.webkitAudioContext;
      if (!AC) return 'ok';
      const ctx = new AC();
      this.ctx = ctx;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser); // not connected to the speakers
      const buf = new Float32Array(analyser.fftSize);
      this.timer = setInterval(() => {
        if (this.stopped) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const db = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
        const raw = Math.max(0, Math.min(1, (db - FLOOR_DB) / RANGE_DB));
        // Fast attack, slower release, so the meter does not flicker between syllables.
        this.smoothed = raw >= this.smoothed ? raw : this.smoothed * 0.6 + raw * 0.4;
        this.onLevel(this.smoothed);
      }, TICK_MS);
    } catch {
      // Level metering is optional; the mic itself is open and permitted.
    }
    return 'ok';
  }

  /** Releases the mic tracks and closes the AudioContext. Safe to call more than once. */
  stop(): void {
    this.stopped = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  }
}
