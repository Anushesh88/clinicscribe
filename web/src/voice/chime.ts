// Short feedback tones made with WebAudio (no audio files).

type AudioContextCtor = new () => AudioContext;
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx || ctx.state === 'closed') {
    const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const AC = w.AudioContext ?? w.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

function tone(ac: AudioContext, freq: number, at: number, dur: number, type: OscillatorType, peak: number): void {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  // Short attack and exponential release: soft, click-free.
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.03);
}

/** 'ok': two soft rising notes; 'error': a low short buzz; 'alert': three quick high beeps. */
export function playChime(kind: 'ok' | 'error' | 'alert'): void {
  try {
    const ac = audio();
    if (!ac) return;
    const t = ac.currentTime + 0.02;
    if (kind === 'ok') {
      tone(ac, 660, t, 0.13, 'sine', 0.14); // E5
      tone(ac, 880, t + 0.11, 0.18, 'sine', 0.14); // A5
    } else if (kind === 'error') {
      // Two slightly detuned low square waves beat against each other: a buzz.
      tone(ac, 140, t, 0.24, 'square', 0.05);
      tone(ac, 147, t, 0.24, 'square', 0.05);
    } else {
      for (let i = 0; i < 3; i++) tone(ac, 1320, t + i * 0.14, 0.08, 'triangle', 0.16);
    }
  } catch {
    /* audio is optional feedback */
  }
}
