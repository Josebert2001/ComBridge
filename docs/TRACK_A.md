# Track A: Recognition and data (Codex, branch `track-a`)

Goal: the most accurate, honest and robust sign recognition possible in the browser. Own `app/js/sign/**`, `training/**`, `tests/sign/**`.

## Milestones (do in order, one PR each)
1. **Robust capture**: handle tracker loss and camera errors, report tracking quality (hands visible, body visible, light/too close) as data for the UI, keep 30 fps on mid-range laptops. Clips with too few hand frames never reach the model.
2. **Smarter continuous mode**: replace the fixed "8 frames or 3 s" rule with a documented, tested rule (frames vs seconds precedence is ambiguous in SRD 3.3). Add tests with synthetic hand-presence timelines, including flicker and a hand that never leaves.
3. **Confidence and ambiguity**: `decide()` also returns `margin` (top1 - top2) and `state: 'confident' | 'confirm' | 'reject'` so the UI can ask the user to confirm uncertain signs instead of guessing. Keep `pick`/`conf`/`top` unchanged (contract). Single reject threshold from `meta.reject_threshold`; resolve the 0.62 vs 0.616 mismatch by reading meta only.
4. **Teach hardening**: validate imports (dimension, finite numbers, max examples per word, max words, word-name sanitising), quality check on each recorded example (reject near-duplicates and empty clips), per-signer tag for contributions, consent object in exported records (SRD 3.7). Add `tests/sign/teach.test.mjs` with hostile inputs.
5. **Adaptation**: use taught examples to also adjust per-user thresholds; measure on the harness; keep only what improves unseen-signer accuracy.
6. **Training**: reproducible `training/train_v3.py` run notes, evaluation script that prints per-word F1 on the 20 health words and fails below the 0.85 ship gate. Never claim NSL accuracy beyond what the held-out signers show.

## Do not
- Edit `core/`, `main.js`, `app/js/app/`, or the contract. Ask the integrator.
- Add dependencies or a build step.
