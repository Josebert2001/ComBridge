// TRACK A. Pure recognition logic (no DOM, no globals) so tests import the real code.
import { L, FRAME_LEN, POINTS, TEACH_SIM, CORE } from '../core/constants.js';
import { usableClip } from './quality.js';

export function resample(frames, n) {
  const o = new Float32Array(n * FRAME_LEN);
  for (let i = 0; i < n; i++) o.set(frames[Math.round(i * (frames.length - 1) / (n - 1))], i * FRAME_LEN);
  return o;
}

export const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// decide({probs, emb}, {mode: 'core'|'all'|'taught', taught: {word: number[][]}, meta}) -> {pick, conf, top}
export function decide({ probs, emb }, { mode, taught, meta }) {
  const cands = [];
  for (const [w, list] of Object.entries(taught)) { let best = -1; for (const e of list) best = Math.max(best, cos(emb, e)); cands.push({ w, s: best, src: 'taught' }); }
  if (mode !== 'taught') {
    const allow = mode === 'core' ? new Set(CORE) : null;
    meta.labels.forEach((w, i) => { if (!allow || allow.has(w)) cands.push({ w, s: probs[i], src: 'model' }); });
  }
  const taughtBest = cands.filter(c => c.src === 'taught').sort((a, b) => b.s - a.s);
  const modelBest = cands.filter(c => c.src === 'model').sort((a, b) => b.s - a.s);
  const thr = meta.reject_threshold ?? DEFAULT_REJECT;
  let pick = null, conf = 0;
  if (taughtBest.length && taughtBest[0].s >= TEACH_SIM) { pick = taughtBest[0].w; conf = taughtBest[0].s; }
  else if (modelBest.length && modelBest[0].s >= thr) { pick = modelBest[0].w; conf = modelBest[0].s; }
  const top = [...taughtBest.slice(0, 3).map(c => ({ w: c.w, s: Math.max(0, c.s), tag: 'taught' })), ...modelBest.slice(0, 3).map(c => ({ w: c.w, s: c.s, tag: '' }))]
    .sort((a, b) => b.s - a.s).slice(0, 3);
  return { pick, conf, top };
}

// Model wrapper. `ort` is injected (browser global or node package).
// Model files: the only place the file names live. v4 probs sum to < 1 (built-in "none" class): never renormalise.
export const MODEL_URL = 'combridge_v4.onnx', META_URL = 'combridge_v4_meta.json', DEFAULT_REJECT = 0.53;

export async function loadModel(ort, metaUrl = META_URL, modelUrl = MODEL_URL) {
  const meta = await (await fetch(metaUrl)).json();
  ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/';
  const sess = await ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'] });
  const infer = async frames => {
    if (!usableClip(frames)) throw new Error('Invalid clip: malformed data or insufficient valid hand frames.');
    const x = new ort.Tensor('float32', resample(frames, L), [1, L, POINTS, 2]);
    const out = await sess.run({ landmarks: x });
    return { probs: out.probs.data, emb: out.embedding.data };
  };
  return { meta, infer };
}
