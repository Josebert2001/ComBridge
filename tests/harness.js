// Runs the app's own functions + the same browser runtime (onnxruntime-web, wasm) on real clips.
const fs = require('fs'), path = require('path');
const ort = require('onnxruntime-web');
const APP = process.argv[2], DATA = process.argv[3];
const meta = JSON.parse(fs.readFileSync(path.join(APP, 'combridge_v4_meta.json')));
let taught = {}; const UI = { vocab: 'core' }; let F;
(async () => {
  const R = await import(require('url').pathToFileURL(path.join(__dirname, '../app/js/sign/recogniser.js')).href);
  const O = await import(require('url').pathToFileURL(path.join(__dirname, '../app/js/app/output.js')).href);
  const C = await import(require('url').pathToFileURL(path.join(__dirname, '../app/js/core/constants.js')).href);
  F = { resample: R.resample, decide: r => R.decide(r, { mode: UI.vocab, taught, meta }), localSentence: O.localSentence, CORE: C.CORE };
  ort.env.wasm.numThreads = 1;
  const sess = await ort.InferenceSession.create(fs.readFileSync(path.join(APP, 'combridge_v4.onnx')).buffer, { executionProviders: ['wasm'] });
  const infer = async frames => { const o = await sess.run({ landmarks: new ort.Tensor('float32', F.resample(frames, 48), [1, 48, 75, 2]) }); return { probs: o.probs.data, emb: o.embedding.data }; };
  const missing = F.CORE.filter(w => !meta.labels.includes(w)); console.log('core words missing from model labels:', missing);
  const D = JSON.parse(fs.readFileSync(DATA));
  let ok = 0, rej = 0, maxdiff = 0, okVar = 0;
  for (const c of D.clips) {
    const frames = c.frames.map(f => Float32Array.from(f));
    const r = await infer(frames);
    for (let i = 0; i < 212; i++) maxdiff = Math.max(maxdiff, Math.abs(r.probs[i] - c.py_probs[i]));
    const d = F.decide(r); if (d.pick === c.label) ok++; if (!d.pick) rej++;
    // same clip captured at a different length (e.g. 70 frames at 30fps), like a live camera
    const long = []; for (let i = 0; i < 70; i++) long.push(frames[Math.floor(i * 48 / 70)]);
    if (F.decide(await infer(long)).pick === c.label) okVar++;
  }
  console.log(`browser runtime vs python: max prob diff ${maxdiff.toExponential(2)}`);
  console.log(`decide() on ${D.clips.length} core-word clips: correct ${ok}, rejected ${rej} | re-timed to 70 frames: correct ${okVar}`);
  // none-of-these: non-NSL ASL signs
  let negRej = 0; for (const c of D.neg) { const d = F.decide(await infer(c.frames.map(f => Float32Array.from(f)))); if (!d.pick) negRej++; }
  console.log(`non-NSL signs rejected as "none of these": ${negRej}/${D.neg.length}`);
  // Teach mode: teach 2 clips of a word with its augmented copies, check kNN picks it
  UI.vocab = 'taught'; taught = {};
  const w0 = D.clips[0], w1 = D.clips[1];
  taught[w0.label] = [Array.from((await infer(w0.frames.map(f => Float32Array.from(f)))).emb)];
  taught[w1.label] = [Array.from((await infer(w1.frames.map(f => Float32Array.from(f)))).emb)];
  const jit = fr => fr.map(f => Float32Array.from(f, v => v ? v + (Math.random() - 0.5) * 0.01 : 0));
  const t0 = F.decide(await infer(jit(w0.frames))), t1 = F.decide(await infer(jit(w1.frames)));
  console.log(`teach kNN: "${w0.label}" -> ${t0.pick} (${t0.conf.toFixed(2)}), "${w1.label}" -> ${t1.pick} (${t1.conf.toFixed(2)})`);
  console.log('offline sentence:', F.localSentence(['help', 'water', 'thank you']));
})().catch(e => { console.error('FAILED', e); process.exit(1); });
