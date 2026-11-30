# ClinicScribe

**A voice-first scribe for Indian dental clinics.** The doctor and patient talk normally, in Hindi, English or Hinglish, and ClinicScribe fills in an FDI tooth chart and a structured note as they speak. The doctor checks it by voice and saves it to the patient's history, without typing.

**Hackathon theme:** Healthcare access

> In a busy Indian dental clinic, records are often written by hand after the patient leaves, or not written at all. ClinicScribe turns the consultation that is already happening into a clean record: chief complaint, tooth chart, treatment plan, prescriptions, allergies and next visit. Anything risky, like a guessed tooth number or a dose that sounds like another number, is held for the doctor to confirm before it can be saved.

---

**Demo video (2:49):** https://youtu.be/pmt4Gw3Mj84. Real app and live speech recognition; the voices are computer-generated.

**Live demo (no install, no key):** https://anushesh88.github.io/clinicscribe/. Use Chrome or Edge for live voice. It runs in your browser with the built-in rules, and notes stay on your device. Please don't enter real patient details.

## Quick start (one command, no keys)

You need [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
git clone https://github.com/Anushesh88/clinicscribe.git
cd clinicscribe
docker compose up --build
```

Then open **http://localhost:3000**.

- **No environment variables, accounts or API keys are needed.** Without a key, ClinicScribe uses its built-in rule-based extractor, and the header shows a neutral badge: "AI key not set: using built-in rules".
- The first start seeds **5 fictional patients**, 2 of them with a saved past visit.
- Data is kept in the Docker volume `clinicscribe-data`, so it survives restarts. `docker compose down -v` deletes it, and the next start seeds fresh demo data.
- Port 3000 already in use? Change the mapping in `docker-compose.yml` to, for example, `"3001:3000"` and open http://localhost:3001.

### Three ways to try it

| Way | What to do |
|---|---|
| **Live voice** | Use **Chrome or Edge** and allow the microphone when asked. Pick the language (default "Hinglish (Hindi + English)"), open a patient and speak. |
| **Demo consultation** | Click **Run demo consultation**. It plays the scripted Hinglish consultation below through the same pipeline, so it needs no mic and works in any browser. |
| **Type what was said** | The **Type what was said** box is always there. Typed lines go through exactly the same pipeline as speech, and a line that starts with "Scribe" is a command. |

### Optional: AI extraction

AI is an optional extra. Set **one** provider and extraction uses an LLM. If the call fails or takes longer than 8 seconds, ClinicScribe falls back to the built-in rules and shows a small notice.

| Provider | Variables |
|---|---|
| OpenAI | `OPENAI_API_KEY` (optional `OPENAI_MODEL`) |
| Google Gemini | `GEMINI_API_KEY` (optional `GEMINI_MODEL`) |
| Any OpenAI-compatible API | `LLM_API_KEY` + `LLM_BASE_URL` + `LLM_MODEL` |

```bash
cp .env.example .env     # then fill in one provider
docker compose up --build
```

Docker Compose reads `.env` automatically, and the dev server loads it too. You can also pass a key inline: `OPENAI_API_KEY=... docker compose up`. `.env` is git-ignored and Docker-ignored, and keys are never logged. `/api/health` only reports *whether* a key is set.

---

## The voice flow

1. **Patients screen.** Say "New patient, Ramesh Kumar, 42" (or "Naya patient Ramesh Kumar 42 saal"), say "Open Ramesh", or tap a row. The app replies "Ramesh Kumar, 42. Ready." If several patients match, it asks, for example "Ramesh Kumar, 42 or 67?"
2. **Consent.** The app asks the doctor to take the patient's consent and shows a consent line in Hindi, English and Tamil. "Haan / yes / theek hai / sari / हाँ / சரி" starts recording and logs the consent time. "Nahi / no / नहीं" switches to **Dictation mode**, where only the doctor dictates.
3. **Listening.** The app stays silent during the consultation. Each finished sentence updates the note live: changed items pulse once and a small toast lists what changed.
4. **Commands** start with the wake word **"Scribe"** (common mis-hearings like "स्क्राइब" also work). Feedback is a chime and a toast, never speech.
5. **End.** "Scribe, end consultation". The app says "Done. N items need your check." and opens Review.
6. **Review.** The app reads out each item that needs checking, for example "You said lower left six. Tooth 36?" Answer "haan", "nahi, 37" or "fifteen", or give any free command. The wake word is optional here.
7. **Save.** "Scribe, save" writes the visit to the patient's history. It is refused while anything still needs checking.

### Commands

| When | Examples | Handled by |
|---|---|---|
| Consultation | "Scribe, pause" / "resume" / "end consultation" / "help" | Browser |
| Consultation | "Scribe, mark 46 missing", "Scribe, note: allergic to penicillin", "Scribe, remove Augmentin" | Server (`/api/command`) |
| Review | "Haan" / "Yes" (confirm), "Nahi" (reject), "Nahi, 37" / "Fifteen" (correct) | Server, with the item in focus |
| Review | "Change 36 to 37", "Dose 625 mg", "Add follow-up after two weeks", "Read the plan", "Remove Augmentin", "Save" | Server / browser |

An unrecognised command gets "Sorry, I didn't get that. Try pause, resume, note, change or save." After two in a row, the command list is shown.

### Demo script

The **Run demo consultation** button and the extractor tests use these lines:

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

The result: tooth 36 has a root canal planned (held for checking, because "lower left six" was inferred from position words), 17 is filled and 46 is missing. The prescriptions are Azithral and Hexidine, with "15 ml" held because it sounds like 50. A penicillin-allergy alert is raised after line 6 and cleared after line 7, and the next visit is a follow-up in 2 weeks.

---

## How errors are handled

| Situation | What happens |
|---|---|
| **Unclear audio** | Low-confidence speech, or sound with nothing recognised for 5 s, turns the mic amber and shows "Can't hear clearly. Move the mic closer." Low-confidence lines go into the transcript as `[unclear]` and are never turned into note items. |
| **High-stakes values** | Tooth numbers inferred from position words ("lower left six" → 36), (when treatment is planned on them), drug names that only matched fuzzily, missing doses, and doses with a sound-alike number (13/30, 14/40 … 19/90) are marked for checking, with a question. **The server refuses to save a visit while any of these remain.** |
| **"Don't" and questions** | "36 mein RCT nahi karna" is not planned, "Augmentin mat lena" is not prescribed, and "allergy hai kya?" is not recorded as an allergy. Anything else in such a line must be confirmed. Cancelling something said earlier is asked: "Keep it in the plan?" |
| **Hindi script** | Chrome writes Hindi speech in Devanagari, even English words. People see readable Hinglish ("Neeche left side ka six deep caries hai"); the rules read the original words. |
| **Speech that is not a command** (patients screen) | Name, age and mobile number fill a new-patient form, the app asks for what is missing, and "add" saves it. A name already on the list offers **Open** or **Add as new**. |
| **A line that adds nothing to the note** | It stays in the transcript with an **Add to notes** button. |
| **Medical history** | Sugar, BP, thyroid, asthma, heart problem, pregnancy, fever, blood thinners and tobacco go into the notes. Denials and questions do not. |
| **Self-corrections** | "500 mg… nahi, 625 mg" or "no, 37" keeps the new value and shows the old one struck through. |
| **Allergy conflicts** | A penicillin allergy plus amoxicillin, Augmentin, Amoxyclav, Mox or ampicillin raises a red alert such as "Penicillin allergy: Augmentin prescribed". Alerts are recomputed on every update and again on save. **A visit cannot be saved until the doctor says keep (written into the note) or remove.** |
| **No AI key** | Not an error. A neutral badge says the built-in rules are in use. |
| **AI fails or is slow** | After an error, or after 8 s, the server falls back to the rules and the UI shows a small toast. |
| **Browser without Web Speech API** (for example Firefox) | Banner: "Live voice needs Chrome or Edge. You can still type or run the demo." |
| **Mic permission denied / speech service unreachable** | A banner explains how to allow the mic, or to check the internet connection. The transcript is kept. |
| **Phone refuses the mic** (for example "can't record now as Chrome is recording") | On phones the page never opens the mic itself. If the phone's speech service still fails, the app stops after 3 tries and offers **Speak with keyboard**: the same voice flow through the keyboard's own mic. A mic report without any spoken words can be copied. |
| **Bad API input / server error** | The API validates every body and answers `400 {"error": "..."}`. Unknown records return `404`, and unexpected failures return `500 {"error": "..."}` without exposing internals. |

---

## Architecture

```
 Browser (React 18 + Vite)                               Server (Node 24 + Express 4)
 +--------------------------------+                      +----------------------------------+
 | Mic -> Web Speech API          |  POST /api/extract   | validate body                    |
 |   (hi-IN / en-IN / ta-IN)      | -------------------> | extractor:                       |
 | wake word "Scribe" -> command  |   text + note        |   LLM (only if a key is set,     |
 | type box / demo mode           |                      |        8 s timeout)              |
 |                                | <------------------- |   rules (default and fallback)   |
 | tooth chart + note + toasts    |   note + changes     | recompute allergy alerts         |
 |                                |  POST /api/command   |                                  |
 | Review: confirm by voice       |                      |                                  |
 |                                |  POST /api/visits    | confirmation gate (400 if any    |
 |                                | -------------------> |   item still needs checking)     |
 +--------------------------------+                      |        |                         |
                                                         |        v                         |
                                                         | SQLite (node:sqlite, built in)   |
                                                         |   /app/data/clinicscribe.db      |
                                                         +----------------------------------+
```

- **No audio reaches the ClinicScribe server.** The browser's speech engine turns speech into text, and only the text is sent.
- The server is TypeScript run directly by Node 24 (type stripping), so there is no server build step. In production it also serves the built web app from `web/dist`.
- `shared/types.ts` is the single contract for the note, the API and the confirmation rules (`pendingConfirmations`), used by both the browser and the server.

### API

| Method and path | Purpose |
|---|---|
| `GET /api/health` | `{ ok, version, llm: { keySet, provider, model } }` |
| `GET /api/patients?q=` | Search patients by name (case-insensitive), newest visit first, with `lastVisitAt` and `visitCount` |
| `POST /api/patients` | Create a patient `{ name, age, phone? }` |
| `GET /api/patients/:id` | Patient and their visits, newest first |
| `POST /api/visits` | Save a reviewed visit (400 while items still need checking) |
| `GET /api/visits/:id` | One saved visit |
| `POST /api/extract` | One spoken segment plus the current note, returns the updated note and the changes |
| `POST /api/command` | A command (wake word removed) plus the note, returns the action, note and reply |

Full request and response types are in [`shared/types.ts`](shared/types.ts), and the product contract is in [`docs/CONTRACT.md`](docs/CONTRACT.md).

---

## Project structure

```
clinicscribe/
├── Dockerfile, docker-compose.yml   one-command start (port 3000, data volume)
├── .env.example                     optional AI keys (all empty by default)
├── shared/types.ts                  shared contract: note, API types, confirmation rules
├── server/
│   ├── src/index.ts                 entry: optional .env, opens the DB, listens on $PORT
│   ├── src/db.ts                    SQLite schema and demo seed data
│   ├── src/routes/                  REST API, validation, static web app, error handling
│   ├── src/extract/                 rule-based extractor and optional LLM
│   └── test/                        node:test suites
├── web/
│   ├── src/voice/                   Web Speech API, wake word, unclear-audio detection
│   ├── src/components/              tooth chart, note panel, transcript, mic, toasts
│   └── src/api.ts                   typed API client
├── docs/                            contract, QA checklist, demo video script, pitch
└── .github/workflows/ci.yml         typecheck, tests, build, and a no-keys docker compose check
```

---

## Local development (without Docker)

You need Node.js 22.18 or newer (Node 24 recommended).

```bash
npm install
npm run dev
```

Open **http://localhost:5173** (the Vite dev server). It proxies `/api` to the server on http://localhost:3000. Local data goes to `./data/clinicscribe.db`. Delete that folder to re-seed.

| Command | What it does |
|---|---|
| `npm run dev` | Server (:3000, restarts on change) and web (:5173) together |
| `npm test` | Server test suite (`node:test`) |
| `npm run typecheck` | TypeScript checks for server and web |
| `npm run build` | Builds the web app into `web/dist` |
| `npm start` | Runs the server only. It serves `web/dist` if it has been built |

Server settings: `PORT` (default 3000) and `DATA_DIR` (default `<repo>/data`).

CI (`.github/workflows/ci.yml`) runs the typecheck, tests and build, then runs `docker compose up -d --build` with no secrets. It waits for `/api/health`, checks that the main screen is served, and runs an API smoke test.

---

## Privacy and safety

- **Consent first.** A conversation is recorded only after the patient agrees, and the consent time (`consentAt`) is saved with the visit. If the patient declines, the doctor uses Dictation mode.
- **No audio is stored.** ClinicScribe never records audio. Speech recognition is done by the browser (in Chrome and Edge, the browser's own speech service processes the audio), and only text reaches the ClinicScribe server.
- **Data stays on the clinic's machine.** Patients and visits are stored in a local SQLite file, in the Docker volume or `./data`.
- **AI is opt-in.** Without a key, nothing is sent to any AI provider. With a key, only the spoken line, a few recent lines and the current note are sent for extraction. The patient's name and record are not sent.
- **Keys are never committed or logged.** `.env` is git-ignored and Docker-ignored, and server logs contain only the method, path (no query string), status and duration: no request bodies, no keys.
- **The doctor stays in charge.** High-stakes values must be confirmed before saving, and allergy conflicts are flagged. ClinicScribe is a documentation aid, not a diagnostic tool.
- All seed data is fictional.

---

## Limitations and roadmap

**Current limitations**

- Live voice needs Chrome or Edge with an internet connection (Web Speech API). Other browsers can use the type box or the demo.
- Speaker labels (doctor or patient) are inferred from the text, so they can be wrong in a real conversation. Demo and dictation modes pass the known speaker.
- Tamil (ta-IN) supports the transcript, consent words, digits and English drug names. It does not extract Tamil clinical phrases.
- Single clinic, single machine: there are no logins or user accounts, and the full app is meant to run locally. The live demo runs entirely in the visitor's browser and is not for real patient details.
- The rules handle common negations and questions, not every possible sentence, and a clearly heard but wrong value is not flagged. The doctor must still read the note before saving.
- On phones the speech service owns the microphone, so there is no level meter or "sound but no words" warning, and there is a short gap between sentences. Some phones refuse live voice altogether; the keyboard's mic is the fallback there.
- Only a dental template exists.

**Roadmap (not built yet)**

- **More specialties:** a psychiatry template (mental status exam, risk assessment), then general OPD.
- **Speaker separation:** real diarization instead of text-based guessing.
- **Better Indian-language speech recognition:** server-side Sarvam AI or Whisper speech-to-text, which also removes the Chrome/Edge requirement.
- **Offline mode:** on-device speech recognition and an installable PWA for clinics with poor connectivity.
- Multi-doctor accounts with logins.

---

Built for the hackathon (submission deadline 30 Nov 2026).
