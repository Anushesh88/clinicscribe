# ClinicScribe QA checklist

Run this on the feature-freeze build (night of 29 Nov) and again on the exact commit you submit.
Each item names the rule it checks: **J1–J4** are the judges' rules and **C** sections are in `docs/CONTRACT.md`.
Mark each box, and write what actually happened in the "Got" notes when it differs.

| Rule | Meaning |
|---|---|
| J1 | `docker compose up` starts the app and shows the main screen with no env vars and no keys |
| J2 | Without keys the core flow works: Web Speech API + rule-based extractor + demo mode |
| J3 | With an LLM key, extraction uses the LLM and falls back to rules on any error or after 8 s |
| J4 | Keys are never committed, logged or echoed |

Tester: ________  Date: ________  Commit: ________  Machine/OS: ________  Browsers: Chrome ____ / Edge ____

---

## A. Fresh clone, Docker, no keys (J1, J2, J4)

Use a machine (or folder) that has never run the project, with Docker Desktop running.

- [ ] A1. `git clone <public repo URL> cs-qa && cd cs-qa`: works logged out of GitHub (repo is public).
- [ ] A2. There is no `.env` file, and none is needed: `docker compose up --build` runs with **no** env vars set. It must not fail with "env file .env not found" (an `env_file:` entry must be optional or absent).
- [ ] A3. The build finishes with no errors. Note the time to the first screen: ____ min.
- [ ] A4. Open the URL from the README (likely `http://localhost:3000`). The **main screen (Patients)** loads with no console errors (DevTools > Console).
- [ ] A5. Header badge reads **"AI key not set: using built-in rules"**, styled neutral (not red or an error).
- [ ] A6. `curl http://localhost:3000/api/health` returns `{"ok":true, ... "llm":{"keySet":false,...}}`.
- [ ] A7. Seed data: exactly **5 patients**, Indian names, ages 19–67, and **2 of them have one past visit**.
- [ ] A8. `docker compose logs` shows no stack traces and no key-like strings.
- [ ] A9. Stop with Ctrl+C, run `docker compose up` again: the app starts and the data written in A–H is either kept or reset, as the README says.
- [ ] A10. Without Docker: `npm install && npm run dev` from the repo root works (server :3000, web :5173). `npm test` and `npm run typecheck` pass.

## B. Patients screen and voice navigation (C: voice flow step 1)

- [ ] B1. Search box: typing "ram" or "RAM" filters by name, case-insensitive. The list is sorted by last visit (newest first), then by name.
- [ ] B2. Voice: "New patient, Ramesh Kumar, 42" creates the patient. App says **"Ramesh Kumar, 42. Ready."**
- [ ] B3. Voice: "Naya patient Ramesh Kumar 42 saal" gives the same result.
- [ ] B4. Voice: "Open Ramesh" opens the patient when one matches.
- [ ] B5. With two Rameshes (for example 42 and 67): the app says **"Ramesh Kumar, 42 or 67?"** and lists both.
- [ ] B6. Tapping a row opens that patient.
- [ ] B7. `curl -X POST localhost:3000/api/patients -H "Content-Type: application/json" -d '{"name":"","age":30}'` returns **400** with `{"error": ...}`.
- [ ] B8. `GET /api/patients/does-not-exist` returns **404**.

## C. Consent and dictation mode (C: steps 2 and 7)

- [ ] C1. Opening a consultation, the app says **"Please take the patient's consent to record."** The consent line is shown in **Hindi, English and Tamil**.
- [ ] C2. Each of these starts recording (try at least three): haan / yes / theek hai / sari / हाँ / சரி. The app says **"Recording started."** and `consentAt` is set (visible in the saved visit, step H).
- [ ] C3. "Nahi" / "no" / नहीं switches to **Dictation mode**. Every transcript line is `speaker: doctor`, and the saved visit has `consentAt: null` and `mode: dictation`.

## D. Demo mode, end to end, no mic (J2, C: demo script)

Run demo mode in Chrome **and** in Firefox.

- [ ] D1. Demo mode plays the 11 script lines plus the consent line in order, with correct speaker labels (lines 1 and 6 are Patient).
- [ ] D2. After line 2: tooth **36** is `rct_planned`, findings "deep caries", marked for checking, ask **"You said lower left six. Tooth 36?"**
- [ ] D3. After line 3: tooth **17** is `filled`. After line 4: tooth **46** is `missing`.
- [ ] D4. After line 6: red banner **"Penicillin allergy: Augmentin prescribed"**. After line 7: the banner is gone and Augmentin is removed.
- [ ] D5. After line 10, the note matches the contract:
  - Chief complaint, something like "Pain in lower left region for 3 days; sensitivity to cold"
  - Plan: Root canal treatment on 36
  - Azithral 500 mg, once daily, 3 days
  - Hexidine mouthwash 15 ml, twice daily, marked for checking, ask **"Hexidine 15 ml. Fifteen or fifty?"**
  - Allergies: Penicillin
  - Next visit: "Follow-up in 2 weeks (<date>)" with a sensible date
- [ ] D6. Line 11: app says **"Done. 2 items need your check."** and opens Review.
- [ ] D7. Review: "Haan" confirms 36, "Fifteen" confirms 15 ml, "Scribe, save" says **"Saved to Ramesh Kumar's record."** and opens History.
- [ ] D8. Changed items pulse once, and a small toast lists what changed for each line.

## E. Live mic, Chrome and Edge, hi-IN (J2, C: languages)

Set the language to **Hinglish (Hindi + English)**. Run each phrase in **Chrome** and again in **Edge**. Chrome's exact output varies: it may return Devanagari, Latin, or a mix, with numbers as digits. Write down what it actually returned. Use a **fresh visit for each block**, so allergy and drug lines don't interfere.

"Demo" means the line is in the contract's demo script (must pass). "Stretch" means it isn't (nice to pass, note failures for the Extraction engineer).

| # | Say (Latin) | Chrome hi-IN may return | Expected | Type | Got (Chrome / Edge) |
|---|---|---|---|---|---|
| 1 | Neeche left side ka six, deep caries hai, RCT karna padega | नीचे लेफ्ट साइड का सिक्स डीप कैरीज़ है आरसीटी करना पड़ेगा | Tooth 36 `rct_planned`, "deep caries", needs check | Demo | |
| 2 | Upar right seven mein filling already hai, woh theek hai | ऊपर राइट सेवन में फिलिंग ऑलरेडी है वो ठीक है | Tooth 17 `filled` | Demo | |
| 3 | Scribe, mark 46 missing | स्क्राइब मार्क 46 मिसिंग | Command: 46 `missing`, chime and toast, no speech | Demo | |
| 4 | Augmentin 625, din mein do baar, paanch din | ऑगमेंटिन 625 दिन में दो बार पांच दिन | Rx Augmentin 625 mg, twice daily, 5 days | Demo | |
| 5 | Doctor, mujhe penicillin se allergy hai | डॉक्टर मुझे पेनिसिलिन से एलर्जी है | Allergy Penicillin, plus a red alert if Augmentin is present | Demo | |
| 6 | Scribe, remove Augmentin | स्क्राइब रिमूव ऑगमेंटिन | Augmentin removed, alert cleared | Demo | |
| 7 | Azithral 500 mg, din mein ek baar, teen din | एज़िथ्रल 500 mg दिन में एक बार तीन दिन | Azithral 500 mg, once daily, 3 days | Demo | |
| 8 | Hexidine mouthwash 15 ml, din mein do baar | हेक्सिडीन माउथवॉश 15 ml दिन में दो बार | 15 ml, needs check: "Fifteen or fifty?" | Demo | |
| 9 | Do hafte baad follow up | दो हफ्ते बाद फॉलो अप | Next visit: follow-up in 2 weeks (date) | Demo | |
| 10 | Augmentin 500 mg, nahi, 625 mg | ऑगमेंटिन 500 mg नहीं 625 mg | Dose 625 mg, with 500 mg shown struck through (`previous`) | Stretch (contract example) | |

Also check by voice:

- [ ] E11. "Scribe, end consultation" / स्क्राइब एंड कंसल्टेशन ends the consultation and opens Review.
- [ ] E12. Review answers "Haan" / हाँ, and "Fifteen" / फिफ्टीन / 15, are understood.
- [ ] E13. "Scribe, pause" stops extraction (speech is ignored), and "Scribe, resume" restarts it. "Scribe, help" shows the command list. All three are handled locally, with no `/api/command` call (DevTools > Network).
- [ ] E14. During the consultation the app **never speaks**. Commands give only a chime and a toast.
- [ ] E15. In Review the wake word is optional: "Change 36 to 37", "Dose 625 mg", "Add follow-up after two weeks", "Read the plan" (app reads it aloud) and "Remove Augmentin" all work. Each change is highlighted for 2 s and the reply is spoken.
- [ ] E16. The app doesn't hear itself: its spoken replies never show up in the transcript.
- [ ] E17. **English (en-IN):** "Lower left six has deep caries, needs root canal" gives tooth 36, the same as phrase 1.
- [ ] E18. **Tamil (ta-IN):** a Tamil sentence shows as a Tamil transcript. Consent with "சரி" works. Digits and English drug names ("Azithral 500 mg") are picked up.

## F. Typed input (J2, C: no Web Speech API)

- [ ] F1. The **"Type what was said"** box is visible on the consultation screen in every browser.
- [ ] F2. Typing phrase 1 (Latin) gives the same result as speaking it.
- [ ] F3. Pasting the Devanagari version of phrase 1 gives the same result.
- [ ] F4. A typed line starting with "Scribe" is treated as a command (for example `Scribe, mark 46 missing`).
- [ ] F5. Typed lines show in the transcript like spoken ones.

## G. Error cases (C: error handling that must exist)

- [ ] G1. **Unclear audio, low confidence:** whisper from 2 m away, or speak over a fan or music. The mic turns **amber** with the banner **"Can't hear clearly. Move the mic closer."** The line is in the transcript as **"[unclear] …"**, the note is unchanged, and DevTools > Network shows **no** `/api/extract` call for that line.
- [ ] G2. **Unclear audio, sound but no words for more than 5 s:** hum, tap the desk, or play instrumental music near the mic. The unclear state and banner appear.
- [ ] G3. **Unsupported browser:** open the app in **Firefox**. Banner: **"Live voice needs Chrome or Edge. You can still type or run the demo."** Typed input and demo mode both work.
- [ ] G4. **Mic denied:** padlock icon > Microphone > Block, then reload. A banner explains how to allow the mic. After you allow it and reload, voice works again.
- [ ] G5. **Speech network error:** turn off Wi-Fi during a consultation and speak. Banner: **"Speech service unreachable. Check your internet."** The transcript so far is kept.
- [ ] G6. **Unknown command, first time:** "Scribe, banana". Reply **"Sorry, I didn't get that. Try pause, resume, note, change or save."** (toast in the consultation, spoken in Review).
- [ ] G7. **Unknown command, second in a row:** "Scribe, purple" right after G6. The command list appears on screen. Check that a valid command between two unknowns resets the count.
- [ ] G8. **Sound-alike numbers:** "Hexidine mouthwash 15 ml" and "Hexidine mouthwash 50 ml" are both flagged ("Fifteen or fifty?"). Try one more pair from the contract list, for example "Hexidine mouthwash 30 ml" (expect "Thirteen or thirty?"). Doses without a sound-alike number (for example "625 mg") are **not** flagged.
- [ ] G9. **Tooth confidence:** "36 mein deep caries" (number said directly) is **not** flagged. "Neeche left side ka six, deep caries" (position words with a finding to treat) **is** flagged.
- [ ] G10. **Fuzzy drug name:** type "Augmentn 625" or "Azitral 500". The drug is flagged with a confirmation question.
- [ ] G11. **Self-correction:** "Augmentin 500 mg… nahi, 625 mg", "Tooth 36… no, 37" and "sorry, …". The last value is kept and the old one is shown **struck through**.
- [ ] G12. **Allergy alert:** with a penicillin allergy, each of amoxicillin, Augmentin, Amoxyclav, Mox and ampicillin raises a red banner. Order doesn't matter: drug first then allergy, or allergy first then drug. Removing the drug clears it.
- [ ] G12a. **Allergy blocks saving:** with the alert showing, "Save" is refused. A bare "haan" gets "Please say keep, or remove." "Keep" saves and adds "Doctor kept despite alert: …" to the note; "remove" drops the drug.
- [ ] G12b. **Don't is never do:** "36 mein RCT nahi karna hai" adds no root canal, "Augmentin mat lena" adds no drug, and "penicillin se allergy hai kya?" adds no allergy until the patient answers.
- [ ] G12c. **Dose without a comma:** "Augmentin 625 din mein do baar paanch din" keeps 625 mg. "Augmentin din mein do baar" asks about the missing dose.
- [ ] G12e. **Hinglish:** with Hinglish selected, everything on screen is in English letters, never Devanagari.
- [ ] G12f. **Patient by voice:** say "Mera naam Sunita Devi hai". A form opens with the name and the app asks the age. Say "paintees", then "mobile 98765 43210", then "add". The consultation opens.
- [ ] G12g. **Unused line:** say something non-clinical in a consultation. It shows "Nothing added from this. Add to notes".
- [ ] G12d. **Phone:** on Android Chrome, start a consult and speak. There is no "can't record now as Chrome is recording" message, and no line appears twice. If the phone still refuses the mic, a yellow banner appears after 3 tries; **Speak with keyboard** plus the keyboard's mic completes the visit. Repeat with Chrome's "Desktop site" on.
- [ ] G13. **Save blocked while pending:** in Review with 2 items pending, "Save" makes the app say **"2 items still need your check."** and there is **no** `POST /api/visits` in DevTools > Network.
- [ ] G14. **Server-side block:** `POST /api/visits` with a note that still has a `needsConfirm: true` item returns **400**.
- [ ] G15. **LLM fallback** (needs J3 setup in section I): a bad key gives a small toast and `warning` in the response, extraction still works, and `engine` is `rules`.

## H. History and print

- [ ] H1. After saving, History opens with the new visit **at the top** (newest first).
- [ ] H2. The saved visit shows the chart, plan, prescriptions, allergies, next visit, the transcript, the consent time (or "Dictation mode") and the language.
- [ ] H3. `GET /api/visits/<id>` returns the same visit. Reloading the page still shows it, so it is persisted in SQLite.
- [ ] H4. Back on Patients, this patient is now first (sorted by last visit) and the visit count went up.
- [ ] H5. **Print:** use the Print button if there is one, otherwise Ctrl+P on the History screen. The printout is clean: no mic bar, toasts or buttons, the full note fits, and the tooth chart is readable in black and white. Save as PDF once and look at it.
- [ ] H6. Seeded patients with a past visit show that visit correctly.

## I. With an LLM key (J3, J4)

Do this only on a dev machine, and delete the key afterwards.

- [ ] I1. Run `OPENAI_API_KEY=... docker compose up` (or use `GEMINI_API_KEY`, or `LLM_API_KEY` + `LLM_BASE_URL` + `LLM_MODEL`). The header badge changes, `/api/health` shows `keySet: true` with provider and model, and `/api/extract` responses have `engine: "llm"`.
- [ ] I2. The demo script still gives the expected note (section D) with the LLM.
- [ ] I3. **Invalid key:** you get the rules result, a warning toast, and no crash.
- [ ] I4. **Timeout:** set `LLM_BASE_URL=http://10.255.255.1:9` (a host that never answers). Each extract falls back to rules after about **8 s**, with a warning.
- [ ] I5. **No key leaks:** `docker compose logs | grep -iE "sk-|AIza|api_key"` finds nothing, the key isn't in any API response or in the browser (DevTools > Network and Sources), and it isn't in the built JS (`grep -r "sk-" web/dist` finds nothing).

## J. Repo hygiene (J4)

- [ ] J1. `git ls-files | grep -iE "\.env$|\.db$"` finds nothing. `.env.example` has empty placeholders only.
- [ ] J2. Search the full history for secrets: `git log -p | grep -nE "sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}"` finds nothing.
- [ ] J3. No personal data: seed patients are fake, and there are no real phone numbers.

---

## Final submission checklist (deadline 30 Nov 2026, 11:59 pm)

- [ ] S1. **Repo is public.** Open it in a private/incognito window while logged out.
- [ ] S2. **README** covers what it is, `docker compose up` (no keys), the URL to open, "use Chrome or Edge for live voice", demo mode, typed input, optional LLM keys, and links to the video and the deck.
- [ ] S3. **Fresh-clone test** (section A) passed on the final commit, on a second machine if possible.
- [ ] S4. **Demo video** is 3:00 or shorter, on YouTube as **Public or Unlisted**, and plays logged out in incognito. Its link is in the README and the submission form.
- [ ] S5. **Deck PDF:** the `[GitHub link]` and `[Demo video link]` placeholders in `docs/pitch/deck.html` are replaced, the PDF is rebuilt with `bash docs/pitch/build-deck.sh`, and `docs/pitch/ClinicScribe-deck.pdf` is committed. Open the PDF and check that the text is selectable (Ctrl+F for "Launch plan" works) and that there are 11 pages.
- [ ] S6. The deck contains the 4 required sections with these exact titles: Problem and solution · Who it is for and how many · What it depends on… · Launch plan.
- [ ] S7. Every feature claimed in the deck and video was seen working in sections D–H. Remove any claim that wasn't.
- [ ] S8. **Optional live link:** if deployed, it must be **HTTPS** (browsers block the mic on plain HTTP), must work with no key, and must be in the README and the form.
- [ ] S9. CI (if configured in `.github/workflows`) is green on the final commit.
- [ ] S10. Submission form filled in and submitted **before 11:59 pm on 30 Nov**. Screenshot the confirmation.
