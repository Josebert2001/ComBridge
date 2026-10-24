# ComBridge — Software Requirements Document (SRD)

Oct 24, 2026 · Sunday Robert

## 1. Introduction

This SRD specifies how ComBridge v1 is built: a static browser app plus one optional serverless function, delivering the requirements in the ComBridge PRD (`ComBridge_PRD.md`).

**Scope.** Landing page, Voice Recorder, Sign Language Converter, shared output (approve, read aloud, print, PDF, share), Teach & Contribute, Settings & About, the sign model and its training pipeline. Out of scope: pen plotter and G-code, accounts, a backend database.

**Related documents.** ComBridge project report (COMBRIDGE.pdf), ComBridge PRD, `training/train_v3.py`, app `README.md`.

**Definitions**

| Term | Meaning |
| --- | --- |
| NSL | Nigerian Sign Language |
| ISLR | Google Isolated Sign Language Recognition dataset (ASL, 250 signs, 21 signers) |
| Landmarks | MediaPipe points: 33 body (pose) + 21 per hand, x/y in 0–1 image coordinates |
| Clip | One sign as 48 frames × 75 points × 2 coordinates |
| Embedding | 192-number fingerprint of a clip, used to match taught signs |
| Reject threshold | Minimum model confidence (0.53, read from meta) before a word is accepted |
| WER | Word error rate of speech-to-text |

## 2. System architecture

![System architecture: everything runs on the device except the sentence service](images/architecture.png)

ComBridge is a static web app: camera, microphone, landmark tracking, sign recognition, transcription of uploads and printing all run in the browser. The only server code is one optional function that turns recognised words into a sentence; without it the app uses an offline phrasebook.

## 3. Module specifications

Each module is a separate ES module so it can be tested alone; heavy libraries load only when their screen opens.

### 3.1 Router and landing (FR-01–04)

- Hash routes: `#/` landing, `#/voice`, `#/sign`, `#/teach`, `#/settings`, `#/about`.
- Landing renders logo, tagline, intro and two choice cards; it requests no permissions and loads no models.
- Leaving a screen stops its camera or microphone tracks and releases models from memory where possible.

### 3.2 Voice Recorder (FR-10–14)

- Live: `SpeechRecognition` (or `webkitSpeechRecognition`), `lang = 'en-NG'`, `continuous = true`, `interimResults = true`; set `processLocally = true` when `SpeechRecognition.available()` reports on-device support. Restart on `end` while recording is active (browsers stop after silence).
- Live captions show interim text; on Stop, final text is joined and sent to the Output module.
- Upload: accept `.wav .mp3 .m4a .ogg .webm`, max 5 minutes and 25 MB; decode with `AudioContext.decodeAudioData`, resample to 16 kHz mono.
- Whisper: `transformers.js` with `Xenova/whisper-base.en` (fallback `whisper-tiny.en`), WebGPU when available else WASM, in a Web Worker; show download size and progress; cache in browser storage.
- Fallback: when no `SpeechRecognition` exists, record with `MediaRecorder` and transcribe with Whisper on Stop.

### 3.3 Sign capture pipeline (FR-20, 21, 25)

- MediaPipe Tasks Vision 0.10.14: `PoseLandmarker` (full) + `HandLandmarker` (2 hands), `runningMode: VIDEO`, GPU delegate with CPU fallback.
- Per frame, build 150 values: pose 0–32, left hand 33–53, right hand 54–74, (x, y); missing hand = zeros. Assign detected hands to left/right by the nearest pose wrist (15 / 16). Skip frames with no pose.
- Smoothing: one-euro or EMA filter on landmarks (α = 0.5) before buffering.
- Button mode: 3-2-1 countdown, record for 1.5 / 2 / 2.5 s.
- Continuous mode: start when a hand is seen for 3 frames (keep 6 pre-roll frames); end after 8 frames without hands or 3 s; ignore segments under 0.45 s; 400 ms cooldown.
- Upload: decode the video frame by frame (`requestVideoFrameCallback` or seek at 30 fps), run the same landmarkers in `VIDEO` mode, and segment with the Continuous rules.
- Quality checks: warn when shoulders or both hands are out of frame for over 50% of a clip, or the image is too dark.

### 3.4 Recogniser (FR-22, 23, 26)

- Resample each clip to 48 frames (nearest index) and run `combridge_v4.onnx` with onnxruntime-web 1.17.3 (WASM) → `probs[212]`, `embedding[192]`.
- Decision order: (1) taught examples — best cosine similarity ≥ 0.80 wins; (2) model — top probability within the chosen vocabulary ≥ reject_threshold (0.53) wins; (3) otherwise “Didn’t recognise that”.
- Return the top 3 candidates with scores so the user can correct or reject the word.
- Recognised words are de-duplicated against the previous word and capped at 20 per message.

### 3.5 Output (FR-30–36)

- One editable `<textarea>` per message, plus a read-only line showing the source (voice or sign) and, for sign, the raw words.
- Sign Finish: request a sentence from `/api/sentence`; on failure use the offline phrasebook; show both raw words and the sentence.
- Approve unlocks Read aloud, Print, PDF and Share; editing after approval re-locks them.
- Read aloud: `speechSynthesis`, `lang = 'en-NG'` (falls back to any English voice), rate 0.95; replayable; auto-speak setting.
- Print: build a print-only element (logo, date and time, source, text at 18 pt) and call `window.print()`; `@media print` hides everything else.
- PDF: generate client-side with jsPDF (A4 portrait, logo, metadata, wrapped text); file name `ComBridge-YYYY-MM-DD-HHmm.pdf`.
- Share: `navigator.share({ files: [pdf] })` when `navigator.canShare` allows it, else share text, else hide the button.
- Copy (`navigator.clipboard`), download `.txt`, Start again. Optional history: last 20 approved messages in `localStorage`, with Clear.

### 3.6 Teach & Contribute (FR-40–44)

- Teach: word + 5 recordings → 5 embeddings saved under that word; 3 failed captures stop the session.
- Export/import JSON `{ combridge: 3, taught: { word: [[192 floats], …] } }`; import validates vector length.
- Contribute: consent screen (purpose, what is stored, deletion), signer ID (random code, no real name required), guided list of 20 words × 5 takes, saves raw 48×75×2 clips (not video) to a downloadable `.combridge.json` file; delete by signer ID.

### 3.7 Settings & About (FR-50, 51)

- Shows model version, word list, test results and known limits from `combridge_v4_meta.json`.
- Settings stored in `localStorage`: confidence threshold (0.40–0.90), recording length, auto-speak, vocabulary, Continuous on/off.

## 4. Data specifications

The model takes raw landmarks and does all normalisation internally, so the app and the training code share one input format.

**Model I/O (`combridge_v4.onnx`, ONNX IR 8, opset 17, 4.2 MB)**

| Tensor | Shape | Content |
| --- | --- | --- |
| `landmarks` (input) | [batch, 48, 75, 2] float32 | Raw MediaPipe x, y in 0–1; 0 = missing point |
| `probs` (output) | [batch, 212] | Softmax over NSL-212 labels (order in meta `labels`) |
| `embedding` (output) | [batch, 192] | L2-normalised clip fingerprint |

Inside the model: centre on the shoulder midpoint, scale by mean shoulder width (min 0.05), 7 pose points, both hands relative to the body and to their own wrist, hand-presence flags and frame-to-frame velocity (282 features per frame), then a 3-layer transformer (d = 192, 4 heads).

**Model metadata (`combridge_v4_meta.json`)**: `version`, `frames`, `input`, `labels[212]`, `asl_accuracy_unseen_signers` (0.7623), `reject_threshold` (0.53), `overlap_words[50]`, `embedding_dim` (192).

**Taught-sign store** (`localStorage` key `combridge_taught`): `{ "<word>": [[192 floats rounded to 5 dp], …] }`.

**Contribution record** (one per clip, in a `.combridge.json` file)

| Field | Type | Example |
| --- | --- | --- |
| `clip_id` | string (UUID) | 3f2a… |
| `signer_id` | string, random code | S-07 |
| `session_id` | string | 2026-11-02-uyo-01 |
| `label` | string | water |
| `meaning` | string | I need water |
| `language` | string | NSL |
| `landmarks` | 48 × 150 floats | raw frames as above |
| `fps`, `duration_ms` | number | 30, 2000 |
| `device`, `camera`, `lighting`, `handedness` | string | android, front, indoor, right |
| `notes` | string | repeated twice |
| `consent` | object | `{ given: true, version: "1.0", date: "2026-11-02" }` |
| `validated_by` | string or null | interpreter initials |

No video, audio or real names are stored in contribution files.

## 5. External interfaces

**Sentence API** — `POST /api/sentence` (Vercel serverless, Node)

| Item | Specification |
| --- | --- |
| Request | `{ "words": ["help", "water"] }` — 1–30 strings, each ≤ 40 characters |
| Response 200 | `{ "sentence": "I need help and some water." }` |
| Errors | 405 not POST · 400 invalid words · 503 no `ANTHROPIC_API_KEY` · 502 upstream failed |
| Upstream | Anthropic Messages API, model `claude-haiku-5-5` (override with `SENTENCE_MODEL`), max 100 tokens |
| Client fallback | Any non-200 → offline phrasebook sentence |

**Browser APIs**

| API | Used for | Support note |
| --- | --- | --- |
| `getUserMedia` | Camera and microphone | HTTPS or localhost only |
| `SpeechRecognition` | Live speech-to-text | Chrome, Edge, Safari; server-based unless on-device mode |
| `speechSynthesis` | Read aloud | All modern browsers |
| `window.print()` | Printing to USB/Wi-Fi printers or PDF | All; OS print dialog chooses the printer |
| `navigator.share` | Share PDF or text | Mainly mobile |
| `navigator.clipboard` | Copy | HTTPS only |
| WebGPU / WASM | Whisper and ONNX inference | WebGPU optional |

**Third-party libraries (loaded from CDN, versions pinned)**

| Library | Version | Licence |
| --- | --- | --- |
| MediaPipe Tasks Vision | 0.10.14 | Apache 2.0 |
| onnxruntime-web | 1.17.3 | MIT |
| transformers.js (Whisper) | 3.x, pinned at build | Apache 2.0 |
| jsPDF | 2.5.x, pinned at build | MIT |

## 6. System constraints

| Area | Constraint |
| --- | --- |
| Browsers | Chrome and Edge 120+ on Windows, macOS and Android are the supported targets; Safari iOS 17+ best effort |
| Transport | HTTPS only (camera, microphone and clipboard require it) |
| First load | ≤ 15 MB before the first screen is usable: app ≈ 0.1 MB, sign model 4.2 MB, MediaPipe ≈ 10 MB (loaded only on the Sign screen) |
| On-demand load | Whisper base.en ≈ 140 MB (tiny.en ≈ 40 MB), only after the user chooses audio upload or fallback |
| Live performance | Landmarks ≥ 15 fps on a mid-range Android phone; ONNX inference ≤ 100 ms per clip |
| Memory | ≤ 500 MB tab memory on the Sign screen |
| Privacy | No video, audio or landmarks leave the device, except text sent to `/api/sentence` and audio sent by the browser’s own speech service when on-device mode is unavailable (disclosed in the UI) |
| Security | API key only in server environment variables; request body validated and length-limited; `Permissions-Policy: camera=(self), microphone=(self)`; `X-Content-Type-Options: nosniff`; no third-party analytics in v1 |
| Accessibility | WCAG 2.1 AA contrast; all actions keyboard-reachable (Space = sign, Enter = approve, Esc = stop); `aria-live` for new results; touch targets ≥ 48 px |
| Offline | After first load, sign recognition, Teach, Read aloud and Print work offline; sentence service and live speech recognition may not |

## 7. Model training and evaluation

Training runs as one Kaggle notebook on a T4 GPU in about 28 minutes and exports the browser model; every retrain must report signer-held-out results before it ships.

**Current pipeline (`train_v3.py`)**

1. Load Google ISLR (94,477 clips, 250 signs, 21 signers) and NSL-212; keep pose + hands, x/y only; trim to frames with hands; resample to 48 frames.
2. Hold out 3 ISLR signers for testing.
3. Pre-train 45 epochs on ISLR (AdamW, lr 1e-3, one-cycle, label smoothing 0.1, batch 256).
4. Fine-tune 3,000 steps on NSL train+val plus ISLR clips of the 50 overlapping words, mixing ISLR batches to avoid forgetting.
5. Augment on GPU: mirror (swap hands), rotation ±14°, scale and aspect jitter, shift, jitter, time crop/speed, dropped hand frames.
6. Calibrate the reject threshold (90th percentile of NSL-head confidence on non-NSL signs from held-out signers).
7. Export ONNX (opset 17) + metadata; verify ONNX against PyTorch.

**v2 changes (after the NSL data drive)**

- Add Contribute data; split NSL by signer (at least 3 signers held out, never seen in training).
- Add a no-sign class from real idle/transition clips.
- Add hand-to-face distances (pose face points 0–10) and finger angles to the features.
- Add time masking and stronger hand dropout; ensemble 3 seeds if latency allows.
- Remove the always-on smoke run once the pipeline is stable.

**Evaluation report (required for every model release)**

- Accuracy, precision, recall and macro F1 overall and per word, on held-out signers only.
- Confusion pairs (top 10 most confused words).
- Rejection: share of real non-sign clips rejected, share of real signs wrongly rejected.
- Latency: per-clip inference time on the reference phone and laptop.
- Ship gate: macro F1 ≥ 0.85 on the 20 health words (proposal target); below that, ship only with the result stated in Settings & About.
- Speech-to-text: WER on at least 30 Nigerian-accented recordings, for browser recognition and Whisper separately.

## 8. Testing and acceptance

The pitch build is accepted when every row below passes on Chrome desktop and Chrome Android.

| ID | Test | Pass condition |
| --- | --- | --- |
| T-01 | Landing loads | Logo, intro and two choices visible; no permission prompt |
| T-02 | Voice live | 3 spoken sentences appear in the text field after Stop; WER recorded |
| T-03 | Voice upload | A 1-minute .mp3 transcribes on device; size warning shown first |
| T-04 | Sign live | The 5 strong words recognised in ≥ 4 of 5 attempts each by a team signer |
| T-05 | Reject | Idle hands and random movement produce “Didn’t recognise that” in ≥ 8 of 10 tries |
| T-06 | Correction | User replaces a wrong word with one of its top 3 guesses |
| T-07 | Teach | A new word taught with 5 examples is recognised in ≥ 4 of 5 tries |
| T-08 | Sign upload | A video with 3 separate signs yields 3 words |
| T-09 | Approval gate | Read aloud, Print, PDF and Share stay disabled until Approve; editing re-locks them |
| T-10 | Print | Prints to a USB or Wi-Fi printer and to Save as PDF with logo, date, source and text |
| T-11 | PDF and Share | PDF downloads; Share opens the share sheet on Android |
| T-12 | Sentence API | 200 with key; 400, 405, 502, 503 cases return correct codes; app falls back to the phrasebook |
| T-13 | Offline | After first load, sign + Teach + Read aloud + Print work with network off |
| T-14 | Accessibility | Keyboard-only run through both paths; screen reader announces new results |
| T-15 | Model parity | Browser ONNX output matches Python within 1e-5 on test clips |

Already verified (24 Oct 2026): T-12, T-15, model file format, decision logic and offline phrasebook. Not yet run: everything that needs a live camera, microphone or printer.

## 9. Deployment, structure and traceability

**Deployment.** Push the `app/` folder to GitHub and import it into Vercel (no build step). Set `ANTHROPIC_API_KEY` (optional). Serve over HTTPS; models are cached by the browser for a week. Before a demo, open every screen once on the demo device to cache all models.

**Project structure**

```
ComBridge/
├── app/
│   ├── index.html            # shell + router
│   ├── js/                   # landing, voice, sign, recogniser, output, teach, settings
│   ├── assets/logo.png
│   ├── models/combridge_v4.onnx, combridge_v4_meta.json
│   ├── api/sentence.js       # Vercel function
│   └── vercel.json
├── training/train_v3.py      # Kaggle notebook source
├── tests/                    # harness.js, apitest.js, parity checks
└── docs/                     # PRD, SRD, evaluation reports
```

**Traceability**

| PRD requirement | SRD section | Test |
| --- | --- | --- |
| FR-01–04 Landing | 3.1 | T-01 |
| FR-10–14 Voice | 3.2 | T-02, T-03 |
| FR-20–26 Sign | 3.3, 3.4 | T-04–T-08 |
| FR-30–36 Output | 3.5 | T-09–T-12 |
| FR-40–44 Teach & Contribute | 3.6, 4 | T-07 |
| FR-50–51 Settings & About | 3.7 | T-14 |
| NFR-01–11 | 6 | T-13, T-14, T-15 |
