// Voice module (owned by the Voice engineer). Public API: everything the Frontend imports comes
// from here. The original stub names and signatures are unchanged; extra exports are additions.
export type {
  MicState,
  VoiceErrorInfo,
  RecognizedSpeech,
  UseVoiceOptions,
  UseVoice,
  LocalCommand,
  PatientVoiceCommand,
} from './types.ts';

export { useVoice } from './useVoice.ts';
export { splitWakeWord, splitAtWakeWord } from './wake.ts';
export { matchLocalCommand, parsePatientCommand, parseConsent, parseYesNo } from './commands.ts';
export { playChime } from './chime.ts';
export { speak, cancelSpeech, pickVoice } from './tts.ts';
export { parseSpokenNumber } from './text.ts';
export { isSpeechRecognitionSupported } from './speech-api.ts';
export { asksForNewPatient, formAnswer, parsePatientDetails, soundsLike, toHinglishName } from './patientDetails.ts';
export type { PatientDetails } from './patientDetails.ts';
export { detectSingleMic } from './platform.ts';
export { voiceReport, BUILD_ID } from './diag.ts';
export { VOICE_MESSAGES, UNCLEAR_CONFIDENCE } from './messages.ts';
