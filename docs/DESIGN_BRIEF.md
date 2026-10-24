# ComBridge design brief (for Track B)

References live locally in `docs/design-reference/` (gitignored, third-party designs from Mobbin). Use them for **patterns and structure only**. Do not copy layouts, assets, colours or wording pixel for pixel. ComBridge keeps its own identity: dark teal `#18c29c` / amber `#f5b942` tokens already in `app/css/app.css`, Space Grotesk + Inter.

## What to take from each reference
| Reference | Pattern to adopt for ComBridge |
|---|---|
| `meta-ai-live-translation` ([Mobbin](https://mobbin.com/screens/eb2873d4-983a-4d92-8211-af4da5625271)) | Two-way conversation: a speaker-pair selector ("They sign / You speak"), one big primary **Start** button, stacked bubbles with the original on top and the translation below. Map to: signer bubble (recognised words + sentence) and speaker bubble (transcript). |
| `skype-realtime-text` ([Mobbin](https://mobbin.com/screens/40534fad-d6ab-463d-bc6e-75918954d267)) | Call-style stage: video fills the screen, controls in one bottom bar (Sign, Continuous, Speak, Captions, More), a type-a-message pill for typed fallback, a small toast for state changes. |
| `riverside-large-text-script` ([Mobbin](https://mobbin.com/screens/0534caca-3af2-4137-9829-8b7f54379c48)) | **"Show to the other person" view**: full-screen, very large text, A- / A+ size controls, minimal chrome. Essential for a Deaf user handing the phone to a nurse. |
| `indrive-quick-replies-notice` ([Mobbin](https://mobbin.com/screens/324b6a45-06cc-40e5-80a3-348128bdef6f)) | Dismissible notice "automatically translated, may be inaccurate" (our machine-guess label) and one-tap quick-reply chips (the 20 health words: Help, Water, Toilet...). |
| `teams-language-settings` ([Mobbin](https://mobbin.com/screens/2eb3e552-c955-4eb3-8826-3b379fa0edd5)) | Settings as a side panel on laptop, bottom sheet on phone: voice, speech rate, vocabulary, text size, theme. |
| `headspace-landing` ([Mobbin](https://mobbin.com/screens/6867879e-8bf6-42c2-a247-17ef1634ca41)) | Landing: one clear promise, one primary action, three trust points (private: video stays on device; works offline; free), then the live demo. |

## Screens to build (mobile first, then tablet/laptop)
1. **Landing**: promise, Start, three trust points, consent notice.
2. **Translate** (main): camera stage with tracking pills, bottom action bar, live "recognised sign" card with confidence ring, quick-word chips, sentence tray, approve bar (Approve / Edit / Discard).
3. **Conversation**: shared transcript with signer and speaker bubbles; full-screen "Show to other person" button.
4. **Teach / Contribute**: guided 5-example recorder with step dots and a quality hint per example.
5. **Settings** and **About** (limits, licences, privacy).

## Quality bar
- Touch targets >= 48 px, WCAG AA contrast in light and dark, visible focus, `aria-live` on recognised text, `prefers-reduced-motion` respected.
- States for every screen: loading, camera blocked, offline, low confidence, empty, error. No dead ends.
- Uncertain recognition shows "Did you mean X?" with 2 alternatives (data from Track A's `decide()` once it exposes `state`), never a silent guess.
- Nothing is spoken, printed or shared before Approve.
- Phone width 360 px must work with no horizontal scroll.

## What would make it stand out (keep to this, no extras)
- Hand-off mode: one tap turns the whole screen into big readable text for the hearing person.
- Confidence-aware UX instead of a black-box answer.
- Works offline as an installed app.
