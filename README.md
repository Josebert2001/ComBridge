# ComBridge: everything in one place

## app/  (deploy this folder)
The live app (v3): camera, hand tracking, sign recognition, Teach mode, "none of these",
continuous signing, sentence builder, speech-to-text. See app/README.md to deploy on Vercel.
Model files: app/combridge_v3.onnx and app/combridge_v3_meta.json.

## training/
- train_v3.py: the exact script that trained v3 on Kaggle (GPU T4).
  Pre-trains a transformer on Google ISLR (ASL, 250 signs, 21 signers),
  then fine-tunes on NSL-212 and exports ONNX for the browser.
  Kaggle inputs: competition "asl-signs" + dataset "nsl-212-benchmark-dataset". Runtime about 28 min.
- train_v2_cell.py: the earlier v2 model (kept for reference).

## Results (v3)
- ASL, 250 signs, on 3 signers the model never saw: 75.3%
- NSL words that also exist in ASL (50 words), on unseen signers: about 89%
- "None of these" threshold: 0.62 (keeps 99% of NSL clips, rejects most other signs)
- Of the 20 health words, yes / no / thank you / water / sick have multi-signer data;
  the rest rely on one NSL recording, so use Teach mode for them.

## docs/
- ComBridge_PRD.md: product requirements (problem, users, journeys, requirements, data plan, risks).
- ComBridge_SRD.md: software requirements (architecture, modules, data formats, API, tests, traceability).
- images/: the two diagrams used in the documents.

## tests/
Node checks for the app logic and the sentence API (harness.js, apitest.js).

## previous-versions/
v2 single-file app and model, for comparison only. Not recommended.

## Data and licences
Google ISLR: CC BY 4.0 (commercial use allowed). NSL-212: CC0.
MediaPipe: Apache 2.0. onnxruntime-web: MIT.
