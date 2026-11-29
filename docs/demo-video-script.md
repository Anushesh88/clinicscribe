# ClinicScribe demo video script

**Target length: 2:50. Hard limit: 3:00** (judges' rule). Upload to YouTube as Unlisted (or Public).
Everything shown must be the real app with **no API key**. Docker isn't needed on the recording PC: run `npm run build` then `npm start` (the container starts the same server file), and show the GitHub CI run as the Docker proof. The demo lines are the exact ones in `docs/CONTRACT.md`.

## Roles

| Role | Who | Says |
|---|---|---|
| Doctor | Presenter, on the mic | Every doctor line, every "Scribe" command, the review answers, the voice-over |
| Patient | A second person sitting next to the presenter, same mic | Consent, line 1, line 6 |

No second person? Use the backup take below: run the consultation through **demo mode** and add the on-screen caption "Demo mode: scripted lines through the same pipeline". Never present demo mode as live speech.

## Shot list

Times are cumulative. "App says" is the app's own text-to-speech, so it must be audible in the recording. Captions are English subtitles added in the editor (judges may watch muted, and most lines are Hinglish).

| Time | On screen | Audio | Caption / what must be visible |
|---|---|---|---|
| **0:00–0:15** HOOK | Title card: "ClinicScribe: speak the consultation, get the record." Then a slow push in on the empty Patients screen. | **Voice-over:** "A dentist in a small Indian clinic sees dozens of patients a day, usually alone. Gloved hands can't type, so notes end up on paper, or typed after hours. ClinicScribe listens to the consultation, in Hinglish, and writes the record." | Title card text. |
| **0:15–0:27** Open patient | Patients screen. Hover over the header badge "AI key not set: using built-in rules", then the language selector showing "Hinglish (Hindi + English)". Click the mic. | **Doctor:** "Naya patient Ramesh Kumar 42 saal." **App says:** "Ramesh Kumar, 42. Ready." | Caption: "No API key. Built-in Hinglish rules." The new patient appears. |
| **0:27–0:37** Consent | Consent screen with the consent line in Hindi, English and Tamil. | **App says:** "Please take the patient's consent to record." **Patient:** "Haan, theek hai." **App says:** "Recording started." | Caption: "Consent is logged before recording." |
| **0:37–0:45** Line 1 | Consultation screen: transcript on one side, tooth chart and note on the other. | **Patient:** "Doctor sahab, neeche left side mein teen din se bahut dard ho raha hai, thanda pani lagta hai." | Transcript line labelled Patient. Chief complaint fills and pulses. Caption: "Pain lower left for 3 days, sensitive to cold." |
| **0:45–0:53** Line 2 | Zoom in on the tooth chart (editor zoom, or browser already at 125%). | **Doctor:** "Accha, muh kholiye. Neeche left side ka six, deep caries hai, RCT karna padega." | Tooth **36** turns orange with a "?" and pulses; toast lists the change; plan shows root canal on 36. Caption: "'Lower left six' = tooth 36. Flagged for the doctor to confirm." |
| **0:53–0:59** Line 3 | Chart. | **Doctor:** "Upar right seven mein filling already hai, woh theek hai." | Tooth **17** turns blue (filled). |
| **0:59–1:05** Line 4 | Chart. | **Doctor:** "Scribe, mark 46 missing." | Chime (no speech) and a toast. Tooth **46** turns grey with an ✕. Caption: "'Scribe' = command. Feedback is a chime, never speech." |
| **1:05–1:12** Line 5 | Prescriptions panel. | **Doctor:** "Augmentin 625, din mein do baar, paanch din." | Augmentin 625 mg, twice daily, 5 days appears. |
| **1:12–1:20** Line 6 | Whole screen, hold 2 s on the red banner. | **Patient:** "Doctor, mujhe penicillin se allergy hai." | Allergy "Penicillin" added. **Red banner:** "Penicillin allergy: Augmentin prescribed". Caption: "Allergy clash caught live." |
| **1:20–1:26** Line 7 | Prescriptions + banner. | **Doctor:** "Scribe, remove Augmentin." | Chime. Augmentin row disappears and the red banner clears. |
| **1:26–1:33** Line 8 | Prescriptions. | **Doctor:** "Azithral 500 mg, din mein ek baar, teen din." | Azithral 500 mg, once daily, 3 days. |
| **1:33–1:39** Line 9 | Prescriptions. | **Doctor:** "Hexidine mouthwash 15 ml, din mein do baar." | Hexidine 15 ml shown yellow with "?". Caption: "15 or 50? Sound-alike dose flagged." |
| **1:39–1:45** Line 10 | Note. | **Doctor:** "Do hafte baad follow up." | Next visit: "Follow-up in 2 weeks (date)". |
| **1:45–1:52** End | Review screen opens. | **Doctor:** "Scribe, end consultation." **App says:** "Done. 2 items need your check." | The two pending items listed. |
| **1:52–2:00** Review 1 | Tooth 36 highlighted. | **App says:** "You said lower left six. Tooth 36?" **Doctor:** "Haan." | 36 confirmed (the "?" goes away, 2 s highlight). |
| **2:00–2:05** Save blocked *(cut this shot if over time)* | Review. | **Doctor:** "Save." **App says:** "1 item still needs your check." | Caption: "Flagged items can't be saved unanswered." |
| **2:05–2:13** Review 2 | Hexidine highlighted. | **App says:** "Hexidine 15 ml. Fifteen or fifty?" **Doctor:** "Fifteen." | Hexidine 15 ml confirmed. |
| **2:13–2:25** Save + history | History screen. | **Doctor:** "Scribe, save." **App says:** "Saved to Ramesh Kumar's record." | Patient history with today's visit at the top: chart, plan, prescriptions, consent time. Scroll once. If a print view exists, flash it for 1 s. |
| **2:25–2:40** No key, no Chrome | Quick cut: the latest green run of the GitHub **CI** workflow, zoomed in on the green tick beside the job **docker compose up (no keys)** (2 s), then the app in Firefox with the banner "Live voice needs Chrome or Edge. You can still type or run the demo." Type into "Type what was said": `Neeche left side ka six, deep caries hai, RCT karna padega` and press Enter. | **Voice-over:** "No Chrome, no mic, no API key? It still works. Typed lines go through the same pipeline, and the built-in Hinglish rules need no AI at all. Add an OpenAI or Gemini key and extraction upgrades automatically." | Tooth 36 fills from the typed line. Header badge still says "AI key not set: using built-in rules". Caption on the CI shot: "Every push: started by docker compose up, no keys (GitHub CI)". |
| **2:40–2:52** Close | Deck slide 3 or 10, or the app's history screen. | **Voice-over:** "India has nearly three lakh registered dentists, and many work without an assistant. Next: a free three-month pilot in thirty clinics, measuring documentation time. ClinicScribe: speak the consultation, get the record." | End card: "Code: github.com/Anushesh88/clinicscribe". |
| 2:52–3:00 | Buffer. Do not fill. | | |

Running total with the optional save-blocked shot: about 2:52. If a take runs long, cut in this order: the save-blocked shot (5 s), line 3 (6 s), then shorten the hook to its last sentence.

## Cue card for the presenter (print this)

1. "Naya patient Ramesh Kumar 42 saal."
2. *(Patient)* "Haan, theek hai."
3. *(Patient)* "Doctor sahab, neeche left side mein teen din se bahut dard ho raha hai, thanda pani lagta hai."
4. "Accha, muh kholiye. Neeche left side ka six, deep caries hai, RCT karna padega."
5. "Upar right seven mein filling already hai, woh theek hai."
6. "Scribe, mark 46 missing."
7. "Augmentin 625, din mein do baar, paanch din."
8. *(Patient)* "Doctor, mujhe penicillin se allergy hai."
9. "Scribe, remove Augmentin."
10. "Azithral 500 mg, din mein ek baar, teen din."
11. "Hexidine mouthwash 15 ml, din mein do baar."
12. "Do hafte baad follow up."
13. "Scribe, end consultation."
14. *(after "Tooth 36?")* "Haan."
15. *(optional)* "Save."
16. *(after "Fifteen or fifty?")* "Fifteen."
17. "Scribe, save."

Speak at a steady pace and pause after each line until the toast appears. Don't talk over the app.

## Backup take (demo mode)

Record one complete run in demo mode before the live take. If live recognition misfires on the day, use demo-mode footage for the consultation section (0:37–1:52) with the caption "Demo mode: scripted lines through the same pipeline", and keep the live voice parts (open patient, consent, review, save) from the live take.

## Recording tips

**Before recording**
- Use **Chrome or Edge** (latest), in a clean profile (Guest or a new profile) with no extensions and the bookmarks bar hidden (Ctrl+Shift+B).
- In the `clinicscribe` folder run `npm run build`, then `npm start`, and open **http://localhost:3000**. The live link also works. The mic only works on `localhost` or HTTPS, never on a plain-HTTP LAN IP.
- **Mic permission:** allow it once before recording (padlock icon in the address bar, then Microphone, then Allow), so the prompt doesn't appear in the video.
- Set the language selector to **Hinglish (Hindi + English)**.
- **Reset the data** so rehearsal patients and visits don't show: stop the server, delete the `clinicscribe/data` folder and start it again (on the live link, tap **Clear demo data**). The sample list always has a "Ramesh Kumar, 42", so "Naya patient Ramesh Kumar 42 saal" adds a second one. Say "Open Ramesh" to use the existing record, or use a different name.
- **CI shot:** open https://github.com/Anushesh88/clinicscribe/actions/workflows/ci.yml in a logged-out window, click the latest green run, and check that both jobs are green. Record it as a still of 2 seconds.
- Screen at **1920x1080**, browser zoom **110–125%** so the tooth chart, toasts and banners read on a phone. Check one test frame at 720p.
- **Quiet room:** fan and AC off, door closed, phone silent. A headset or USB mic 15–20 cm from the mouth beats the laptop mic. Check the level in Windows Settings > System > Sound > Input.
- Turn on **Do not disturb** (Windows notifications off). Close Teams, WhatsApp, mail.
- **The app talks.** Its voice must be in the recording, so capture system (desktop) audio as well as the mic. Use speakers at moderate volume or headphones plus desktop-audio capture. The app pauses listening while it speaks.
- Rehearse 2–3 times with a stopwatch.

**OBS Studio (recommended)**
- Sources: *Window Capture* (the browser) or *Display Capture*, plus *Desktop Audio* and *Mic/Aux*. Check both meters move.
- Settings > Video: base and output 1920x1080, 30 fps. Settings > Output: recording format MP4 (or MKV, then File > Remux Recordings).
- Start Recording, do the take, Stop Recording. Files go to your Videos folder.

**Windows Game Bar (no install)**
- **Win+Alt+R** starts and stops recording of the active window. **Win+Alt+M** toggles the mic. **Win+G** opens the overlay to check audio settings.
- It records one app window only, so the Firefox and GitHub shots need separate clips. Clips are saved in Videos\Captures.

**Editing in Clipchamp (built into Windows 11)**
- Import the clips, trim dead air and false starts. **Don't cut between a spoken line and its result**: judges need to see it is live.
- Add the English captions from the shot list (Text > simple caption style), the title card and the end card with the GitHub link.
- Check the timeline length is **under 3:00** (aim for 2:50), then export at **1080p**.
- No copyrighted music. Silence or YouTube Audio Library only.

## Upload steps (YouTube)

1. Go to studio.youtube.com, then **Create > Upload videos**, and pick the MP4.
2. **Title:** "ClinicScribe: voice-first scribe for Indian dental clinics (hackathon demo)".
3. **Description:** two sentences on what it does, then "Code: github.com/Anushesh88/clinicscribe" and "Runs with `docker compose up`, no API keys needed."
4. **Audience:** "No, it's not made for kids".
5. Skip video elements. Wait for the Checks step to finish.
6. **Visibility: Unlisted** (or Public if the rules ask for it), then **Save**.
7. Wait for HD processing to finish. Open the link in a private/incognito window: it must play while logged out and show a length of 3:00 or less.
8. Paste the link into the README, into the submission form, and into `docs/pitch/deck.html` in place of `[Demo video link]`. Do the same for `[GitHub link]`. Then rebuild the PDF with `bash docs/pitch/build-deck.sh`.
