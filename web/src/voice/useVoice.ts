// React hook around VoiceEngine. Safe under StrictMode (the engine is created in an effect and
// destroyed in its cleanup; a second mount gets a fresh engine).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Lang } from '../../../shared/types.ts';
import type { RecognizedSpeech, UseVoice, UseVoiceOptions } from './types.ts';
import { VoiceEngine } from './engine.ts';
import type { EngineOptions, EngineSnapshot } from './engine.ts';
import { UNCLEAR_CONFIDENCE, VOICE_MESSAGES } from './messages.ts';
import { isSpeechRecognitionSupported } from './speech-api.ts';
import { speak as speakTts } from './tts.ts';
import { toHinglish } from '../../../server/src/extract/hinglish.ts';

/** What people see. A command always starts with "Scribe", however the wake word was misheard ("scrub", "describe"). */
function shownText(speech: RecognizedSpeech): string {
  if (!speech.isCommand || speech.command === null) return toHinglish(speech.text);
  const c = toHinglish(speech.command);
  return c ? `Scribe, ${c[0].toLowerCase()}${c.slice(1)}` : 'Scribe';
}

function initialSnapshot(supported: boolean): EngineSnapshot {
  return {
    state: 'off',
    interim: '',
    level: 0,
    error: supported ? null : { code: 'not-supported', message: VOICE_MESSAGES.notSupported },
    unclearReason: null,
    phoneHelp: null,
    phoneBlocked: false,
  };
}

export function useVoice(opts: UseVoiceOptions): UseVoice {
  const [supported] = useState(isSpeechRecognitionSupported);
  const [snap, setSnap] = useState<EngineSnapshot>(() => initialSnapshot(supported));

  // Always call the latest callback / language without recreating the engine.
  const onFinalRef = useRef(opts.onFinal);
  onFinalRef.current = opts.onFinal;
  const langRef = useRef<Lang>(opts.lang);
  langRef.current = opts.lang;
  const engineOpts: EngineOptions = {
    listenWhilePaused: opts.listenWhilePaused ?? false,
    unclearConfidence: opts.unclearConfidence ?? UNCLEAR_CONFIDENCE,
  };
  const engineOptsRef = useRef(engineOpts);
  engineOptsRef.current = engineOpts;

  const engineRef = useRef<VoiceEngine | null>(null);
  const aliveRef = useRef(true);

  // Lazily created, so a child's mount effect can call start() before this hook's effect runs.
  const getEngine = useCallback((): VoiceEngine | null => {
    if (!aliveRef.current) return null;
    if (!engineRef.current) {
      engineRef.current = new VoiceEngine(
        langRef.current,
        {
          onChange: setSnap,
          onFinal: (speech: RecognizedSpeech) => onFinalRef.current({ ...speech, raw: speech.text, text: shownText(speech) }),
        },
        engineOptsRef.current,
      );
    }
    return engineRef.current;
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    const engine = getEngine();
    if (engine) setSnap(engine.snapshot());
    return () => {
      aliveRef.current = false;
      engine?.destroy();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [getEngine]);

  useEffect(() => {
    engineRef.current?.setLang(opts.lang);
  }, [opts.lang]);

  useEffect(() => {
    engineRef.current?.setOptions(engineOptsRef.current);
  }, [engineOpts.listenWhilePaused, engineOpts.unclearConfidence]);

  const start = useCallback(() => getEngine()?.start(), [getEngine]);
  const stop = useCallback(() => getEngine()?.stop(), [getEngine]);
  const pause = useCallback(() => getEngine()?.pause(), [getEngine]);
  const resume = useCallback(() => getEngine()?.resume(), [getEngine]);

  const speak = useCallback(
    async (text: string, lang?: Lang): Promise<void> => {
      const engine = getEngine();
      engine?.beginSpeaking();
      try {
        await speakTts(text, lang ?? langRef.current);
      } finally {
        engine?.endSpeaking();
      }
    },
    [getEngine],
  );

  const interim = useMemo(() => toHinglish(snap.interim), [snap.interim]);

  return useMemo<UseVoice>(
    () => ({
      supported,
      state: snap.state,
      interim,
      level: snap.level,
      error: snap.error,
      unclearReason: snap.unclearReason,
      phoneHelp: snap.phoneHelp,
      phoneBlocked: snap.phoneBlocked,
      start,
      stop,
      pause,
      resume,
      speak,
    }),
    [supported, snap, interim, start, stop, pause, resume, speak],
  );
}
