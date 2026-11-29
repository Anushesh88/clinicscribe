// @ts-nocheck: runs with node --test; @types/node is not a dependency of web.
// The engine on a pretend phone and a pretend laptop: who opens the mic, and what happens when it is refused.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

type Script = 'refuse' | 'abort' | 'silent' | 'words';

const world = { ua: '', touch: 0, fine: true, script: 'words' as Script, meterOpens: 0, meterHeld: false, starts: 0, refusals: 0 };

class FakeRec {
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start(): void {
    world.starts++;
    const s: Script = world.meterHeld ? 'refuse' : world.script; // a held mic always refuses
    setTimeout(() => {
      if (s === 'refuse' || s === 'abort') {
        world.refusals++;
        this.onerror?.({ error: s === 'refuse' ? 'audio-capture' : 'aborted' });
        this.onend?.();
        return;
      }
      this.onstart?.();
      setTimeout(() => {
        if (s === 'words') this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'haan', confidence: 0.9 }], { isFinal: true })] });
        else this.onerror?.({ error: 'no-speech' });
        this.onend?.();
      }, 5000);
    }, 20);
  }
  stop(): void {
    setTimeout(() => this.onend?.(), 20);
  }
  abort(): void {}
}

const doc = new EventTarget() as EventTarget & { hidden: boolean };
doc.hidden = false;
const track = { stop: () => { world.meterHeld = false; } };
const nav = {
  get userAgent() { return world.ua; },
  get maxTouchPoints() { return world.touch; },
  mediaDevices: {
    getUserMedia: async () => {
      world.meterOpens++;
      world.meterHeld = true;
      return { getTracks: () => [track] };
    },
  },
};
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
Object.defineProperty(globalThis, 'window', {
  value: { webkitSpeechRecognition: FakeRec, isSecureContext: true, matchMedia: () => ({ matches: world.fine }) },
  configurable: true,
});
const { VoiceEngine } = await import('./engine.ts');
const { voiceReport } = await import('./diag.ts');

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/148.0.0.0 Mobile Safari/537.36';
const ANDROID_DESKTOP_SITE = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/148.0.0.0 Safari/537.36';
const LAPTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/148.0.0.0 Safari/537.36';

async function run(ua: string, touch: number, script: Script, ms: number, fine = true, during?: (e: InstanceType<typeof VoiceEngine>) => void) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  Object.assign(world, { ua, touch, fine, script, meterOpens: 0, meterHeld: false, starts: 0, refusals: 0 });
  doc.hidden = false;
  const heard: string[] = [];
  const e = new VoiceEngine('hi-IN', { onChange: () => undefined, onFinal: (s) => heard.push(s.text) });
  e.start();
  for (let t = 0; t < ms; t += 10) {
    mock.timers.tick(10);
    await Promise.resolve();
    await Promise.resolve();
    if (t === 200) during?.(e);
  }
  const snap = e.snapshot();
  e.destroy();
  mock.timers.reset();
  return { snap, heard, ...world };
}

test('Android, and Android in "Desktop site" mode: the page never opens the mic itself', async () => {
  for (const ua of [ANDROID, ANDROID_DESKTOP_SITE]) {
    const r = await run(ua, 5, 'words', 6000, false);
    assert.equal(r.meterOpens, 0, ua);
    assert.equal(r.refusals, 0, ua);
    assert.deepEqual(r.heard, ['haan']);
    assert.equal(r.snap.phoneHelp, null);
  }
});

test('a phone that refuses the mic: at most 3 tries, then the keyboard is offered', async () => {
  for (const script of ['refuse', 'abort'] as Script[]) {
    const r = await run(ANDROID, 5, script, 20000, false);
    assert.equal(r.starts, 3, script);
    assert.equal(r.snap.state, 'error');
    assert.ok(r.snap.phoneHelp);
    assert.equal(r.snap.phoneBlocked, true);
  }
});

test('a phone that only hears silence: the keyboard is offered, listening goes on', async () => {
  const r = await run(ANDROID, 5, 'silent', 18000, false);
  assert.equal(r.snap.phoneHelp, 'Nothing heard yet.');
  assert.equal(r.snap.phoneBlocked, false);
  assert.equal(r.snap.error, null);
});

test('a hidden phone page lets go of the mic and takes it back', async () => {
  let resumed = 0;
  const r = await run(ANDROID, 5, 'silent', 3000, false, () => {
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    setTimeout(() => {
      assert.equal(world.starts, 1); // nothing restarted while hidden
      doc.hidden = false;
      doc.dispatchEvent(new Event('visibilitychange'));
      resumed = world.starts;
    }, 1500);
  });
  assert.equal(resumed, 1 + 1);
  assert.equal(r.snap.error, null);
});

test('a laptop whose level meter blocks the speech service carries on without the meter', async () => {
  const r = await run(LAPTOP, 0, 'words', 8000);
  assert.equal(r.meterOpens, 1);
  assert.equal(r.refusals, 1);
  assert.deepEqual(r.heard, ['haan']);
  assert.equal(r.snap.error, null);
});

test('the mic report never contains what was said', async () => {
  await run(ANDROID, 5, 'words', 6000, false);
  assert.match(voiceReport(), /listening/);
  assert.doesNotMatch(voiceReport(), /haan/);
});

test('a refused phone mic stays marked blocked until words are heard', async () => {
  const r = await run(ANDROID, 5, 'refuse', 14000, false, (e) => {
    setTimeout(() => {
      world.script = 'words';
      e.stop();
      assert.equal(e.snapshot().phoneBlocked, true);
      e.start(); // the doctor taps "Try mic again"
    }, 5000);
  });
  assert.deepEqual(r.heard.slice(0, 1), ['haan']);
  assert.equal(r.snap.phoneBlocked, false);
  assert.equal(r.snap.phoneHelp, null);
});
