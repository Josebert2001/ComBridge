# ComBridge v3

Nigerian Sign Language → text & speech, and speech → text, running in the browser.

## What's inside
| File | Purpose |
|---|---|
| `index.html` | The whole app (camera, hand tracking, recognition, Teach mode, sentences, speech) |
| `combridge_v4.onnx` | Sign model: transformer pre-trained on Google ISLR (ASL, 21 signers), fine-tuned on NSL-212 |
| `combridge_v4_meta.json` | Word list, input format, "none of these" threshold, test results |
| `api/sentence.js` | Optional server function: turns signed words into a natural sentence with Claude |
| `vercel.json` | Allows camera/mic and caches the model |

## Deploy (Vercel, free)
1. Put this folder in a GitHub repo (or drag it into vercel.com/new).
2. Import it in Vercel. No build step or framework needed.
3. Optional, for smarter sentences: in Project → Settings → Environment Variables add `ANTHROPIC_API_KEY`. Without it, "Make sentence" uses the built-in phrasebook.
4. Open the https link and allow the camera.

Any static host works (Netlify, GitHub Pages, Firebase) except `api/sentence.js`, which needs Vercel (or a port).
The camera only works over **https** or `localhost`. To test locally: `npx serve .` then open http://localhost:3000.

## Using it
- **Sign**: countdown, then sign one word.
- **Continuous**: raise hands to sign, lower them between words.
- **Vocabulary**: Health words (20), all 212 NSL words, or only words you've taught.
- **Teach**: record 5 examples of any word. Taught signs are checked first and are the most reliable. Export/Import shares a team's examples.
- **Didn't recognise that**: shown when the sign isn't confidently one of the known words.
- **Make sentence**: turns the collected words into a sentence and reads it aloud.

## Honest limits
- The NSL data has effectively one signer per word, so built-in NSL accuracy on new people is limited. The ASL pre-training improves how it handles different signers, and Teach mode is what makes it reliable for your users.
- Third-party: MediaPipe (Apache 2.0), onnxruntime-web (MIT), Google ISLR data (CC BY 4.0), NSL-212 data (CC0).
