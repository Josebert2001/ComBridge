// Runs with plain node, no data files or packages needed: node tests/unit.mjs
import assert from 'node:assert/strict';
import { resample, cos, decide } from '../app/js/sign/recogniser.js';
import { createSegmenter, hasHand } from '../app/js/sign/segmenter.js';
import { createTaughtStore } from '../app/js/sign/teach.js';
import { localSentence, buildSentence } from '../app/js/app/output.js';
import { CORE, FRAME_LEN, L } from '../app/js/core/constants.js';

let n = 0; const t = (name, fn) => Promise.resolve(fn()).then(() => { n++; console.log('ok  ', name); }, e => { console.error('FAIL', name, '\n', e); process.exitCode = 1; });
const meta = { labels: [...CORE, 'apple'], reject_threshold: 0.62 };
const probsFor = (word, p) => { const a = new Float32Array(meta.labels.length); a[meta.labels.indexOf(word)] = p; return a; };
const store = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

await t('resample keeps length and endpoints', () => {
  const fr = [Float32Array.from({ length: FRAME_LEN }, () => 1), Float32Array.from({ length: FRAME_LEN }, () => 2)];
  const o = resample(fr, L); assert.equal(o.length, L * FRAME_LEN); assert.equal(o[0], 1); assert.equal(o[o.length - 1], 2);
});
await t('decide: model pick above threshold', () => {
  const r = decide({ probs: probsFor('water', 0.9), emb: [0] }, { mode: 'core', taught: {}, meta });
  assert.equal(r.pick, 'water');
});
await t('decide: below threshold is rejected', () => {
  const r = decide({ probs: probsFor('water', 0.61), emb: [0] }, { mode: 'core', taught: {}, meta });
  assert.equal(r.pick, null);
});
await t('decide: core mode ignores non-core words', () => {
  const r = decide({ probs: probsFor('apple', 0.99), emb: [0] }, { mode: 'core', taught: {}, meta });
  assert.equal(r.pick, null);
});
await t('decide: taught match beats model; taught-only mode ignores the model', () => {
  const emb = [1, 0];
  const taught = { custom: [[1, 0]] };
  assert.equal(decide({ probs: probsFor('water', 0.99), emb }, { mode: 'core', taught, meta }).pick, 'custom');
  assert.equal(decide({ probs: probsFor('water', 0.99), emb: [0, 1] }, { mode: 'taught', taught, meta }).pick, null);
});
await t('cos of identical unit vectors is 1', () => assert.equal(cos([1, 0], [1, 0]), 1));
await t('segmenter: emits one clip after hands appear then leave', () => {
  const s = createSegmenter(), hand = new Float32Array(FRAME_LEN); hand[66] = 0.5;
  const none = new Float32Array(FRAME_LEN); assert.ok(!hasHand(none)); assert.ok(hasHand(hand));
  let clip = null, time = 0;
  for (let i = 0; i < 30; i++) { time += 33; s.push(hand, time); }
  for (let i = 0; i < 12 && !clip; i++) { time += 33; clip = s.push(none, time); }
  assert.ok(clip && clip.length >= 8);
});
await t('segmenter: a hand blip shorter than 450 ms yields no clip', () => {
  const s = createSegmenter(), hand = new Float32Array(FRAME_LEN); hand[66] = 0.5; const none = new Float32Array(FRAME_LEN);
  let clip = null, time = 0;
  for (let i = 0; i < 4; i++) { time += 33; clip = s.push(hand, time) || clip; }
  for (let i = 0; i < 12; i++) { time += 33; clip = s.push(none, time) || clip; }
  assert.equal(clip, null);
});
await t('taught store: add, export, import keeps only right-sized vectors, survives corrupt storage', () => {
  const st = createTaughtStore(store(), 3); st.add('a', [0.1, 0.2, 0.3]);
  const other = createTaughtStore(store(), 3);
  other.importJson(JSON.stringify({ taught: { a: [[1, 2, 3], [1, 2]], b: 'x' } }));
  assert.deepEqual(Object.keys(other.all()), ['a']); assert.equal(other.all().a.length, 1);
  const bad = store(); bad.setItem('combridge_taught', '{not json'); assert.deepEqual(createTaughtStore(bad).all(), {});
  assert.throws(() => other.importJson('nope'));
});
await t('taught store: model version change clears old examples, same version keeps them', () => {
  const m = store(); const v3 = createTaughtStore(m, 3, 3); v3.add('a', [1, 2, 3]);
  assert.equal(v3.checkVersion(), false);
  const v4 = createTaughtStore(m, 3, 4); assert.equal(v4.checkVersion(), true); assert.deepEqual(v4.all(), {});
  assert.deepEqual(createTaughtStore(m, 3, 4).all(), {});
  v4.add('b', [1, 2, 3]); const again = createTaughtStore(m, 3, 4); assert.equal(again.checkVersion(), false); assert.equal(again.all().b.length, 1);
  const legacy = store(); createTaughtStore(legacy, 3).add('old', [1, 2, 3]);
  assert.equal(createTaughtStore(legacy, 3, 4).checkVersion(), true);
  assert.equal(createTaughtStore(store(), 3, 4).checkVersion(), false);
  assert.throws(() => v4.importJson(JSON.stringify({ model: 3, taught: { a: [[1, 2, 3]] } })), /model mismatch/);
});
await t('decide: v4 probs need not sum to 1; threshold read from meta (0.53)', () => {
  const m = { labels: ['yes', 'no'], reject_threshold: 0.53 };
  assert.equal(decide({ probs: [0.55, 0.1], emb: [0] }, { mode: 'all', taught: {}, meta: m }).pick, 'yes');
  assert.equal(decide({ probs: [0.52, 0.1], emb: [0] }, { mode: 'all', taught: {}, meta: m }).pick, null);
  assert.equal(decide({ probs: [0.54, 0.1], emb: [0] }, { mode: 'all', taught: {}, meta: { labels: m.labels } }).pick, 'yes');
});
await t('localSentence phrasebook', () => assert.equal(localSentence(['help', 'water', 'thank you']), 'I need help. I need water. Thank you.'));
await t('buildSentence falls back on network failure and non-200', async () => {
  assert.equal(await buildSentence(['yes'], () => Promise.reject(new Error('x'))), 'Yes.');
  assert.equal(await buildSentence(['yes'], async () => ({ ok: false })), 'Yes.');
  assert.equal(await buildSentence(['yes'], async () => ({ ok: true, json: async () => ({ sentence: 'Yes, please.' }) })), 'Yes, please.');
});
console.log(`${n} passed`);
