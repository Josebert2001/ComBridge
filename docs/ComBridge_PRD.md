# ComBridge — Product Requirements Document (PRD)

Oct 24, 2026 · Sunday Robert

## 1. Overview

ComBridge is a web app that turns Nigerian Sign Language (NSL) into text and speech, turns speech into text, and lets the user read the result aloud, print it, or share it as a PDF. Version 1 targets the AKTW 2026 pitch and first real users, and its main job is to win funding for a multi-signer NSL dataset.

**Problem.** People who are deaf, non-speaking, or unable to write or type easily struggle to communicate with others and to produce written messages without help. The ComBridge proposal names five problems:

1. Sign language users cannot communicate with people who do not sign, and interpreters are not always available.
2. Non-speaking people need an alternative to speech.
3. People with limited hand mobility struggle to write or type.
4. People who can speak but struggle to write need spoken words turned into written text, on paper too.
5. Existing tools are fragmented: sign recognition, speech-to-text, speech output and printing are separate products.

**Vision.** One accessible app where anyone can sign or speak and get approved text they can hear, print or share.

**Current status.** A working prototype exists: an in-browser sign model (transformer, 75.3% on unseen ASL signers), Teach mode, sentence builder and speech-to-text. The landing page, voice recorder flow, uploads and printing are not built yet. Accuracy on real Nigerian signers has not been measured.

## 2. Goals, non-goals and success metrics

Version 1 succeeds if it runs a reliable live demo at the pitch and gives first users a complete sign/voice → text → speak/print workflow.

**Goals**

1. Win AKTW 2026 funding for a multi-signer NSL dataset.
2. Ship one public URL where anyone can use voice-to-text and sign-to-text with no login.
3. Give every result an approval step before it is spoken, printed or shared.
4. Collect consent-based NSL landmark data from signers through Teach & Contribute.

**Non-goals for v1**

- Pen-plotter and G-code writing (moved to future work).
- Continuous, sentence-level sign translation.
- Languages other than English for text and speech.
- User accounts, cloud history or a backend database.

**Success metrics**

| Area | Metric | v1 target |
| --- | --- | --- |
| Sign recognition | Macro F1 on signers held out from training | Report actual value; ≥ 0.85 after the NSL data drive (proposal target) |
| Sign vocabulary | Supported signs | 20 health words + any taught words |
| Speech-to-text | Word error rate on Nigerian-accented English | Measured and reported |
| Latency | Sign result after recording ends | ≤ 1 s on a mid-range laptop |
| Latency | Uploaded file processing | Reported separately from live |
| Workflow | Sign or voice → approved text → print/PDF | Works end to end on Chrome desktop and Android |
| Usability | Test sessions with Deaf and hearing users | ≥ 5 sessions with findings logged |
| Pitch | Live demo | 5 strong signs + one Teach-mode sign shown live |

## 3. Target users

Five user groups share one app; each needs a different entry point but the same text output.

| User | Need | Main path |
| --- | --- | --- |
| Deaf NSL signer | Be understood by non-signers (clinic, school, office) | Sign Converter → text → Read aloud / Print |
| Hearing person talking to a signer | Make their reply readable | Voice Recorder → text shown on screen |
| Non-speaking person | An alternative to speech | Sign Converter or typed edit → Read aloud |
| Person with limited hand mobility | Produce written text without writing or typing | Voice Recorder → Print / PDF |
| Signer or helper contributing data | Teach signs and grow the NSL dataset | Teach & Contribute page |

**Primary setting for v1:** health and everyday needs, using a 20-word vocabulary (help, no, yes, stop, thank you, toilet, water, hospital, medicine, emergency, fever, nurse, hurt, headache, sick, dizzy, vomit, okay, good morning, how are you).

**Devices:** Android phones and laptops in Nigeria, often on limited mobile data.

## 4. User journeys

![User journeys: two input paths end in one approved text](images/user-journeys.png)

Both paths end in the same editable, approved text; Teach & Contribute sits outside the main flow and feeds taught signs back into the Sign Converter.

1. **Voice:** Landing → Voice Recorder → Start → Stop (or upload audio) → transcript in the text field → edit → Approve → Read aloud / Print / PDF / Share.
2. **Sign:** Landing → Sign Converter → allow camera → sign words (button or Continuous) → correct or reject each word → Finish → words + sentence in the text field → Approve → outputs.
3. **Teach:** footer or “Wrong word? Teach it” → type a word → 5 examples → saved and checked first next time.

## 5. Functional requirements

Must = required for the pitch build; Should = v1 if time allows; Could = later.

| ID | Requirement | Priority |
| --- | --- | --- |
| **Landing** | | |
| FR-01 | Landing page shows the ComBridge logo, tagline “Bridging Communication Gaps” and a short introduction | Must |
| FR-02 | Two clear choices: Voice Recorder and Sign Language Converter | Must |
| FR-03 | Camera and microphone start only after the user picks a path and grants permission | Must |
| FR-04 | Footer links to Teach & Contribute, Settings & About, and a privacy note | Should |
| **Voice Recorder** | | |
| FR-10 | Start and Stop recording with a visible recording indicator and live caption where supported | Must |
| FR-11 | On Stop, the transcript appears in the shared editable text field | Must |
| FR-12 | Upload an audio file; check format and length (max 5 minutes) before transcribing | Should |
| FR-13 | Transcribe uploads on the device (in-browser Whisper), with a one-time download warning | Should |
| FR-14 | Fall back to in-browser Whisper when the browser has no speech recognition | Should |
| **Sign Converter** | | |
| FR-20 | Live webcam view with body and hand tracking drawn on it | Must |
| FR-21 | Sign one word per countdown, or Continuous mode (raise hands to sign, lower between words) | Must |
| FR-22 | Show each recognised word with its confidence; show “Didn’t recognise that” below the threshold | Must |
| FR-23 | Let the user correct a word from its top 3 guesses, or reject it | Must |
| FR-24 | Finish puts both the raw words and a natural sentence into the editable text field | Must |
| FR-25 | Upload a sign video and run it through the same pipeline | Should |
| FR-26 | Vocabulary choice: 20 health words, all 212 NSL words, or taught words only | Should |
| **Output (shared)** | | |
| FR-30 | Editable text field with an explicit Approve step before speaking, printing or sharing | Must |
| FR-31 | Read aloud (replayable); auto-speak on approval is a user setting | Must |
| FR-32 | Print through the device’s print dialog (USB or Wi-Fi printer, or Save as PDF), with a clean print layout | Must |
| FR-33 | Download PDF with logo, date, time, source (voice or sign) and the text | Must |
| FR-34 | Share the PDF or text through the phone’s share sheet (WhatsApp, email, Drive) | Should |
| FR-35 | Copy text, download .txt, Start again | Should |
| FR-36 | Recent results kept only in this browser, with a Clear button | Could |
| **Teach & Contribute** | | |
| FR-40 | Teach any word with 5 recorded examples; taught signs are checked first | Must |
| FR-41 | Export and import taught examples as a file | Must |
| FR-42 | Contribute mode: consent form, signer ID, guided 20 words × 5 takes, saves landmark sequences only (no video) | Should |
| FR-43 | Contribution records hold: signer/session ID, sign label, meaning, language, recording conditions, notes, consent status | Should |
| FR-44 | Delete my contributions | Should |
| **Settings & About** | | |
| FR-50 | Show model version, supported signs, test results and limits | Should |
| FR-51 | Adjust confidence threshold, recording length and auto-speak | Should |

## 6. Non-functional requirements

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-01 | Privacy | Video never leaves the device; only landmark points are processed |
| NFR-02 | Privacy | Audio is kept only if the user saves it; live speech recognition states when audio goes to the browser vendor, and uses on-device mode where available |
| NFR-03 | Consent | No contribution is saved without a signed consent step; contributors can delete their data |
| NFR-04 | Honesty | Uncertain results are shown as uncertain; nothing is spoken or printed before approval |
| NFR-05 | Accessibility | Large touch targets (≥ 48 px), keyboard shortcuts (Space = sign, Enter = approve), high contrast, screen-reader labels, minimal hand use |
| NFR-06 | Compatibility | Full features on Chrome and Edge (desktop and Android); voice via Whisper fallback on other browsers |
| NFR-07 | Performance | Tracking ≥ 15 fps on a mid-range Android phone; sign result ≤ 1 s after recording ends |
| NFR-08 | Data use | First load ≤ 15 MB (models cached after); Whisper downloads only when the user chooses audio upload |
| NFR-09 | Availability | Static site + one optional serverless function; works without the sentence service (offline phrasebook) |
| NFR-10 | Security | HTTPS only; API keys only on the server; inputs to the sentence service validated and length-limited |
| NFR-11 | Licences | Only datasets and libraries that allow commercial use (Google ISLR CC BY 4.0, NSL-212 CC0, MediaPipe Apache 2.0, onnxruntime-web MIT) |

## 7. Model status and data strategy

The model handles new signers well for signs it has seen from many people, but no multi-signer NSL data exists, so real NSL accuracy is unknown. Funding the NSL dataset is the core ask.

| Test | Result | What it shows |
| --- | --- | --- |
| ASL, 250 signs, 3 signers never seen | 75.3% | Real cross-signer ability |
| 50 NSL words also in ASL, signers never seen | about 89% | Good for these words only |
| NSL test split | 100% | Not meaningful: test clips duplicate training clips |
| Real Nigerian signers | Not measured | No multi-signer NSL data yet |

Of the 20 health words, 5 (yes, no, thank you, water, sick) have multi-signer support; the other 15 rely on one NSL recording each and need Teach mode or new data.

**Data drive plan**

1. Partner with a Deaf school or NSL association in Akwa Ibom and an NSL interpreter to validate signs.
2. Record at least 10 signers × 20 health words × 5 takes (1,000 clips) through Contribute mode, varying lighting, distance, device and handedness.
3. Hold out whole signers for testing; report accuracy, precision, recall and macro F1 per word.
4. Retrain and target macro F1 ≥ 0.85; then grow to 50 and 100 words.
5. Collect real negatives (idle hands, transitions) and add a no-sign class.

## 8. Changes from the original proposal

Three decisions depart from the ComBridge project report; each keeps the aim but makes v1 shippable and fundable.

| Item | Proposal | v1 decision | Reason |
| --- | --- | --- | --- |
| Physical writing | Text → G-code → pen plotter | Normal printer via the device print dialog, plus PDF and share | The plotter is a project of its own; printing still serves users who cannot write |
| Platform | Python + Streamlit | Browser app (HTML/JS), deployed on Vercel | One public URL, works on phones, video stays on the device |
| Sign model | LSTM/GRU baseline, transformer later | Transformer pre-trained on Google ISLR (ASL), fine-tuned on NSL-212 | Pre-training on 94,000 clips from 21 signers is the best available route with little NSL data |
| Test split | By signer | By signer for ASL now; for NSL after the data drive | NSL-212 has effectively one signer |

Kept from the proposal: live and uploaded video, live and uploaded audio, editable and approved text, speech output, confidence display with user correction, consent-based data collection, and the evaluation metrics (macro F1, word error rate, latency, usability). G-code and the plotter remain future work.

## 9. Release plan, risks and open questions

**Release plan**

1. **Pitch build:** all Must requirements, deployed at one URL, demo script with the 5 strong signs and one live Teach.
2. **v1.1:** Should requirements — uploads, Whisper fallback, Contribute mode, Settings & About.
3. **v2 (funded):** NSL data drive, signer-held-out evaluation, retrained model, usability sessions with Deaf users, accounts and a backend for contributions.
4. **Future:** pen-plotter writing, more languages (Pidgin, Ibibio), continuous sentence translation.

**Risks**

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Signs fail live at the pitch | High | Rehearse; demo the 5 strong signs; teach the demo signer’s signs beforehand |
| Real NSL accuracy is low | High | Be open about it; it is the funding case; Teach mode as a stopgap |
| Poor venue internet | High | Cache all models before the demo; offline phrasebook; test on hotspot |
| Browser speech recognition missing or weak on Nigerian accents | Medium | Whisper fallback; editable transcript; measure word error rate |
| Whisper download too large on mobile data | Medium | Download only on demand, with a size warning |
| Data collection consent or ethics concerns | Medium | Consent form, no video stored, deletion on request, partner organisation |

**Open questions**

- [ ] AKTW pitch date and demo length?
- [ ] Which Deaf school or NSL association will partner on data and validation?
- [ ] Is an Anthropic API key available for the sentence service, or is the offline phrasebook enough for the pitch?
- [ ] Who on the team owns each part (app, model, data drive, pitch)?
