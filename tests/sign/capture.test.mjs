import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { validFrame, usableClip, trackingQuality } from '../../app/js/sign/quality.js';

// Stub only the browser CDN import so the same regressions can run on the baseline.
async function loadSign(name) {
  const path = new URL(`../../app/js/sign/${name}.js`, import.meta.url);
  const ref = process.env.COMBRIDGE_TEST_BASELINE;
  const source = (ref ? execFileSync('git', ['show', `${ref}:app/js/sign/${name}.js`], { encoding: 'utf8' }) : await readFile(path, 'utf8'))
    .replace(/^import .* from "https:.*";\r?\n/m, 'const { FilesetResolver, PoseLandmarker, HandLandmarker } = globalThis.__captureVision;\n')
    .replace(/from '([^']+)'/g, (_, p) => `from '${new URL(p, path).href}'`);
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}
let closed = 0;
globalThis.__captureVision = {
  FilesetResolver: { forVisionTasks: async () => ({}) },
  PoseLandmarker: { createFromOptions: async () => ({ close() { closed++; } }) },
  HandLandmarker: { createFromOptions: async (_, opts) => {
    if (opts.baseOptions.delegate === 'GPU') throw new Error('GPU unavailable');
    return { close() {} };
  } }
};
const capture = await loadSign('capture');
const { loadModel } = await loadSign('recogniser');
const { createSegmenter } = await loadSign('segmenter');
delete globalThis.__captureVision;
const pose = () => ({ landmarks: [Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 1 }))] });
const hand = () => Array.from({ length: 21 }, () => ({ x: .4, y: .4 }));
const frame = (withHand = true) => capture.buildFrame(pose(), { landmarks: withHand ? [hand()] : [] });

test('frame building fails closed on absent, partial, corrupt and oversized tracker data', () => {
  for (const pr of [undefined, {}, { landmarks: [[]] }, { landmarks: [new Array(33)] }, { landmarks: [[{ x: NaN, y: .5 }]] }]) {
    assert.equal(capture.buildFrame(pr, {}), null);
  }
  for (const h of [[], new Array(21), hand().slice(0, 20), [...hand(), ...hand()], hand().map(p => ({ ...p, x: Infinity }))]) {
    const f = capture.buildFrame(pose(), { landmarks: [h] });
    assert.ok(f.slice(66).every(v => v === 0));
  }
  const pr = pose(); pr.landmarks[0][15].visibility = .1;
  assert.ok(capture.buildFrame(pr, { landmarks: [hand()] }).slice(66).some(v => v !== 0));
});

test('webcam pose preserves finite offscreen and low-visibility coordinates', () => {
  const pr = pose();
  for (let i = 23; i < 33; i++) pr.landmarks[0][i] = { x: -.2, y: 1.2, visibility: .1 };
  const f = capture.buildFrame(pr, { landmarks: [hand()] });
  assert.ok(f instanceof Float32Array);
  for (let i = 0; i < 33; i++) {
    assert.equal(f[i * 2], Math.fround(pr.landmarks[0][i].x));
    assert.equal(f[i * 2 + 1], Math.fround(pr.landmarks[0][i].y));
  }
  for (const index of [11, 12, 15, 16, 32]) {
    for (const value of [NaN, Infinity, -Infinity, undefined]) {
      const bad = pose(); bad.landmarks[0][index].y = value;
      assert.equal(capture.buildFrame(bad, { landmarks: [hand()] }), null);
    }
  }
});

test('low-visibility wrists still assign both hands by raw wrist coordinates', () => {
  const pr = pose();
  pr.landmarks[0][15] = { x: .2, y: 1.2, visibility: 0 };
  pr.landmarks[0][16] = { x: .8, y: .5, visibility: .1 };
  const left = hand().map(p => ({ ...p, x: .2, y: .9 }));
  const right = hand().map(p => ({ ...p, x: .8 }));
  const f = capture.buildFrame(pr, { landmarks: [right, left] });
  assert.ok(f);
  assert.equal(f[66], Math.fround(.2));
  assert.equal(f[108], Math.fround(.8));
  assert.equal(f[31], Math.fround(1.2));
});

test('frame and clip validation allow finite raw pose values while bounding hands', () => {
  const f = frame(); f[0] = -.2; f[65] = 1.2;
  assert.equal(validFrame(f), true);
  assert.equal(usableClip(Array(8).fill(f)), true);
  for (const index of [0, 65, 66, 149]) {
    for (const value of [NaN, Infinity, -Infinity]) {
      const bad = f.slice(); bad[index] = value;
      assert.equal(validFrame(bad), false);
      assert.equal(usableClip(Array(8).fill(bad)), false);
    }
  }
  for (const index of [66, 107, 108, 149]) {
    for (const value of [-.01, 1.01]) {
      const bad = f.slice(); bad[index] = value;
      assert.equal(validFrame(bad), false);
      assert.equal(usableClip(Array(8).fill(bad)), false);
    }
    const badHand = hand(); badHand[0].x = 1.2;
    assert.ok(capture.buildFrame(pose(), { landmarks: [badHand] }).slice(66).every(v => v === 0));
  }
  const missing = f.slice(); missing.fill(0, 66);
  assert.equal(validFrame(missing), true);
  assert.equal(usableClip(Array(8).fill(missing)), false);
});

test('body quality uses finite shoulders and optional visibility, independently of pose buffering', () => {
  const pr = pose(); pr.landmarks[0][11].x = -.1;
  assert.equal(trackingQuality(pr, null).bodyVisible, true);
  assert.equal(trackingQuality(pr, null).tooClose, true);
  delete pr.landmarks[0][11].visibility;
  assert.equal(trackingQuality(pr, null).bodyVisible, true);
  pr.landmarks[0][11].visibility = .1;
  assert.equal(trackingQuality(pr, null).bodyVisible, false);
  assert.equal(capture.buildFrame(pr, {}).at(22), Math.fround(-.1));
  for (const index of [11, 12]) {
    for (const point of [undefined, { x: NaN, y: .5 }, { x: .5, y: Infinity }, { x: .5 }]) {
      const bad = pose(); bad.landmarks[0][index] = point;
      assert.equal(trackingQuality(bad, null).bodyVisible, false);
    }
  }
});

test('capture source has no UTF-8 BOM', async () => {
  const bytes = await readFile(new URL('../../app/js/sign/capture.js', import.meta.url));
  assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
});

test('recorder rejects clips with fewer than eight hand frames', async () => {
  const recorder = capture.createRecorder();
  const result = recorder.start(100);
  const t = performance.now();
  for (let i = 0; i < 7; i++) recorder.feed(frame(), t + i);
  recorder.feed(frame(false), t + 200);
  assert.deepEqual(await result, []);
  const valid = recorder.start(1000), start = performance.now();
  for (let i = 0; i < 8; i++) recorder.feed(frame(), start + i * 33);
  recorder.feed(null, start + 1100);
  assert.equal((await valid).length, 8);
});

test('recorder finishes even when tracking disappears; overlaps settle the old recording', async () => {
  const recorder = capture.createRecorder();
  const first = recorder.start(100);
  const second = recorder.start(100);
  recorder.feed(null, performance.now() + 200);
  assert.deepEqual(await Promise.race([first, Promise.resolve('unsettled')]), []);
  assert.deepEqual(await second, []);
  assert.deepEqual(await recorder.start(NaN), []);
  assert.deepEqual(await recorder.start(-1), []);
  assert.deepEqual(await recorder.start(1000000), []);
  assert.deepEqual(await recorder.start(1), []); // No feed at all (hidden tab/camera loss).
});

test('tracker fallback releases the partially created GPU tracker', async () => {
  closed = 0;
  const trackers = await capture.startTracking();
  assert.ok(trackers.pose && trackers.hands);
  assert.equal(closed, 1);
});

test('camera playback failure releases the acquired camera', async () => {
  let stopped = 0;
  const stream = { getTracks: () => [{ stop() { stopped++; } }] };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
  const video = { srcObject: null, play: async () => { throw new Error('play failed'); } };
  try {
    await assert.rejects(capture.startCamera(video), /play failed/);
    assert.equal(stopped, 1);
    assert.equal(video.srcObject, null);
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
    await assert.rejects(capture.startCamera(video), /Camera unavailable/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  }
});

test('loop survives tracker failure, reports quality, caps work and skips duplicate video frames', () => {
  const old = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, performance: globalThis.performance, document: globalThis.document };
  let next, now = 0, calls = 0;
  let brightness = 0, samples = 0, pixelFailure = false;
  globalThis.document = { createElement: () => ({ getContext: () => ({ canvas: {}, drawImage() {}, getImageData() { samples++; if (pixelFailure) throw new Error('pixels unavailable'); return { data: new Uint8ClampedArray(1024).fill(brightness) }; } }) }) };
  const ticks = [];
  globalThis.requestAnimationFrame = fn => { next = fn; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } });
  const video = { readyState: 2, currentTime: 0, paused: false };
  let currentPose = pose();
  const trackers = { pose: { detectForVideo() { calls++; if (calls === 1) throw new Error('lost'); return currentPose; } }, hands: { detectForVideo: () => ({ landmarks: [hand()] }) } };
  try {
    const stop = capture.runLoop(video, trackers, tick => ticks.push(tick));
    next();
    assert.equal(ticks[0].f, null);
    assert.match(ticks[0].quality.trackingError, /lost/);
    now = 40; video.currentTime = .04; next();
    assert.equal(ticks[1].quality.handsVisible, 1);
    assert.equal(ticks[1].quality.bodyVisible, true);
    assert.equal(ticks[1].quality.tooClose, false);
    assert.equal(ticks[1].quality.light, 'low');
    now = 80; next();
    assert.equal(calls, 2);
    now = 81; video.currentTime = .08; next();
    assert.equal(calls, 2);
    now = 600; next();
    assert.equal(samples, 2);
    now = 1200; next();
    assert.equal(ticks.at(-1).f, null);
    assert.match(ticks.at(-1).quality.cameraError, /stalled/);
    video.paused = true; now = 1240; next();
    assert.equal(ticks.at(-1).f, null);
    assert.match(ticks.at(-1).quality.cameraError, /not delivering/);
    video.paused = false; brightness = 200; video.currentTime = 1; now = 1300; next();
    assert.equal(ticks.at(-1).quality.light, 'ok');
    currentPose.landmarks[0][11].x = .02; currentPose.landmarks[0][12].x = .9;
    video.currentTime = 1.1; now = 1340; next();
    assert.equal(ticks.at(-1).quality.tooClose, true);
    currentPose.landmarks[0][11].visibility = .1;
    pixelFailure = true; video.currentTime = 1.8; now = 1840; next();
    assert.equal(ticks.at(-1).quality.bodyVisible, false);
    assert.equal(ticks.at(-1).quality.light, 'unknown');
    stop();
    // A 60 Hz display should yield 30 tracking calls, without cadence drift.
    now = 2000; calls = 0;
    const stopSecond = capture.runLoop(video, trackers, () => {});
    for (let i = 0; i < 60; i++) { now = 2000 + i * 1000 / 60; video.currentTime = 2 + i / 60; next(); }
    assert.equal(calls, 30);
    stopSecond(); next(); assert.equal(calls, 30);
  } finally {
    globalThis.requestAnimationFrame = old.raf; globalThis.cancelAnimationFrame = old.caf;
    Object.defineProperty(globalThis, 'performance', { configurable: true, value: old.performance });
    if (old.document === undefined) delete globalThis.document;
    else globalThis.document = old.document;
  }
});

test('segmenter rejects a long pose-only tail following only three hand frames', () => {
  const seg = createSegmenter();
  let result = null;
  for (let i = 0; i < 3; i++) seg.push(frame(), i * 40);
  for (let i = 3; i < 10; i++) seg.push(frame(false), i * 60);
  seg.push(frame(), 600);
  for (let i = 11; i < 19; i++) result = seg.push(frame(false), i * 60) || result;
  assert.equal(result, null);
});

test('inference rejects empty, sparse, corrupt and huge clips before constructing a tensor', async () => {
  const oldFetch = globalThis.fetch;
  let tensors = 0;
  globalThis.fetch = async () => ({ json: async () => ({}) });
  try {
    const model = await loadModel({ env: { wasm: {} }, InferenceSession: { create: async () => ({ run: async () => ({ probs: { data: [] }, embedding: { data: [] } }) }) }, Tensor: class { constructor() { tensors++; } } });
    const bad = frame(); bad[2] = NaN;
    for (const clip of [[], Array(100).fill(frame(false)), [...Array(7).fill(frame()), ...Array(50).fill(frame(false))], Array(8).fill(bad), new Array(100001)]) {
      await assert.rejects(model.infer(clip), /clip/i);
    }
    assert.equal(tensors, 0);
    await model.infer(Array.from({ length: 8 }, () => frame()));
    assert.equal(tensors, 1);
  } finally { globalThis.fetch = oldFetch; }
});
