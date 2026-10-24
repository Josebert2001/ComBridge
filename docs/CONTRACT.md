# ComBridge interface contract

Two tracks build in parallel. They touch different folders and meet only at the interfaces below.
Changing anything in this file needs sign-off from the integrator (Claude session / the owner) first.

## Ownership
| Path | Owner |
|---|---|
| `app/js/sign/**`, `app/combridge_v3*`, `training/**`, `tests/sign/**` | **Track A** (recognition and data) |
| `app/js/app/**`, `app/css/**`, `app/index.html`, `app/api/**`, `app/vercel.json`, `app/sw.js`, `tests/app/**` | **Track B** (product and UI) |
| `app/js/core/**`, `app/js/main.js`, `docs/CONTRACT.md` | **Integrator only** (request changes via a note in your PR) |

Never edit a file you do not own. If you need a change there, say so in the PR description.

## Data formats
- **Frame**: `Float32Array(150)`. 75 points x (x, y), each 0..1. Points 0-32 pose, 33-53 left hand, 54-74 right hand. `0` means missing.
- **Clip**: `Float32Array[]` of frames, any length >= `MIN_CLIP_FRAMES` (8). The recogniser resamples to `L = 48`.
- **Model I/O** (`combridge_v3.onnx`): input `landmarks [1,48,75,2]`, outputs `probs [212]`, `embedding [192]`.
- **Taught store**: `{ [word]: number[192][] }` in `localStorage['combridge_taught']`. Export file: `{ "combridge": 3, "taught": {...} }`.
- Constants live in `js/core/constants.js`; both tracks import them, never copy them.

## Track A exposes (imported by `main.js`)
- `sign/recogniser.js`: `loadModel(ort) -> {meta, infer(frames) -> {probs, emb}}`, `decide({probs, emb}, {mode, taught, meta}) -> {pick, conf, top}` (pure), `resample`, `cos`.
- `sign/capture.js`: `startTracking()`, `startCamera(video)`, `runLoop(video, trackers, onTick({f, pr, hr, t}))`, `createRecorder()`, `buildFrame`.
- `sign/segmenter.js`: `createSegmenter() -> {push(frame, t) -> clip|null, on, reset()}`.
- `sign/teach.js`: `createTaughtStore(storage, dim) -> {all, add, remove, clear, exportJson, importJson}`.
- `decide` result: `pick: string|null`, `conf: 0..1`, `top: [{w, s, tag}]` (max 3).

## Track B exposes
- `app/ui.js`: rendering only, takes plain data (`showResult(r)`, `renderWords`, `renderTaught`, `addMsg(kind, text)`, ...).
- `app/output.js`: `buildSentence(words, fetchFn)`, `localSentence`, `speak`.
- `app/voice.js`: `toggleListening({onMessage, onState})`.
- `/api/sentence`: `POST {words: string[1..30]}` returns `200 {sentence}`, `400`, `405`, `503` (no key), `502` (upstream). Any non-200 means the app uses the phrasebook.

## Bus events (`core/bus.js`)
| Event | Payload | Emitted by | Used by |
|---|---|---|---|
| `sign:result` | `decide()` result | main.js | UI, output |
| `sign:error` | message string | main.js | UI |
| `voice:text` | transcript string | main.js | UI |
New events must be added here first.

## Rules both tracks follow
1. No build step, no bundler. Native ES modules only. CDN scripts need an exact pinned version.
2. Privacy: video and audio frames never leave the device. The only network calls are model/tracker downloads and `/api/sentence` (words only).
3. Nothing is spoken, printed or shared without the user's approval step (PRD NFR-02).
4. Fail closed: a catch, default or early return must never turn into "recognised".
5. Pure logic gets a test in `tests/` that fails against the old code. Run `node tests/unit.mjs` before every PR.
6. Every change goes on your branch and in a PR; say plainly what you did not verify.
