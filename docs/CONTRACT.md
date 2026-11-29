# ClinicScribe — build contract (every role reads this first)

**Product:** a voice-first scribe for Indian dental clinics. The doctor and patient talk (Hindi, English, Hinglish; Tamil for transcript), and ClinicScribe fills an FDI tooth chart and a structured note live. The doctor reviews and confirms by voice, then saves to the patient's history.

**Deadline:** hackathon submission on 30 Nov 2026 at 11:59 pm. Feature freeze is the night of 29 Nov.

## Rules from the judges (non-negotiable)
- `docker compose up` must start the app and show the main screen with **no env vars and no keys**.
- Without keys, the core flow must still **work**, using the Chrome/Edge Web Speech API, the rule-based extractor and demo mode.
- With `OPENAI_API_KEY` or `GEMINI_API_KEY` (or `LLM_API_KEY` + `LLM_BASE_URL` + `LLM_MODEL`), extraction uses an LLM. Fall back to rules on any error or after an 8 s timeout.
- Never commit, log or echo keys.

## Tech
- Node 24, npm workspaces (`web`, `server`), shared types in `shared/types.ts`.
- **server:** Express 4 and `node:sqlite` (built in). TypeScript runs directly through Node's type stripping with **no build step**, so:
  - use erasable syntax only (no `enum`, no `namespace`, no constructor parameter properties)
  - relative imports **must** end in `.ts`
  - use `import type` for types
- **web:** React 18, Vite 5, TypeScript and plain CSS. No Tailwind, no router, no UI kit and no new dependencies. Vite proxies `/api` to `http://localhost:3000`.
- **Dev:** run `npm run dev` from the repo root. The server is on :3000 and Vite on :5173. Run tests with `npm test`.
- Type-check with `npm run typecheck`. It must pass for the files you own.

## Ownership (edit only what you own)
| Area | Owner |
|---|---|
| `shared/types.ts`, `web/src/api.ts`, `docs/CONTRACT.md`, root `package.json`, lockfile | Lead |
| `server/src/extract/**`, `server/src/llm/**`, `server/test/**` | Extraction engineer |
| `server/src/index.ts`, `server/src/db.ts`, `server/src/routes/**`, `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.env.example`, `.github/**`, `README.md` | Backend/DevOps |
| `web/src/voice/**` | Voice engineer |
| everything else in `web/` (`web/src/**` except `voice/` and `api.ts`, plus `web/index.html` and `web/public/**`) | Frontend engineer |
| `docs/pitch/**`, `docs/demo-video-script.md`, `docs/qa-checklist.md` | Pitch/QA |

If you need a contract change or a new dependency, don't make it yourself. Describe it in your final report and the Lead will apply it.

## API (JSON; types are in `shared/types.ts`)
| Method and path | Body | Returns |
|---|---|---|
| GET `/api/health` | — | `HealthResponse` |
| GET `/api/patients?q=` | — | `Patient[]` (search by name, case-insensitive; sorted by lastVisitAt desc, then name) |
| POST `/api/patients` | `CreatePatientRequest` | `Patient` (400 if name is empty) |
| GET `/api/patients/:id` | — | `PatientDetail` (404 if missing) |
| POST `/api/visits` | `SaveVisitRequest` | `Visit` (400 if any `pendingConfirmations(note)` remain) |
| GET `/api/visits/:id` | — | `Visit` |
| POST `/api/extract` | `ExtractRequest` | `ExtractResponse` |
| POST `/api/command` | `CommandRequest` | `CommandResponse` |

Errors are returned as `{ "error": "message" }` with a 4xx or 5xx status. On first start, seed 5 fake patients (Indian names, ages 19–67), with one past visit on 2 of them.

## The voice flow (this is the product)
1. **Patients screen.** The doctor says "New patient, Ramesh Kumar, 42" (or "Naya patient Ramesh Kumar 42 saal"), says "Open Ramesh", or taps a row. The app speaks "Ramesh Kumar, 42. Ready." If two or more patients match, it speaks "Ramesh Kumar, 42 or 67?" and lists them.
   - Anything else with a name, age or mobile number opens a new-patient form that further speech fills ("umar 35", "mobile 98…", "add", "cancel"). A name already on the list offers Open or Add as new.
2. **Consent.** The app speaks "Please take the patient's consent to record." The screen shows a consent line in Hindi, English and Tamil. If the patient says yes (haan / yes / theek hai / sari / हाँ / சரி), the app logs `consentAt` and speaks "Recording started." If the patient says no (nahi / no / नहीं), it switches to **Dictation mode**: only the doctor dictates after the patient leaves, and every line is `speaker: 'doctor'`.
3. **Listening.** The app **never speaks** during the consultation. Each final speech result goes to `POST /api/extract`, the note updates live, changed items pulse once, and a small toast lists what changed.
4. **Commands during the consultation** start with the wake word **"Scribe"**. The voice module also accepts common mis-hearings (Latin or Devanagari, for example "स्क्राइब"). Commands handled locally on the client: pause, resume, end consultation, help. Everything else goes to `POST /api/command` with phase `consult`, for example "mark 46 missing", "note: allergic to penicillin" or "remove Augmentin". Feedback is **only a chime and a toast**, never speech.
5. **End.** On "Scribe, end consultation", the app speaks "Done. N items need your check." (N = `pendingConfirmations(note).length`) and opens Review.
6. **Review.** Every utterance is a command here; the wake word is optional. The app walks through the pending queue and speaks each item's `ask`, for example "You said lower left six. Tooth 36?". The answer goes to `/api/command` with `focus` set to that item, and the response is confirm, reject or edit. Free commands are also accepted: "Change 36 to 37", "Dose 625 mg", "Add follow-up after two weeks", "Read the plan", "Remove Augmentin". The app applies the change, highlights it for 2 s and speaks the reply ("Changed." or the text it reads aloud).
   - On "Save" or "Scribe, save": if items are still pending, it speaks "N items still need your check." Otherwise it calls `POST /api/visits`, speaks "Saved to Ramesh Kumar's record." and opens the patient's History.
7. **Dictation mode** works the same way, without consent and with a single speaker.

## Error handling that must exist
- **Unclear audio.** The voice module sets state `unclear` when a final result has a confidence (when the engine gives one, > 0) below 0.45, or when the mic level shows sound but nothing is recognised for more than 5 s.
  - UI: amber mic and the banner "Can't hear clearly. Move the mic closer."
  - Low-confidence finals go into the transcript as `[unclear] …` with `unclear: true` and are **not** sent to `/api/extract`.
- **High-stakes values** are set to `needsConfirm: true` with an `ask` question. Saving is blocked until they are confirmed. They are:
  - tooth numbers inferred from position words when treatment is planned on that tooth (caries, RCT, extraction, crown, or a plan item). An FDI number said directly, like "36", is confident, and so is a position-derived tooth with no planned treatment (e.g. an existing filling).
  - drug names that only matched fuzzily
  - a missing dose (gels and pastes excepted), or a small bare number before "din mein"
  - anything recorded from a line that contains a "no" or is a question
  - doses containing a sound-alike number (13/30, 14/40, 15/50, 16/60, 17/70, 18/80, 19/90)
- **Self-corrections.** For "500 mg… nahi, 625 mg", "no, 37" or "sorry, …", keep the last value and store the old one in `previous`; the UI shows it struck through.
- **Allergy conflicts.** For example, a penicillin allergy plus amoxicillin / Augmentin / Amoxyclav / Mox / ampicillin produces an alert such as "Penicillin allergy: Augmentin prescribed". `alerts` are recomputed on every response and on save, and the UI shows them as a red banner. Each alert is a pending item until the doctor says keep (stored in `alertsAcknowledged` and the notes) or remove.
- **Unknown command.** The app replies "Sorry, I didn't get that. Try pause, resume, note, change or save." After 2 unknowns in a row, the UI shows the command list.
- **No key.** A neutral header badge says "AI key not set: using built-in rules". It is not an error. If the LLM fails or times out, the server falls back to rules, `warning` is set and the UI shows a small toast.
- **No Web Speech API** (for example in Firefox): banner "Live voice needs Chrome or Edge. You can still type or run the demo."
  - A **"Type what was said"** box is always available and goes through the exact same pipeline as speech. A typed line starting with "Scribe" is a command.
- **Phones:** the page never opens the mic itself (recognition owns it, also in "Desktop site" mode) and lets go when hidden. After 3 refused starts `voice.phoneHelp` gives the reason, the UI offers the keyboard's mic, and nothing restarts without a tap (`voice.phoneBlocked`).
- **Mic permission denied:** a banner explains how to allow the mic. **Speech network error:** "Speech service unreachable. Check your internet." The transcript is kept.

## Languages
- The UI selector offers "Hinglish (Hindi + English)" (hi-IN, default), "English (India)" (en-IN) and "Tamil" (ta-IN).
- People see Hinglish (`server/src/extract/hinglish.ts`: transcript, interim text, names, notes). The rules always get the original words (`RecognizedSpeech.raw`).
- With hi-IN, Chrome returns Devanagari for Hindi words and often writes English words in Devanagari too, for example "नीचे लेफ्ट साइड का सिक्स डीप कैरीज़ है आरसीटी करना पड़ेगा". Sometimes it returns Latin script, and numbers as digits ("6").
- The rule extractor **must** handle Latin Hinglish, Devanagari Hinglish, plain English, digits and number words in both scripts.
- Tamil needs only the transcript, consent words, digits and English drug names.

## FDI dental notation
- Quadrants: 1 = upper right, 2 = upper left, 3 = lower left, 4 = lower right.
- Teeth are numbered 1 (central incisor) to 8 (wisdom tooth), so "lower left six" = **36**.
- Chart rows as seen facing the patient: top row 18…11 | 21…28, bottom row 48…41 | 31…38 (`FDI_UPPER` and `FDI_LOWER` in `shared/types.ts`).
- Status colours: healthy = white with an outline, caries = red, filled = blue, missing = grey with an ✕, rct_planned = orange, rct_done = amber, crown_planned = purple outline, crown = purple, extraction_planned = dark with a dashed outline.

## Demo script (shared by the extraction tests and the frontend demo mode — use these exact lines)
| # | Speaker | Line |
|---|---|---|
| consent | Patient | Haan, theek hai. |
| 1 | Patient | Doctor sahab, neeche left side mein teen din se bahut dard ho raha hai, thanda pani lagta hai. |
| 2 | Doctor | Accha, muh kholiye. Neeche left side ka six, deep caries hai, RCT karna padega. |
| 3 | Doctor | Upar right seven mein filling already hai, woh theek hai. |
| 4 | Doctor | Scribe, mark 46 missing. |
| 5 | Doctor | Augmentin 625, din mein do baar, paanch din. |
| 6 | Patient | Doctor, mujhe penicillin se allergy hai. |
| 7 | Doctor | Scribe, remove Augmentin. |
| 8 | Doctor | Azithral 500 mg, din mein ek baar, teen din. |
| 9 | Doctor | Hexidine mouthwash 15 ml, din mein do baar. |
| 10 | Doctor | Do hafte baad follow up. |
| 11 | Doctor | Scribe, end consultation. |
| review | Doctor | Haan *(confirms tooth 36)* |
| review | Doctor | Fifteen *(confirms 15 ml)* |
| review | Doctor | Scribe, save. |

**Expected note after line 10:**
- **Chief complaint** from line 1, for example "Pain in lower left region for 3 days; sensitivity to cold".
- **Tooth 36:** `rct_planned`, findings ["deep caries"], `needsConfirm`, ask "You said lower left six. Tooth 36?"
- **Tooth 17:** `filled`. **Tooth 46:** `missing`.
- **Plan:** [Root canal treatment on 36].
- **Prescriptions:**
  - Azithral 500 mg, once daily, 3 days
  - Hexidine mouthwash 15 ml, twice daily, `needsConfirm`, ask "Hexidine 15 ml. Fifteen or fifty?"
- **Allergies:** ["Penicillin"].
- **Alerts:** raised after line 6 (Augmentin + penicillin) and cleared after line 7.
- **Next visit:** "Follow-up in 2 weeks (<date>)".
- Line 11 then gives "Done. 2 items need your check."

**Devanagari variant of line 2** (what Chrome hi-IN may return) must give the same result:
"अच्छा मुंह खोलिए नीचे लेफ्ट साइड का सिक्स डीप कैरीज़ है आरसीटी करना पड़ेगा"

**Speakers:** lines 1 and 6 are the patient; the others are the doctor. Demo mode passes `speakerHint`, so labels are right even without inference.
