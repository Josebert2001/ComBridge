# Track B: Product and experience (OpenCode, branch `track-b`)

Design reference: `docs/DESIGN_BRIEF.md` (read it before milestone 1).

Goal: a professional, accessible, installable app that feels finished and works for Deaf and hearing users in the same conversation. Own `app/js/app/**`, `app/css/**`, `app/index.html`, `app/api/**`, `app/vercel.json`, `app/sw.js`, `tests/app/**`.

## Milestones (do in order, one PR each)
1. **Design system and layout**: tokens in `app/css/`, light/dark, touch targets >= 48 px, responsive phone/tablet/laptop, visible focus, keyboard use, `aria-live` for recognised signs, reduced-motion support. Landing page with a clear "Start" and consent notice (PRD FR landing). Hash router (Use / Teach / Contribute / About / Settings).
2. **Approval gate**: nothing is spoken, printed or shared until the user approves the sentence (PRD NFR-02). Edit-before-approve, undo, and a clear "this is a machine guess" label.
3. **Conversation mode**: one shared transcript for signer and speaker, large-text "show to the other person" view, speaker bubble and signer bubble, full-screen mode.
4. **Output**: read aloud (language/voice/rate in Settings), print, PDF (jsPDF pinned version), share (`navigator.share` with a copy fallback).
5. **Voice**: SpeechRecognition with on-device mode if available, clear notice when audio goes to the browser vendor's service, Whisper fallback via transformers.js (lazy-loaded, size budget: first load <= 15 MB).
6. **PWA and offline**: service worker caching model, meta and app shell with versioned cache; update prompt; works with no network except `/api/sentence`.
7. **Sentence service**: `/api/sentence` rate limiting, input sanitising, timeouts (abort upstream after 8 s), tests for every status code in the contract. Phrasebook always works.
8. **Tests**: automate SRD T-01..T-15 where possible (DOM tests under `tests/app/`), list the manual ones with steps.

## Do not
- Edit `core/`, `main.js`, `app/js/sign/`, or the contract. Ask the integrator.
- Show recognition logic in the UI layer; it only renders what `sign:result` gives it.
- Add a build step or unpinned CDN scripts.
