// TRACK A. Camera + MediaPipe tracking + frame building + fixed-length recording.
import { FilesetResolver, PoseLandmarker, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { FRAME_LEN } from '../core/constants.js';

// One frame of 75 points (pose 0-32, left hand 33-53, right hand 54-74). Hands are assigned by nearest pose wrist (15 = left, 16 = right).
export function buildFrame(pr, hr) {
  if (!pr.landmarks || !pr.landmarks.length) return null;
  const f = new Float32Array(FRAME_LEN), pl = pr.landmarks[0];
  for (let i = 0; i < 33; i++) { f[2 * i] = pl[i].x; f[2 * i + 1] = pl[i].y; }
  const hs = hr.landmarks || [];
  const d = (h, i) => Math.hypot(h[0].x - f[2 * i], h[0].y - f[2 * i + 1]);
  let left = null, right = null;
  if (hs.length === 1) { d(hs[0], 15) <= d(hs[0], 16) ? left = hs[0] : right = hs[0]; }
  else if (hs.length >= 2) { if (d(hs[0], 15) + d(hs[1], 16) <= d(hs[0], 16) + d(hs[1], 15)) { left = hs[0]; right = hs[1]; } else { left = hs[1]; right = hs[0]; } }
  [[left, 33], [right, 54]].forEach(([h, a]) => { if (h) h.forEach((p, j) => { f[2 * (a + j)] = p.x; f[2 * (a + j) + 1] = p.y; }); });
  return f;
}

export async function startTracking() {
  const fs = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  const mk = (Cls, url, extra, delegate) => Cls.createFromOptions(fs, { baseOptions: { modelAssetPath: url, delegate }, runningMode: "VIDEO", ...extra });
  const P = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
  const H = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
  let pose, hands;
  try { pose = await mk(PoseLandmarker, P, { numPoses: 1 }, "GPU"); hands = await mk(HandLandmarker, H, { numHands: 2 }, "GPU"); }
  catch (e) { pose = await mk(PoseLandmarker, P, { numPoses: 1 }, "CPU"); hands = await mk(HandLandmarker, H, { numHands: 2 }, "CPU"); }
  return { pose, hands };
}

export async function startCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false });
  video.srcObject = stream; await video.play();
}

// Per-frame loop. onTick({ f, pr, hr, t }) runs for every new video frame.
export function runLoop(video, { pose, hands }, onTick) {
  let lastT = -1;
  const loop = () => {
    const t = performance.now();
    if (video.readyState >= 2 && t !== lastT) {
      lastT = t;
      const pr = pose.detectForVideo(video, t), hr = hands.detectForVideo(video, t);
      onTick({ f: buildFrame(pr, hr), pr, hr, t });
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

// Fixed-duration recorder. start(dur) resolves with the frames; feed() is called from onTick; returns progress 0..1 while active.
export function createRecorder() {
  let rec = null;
  return {
    get active() { return !!rec; },
    start: dur => new Promise(res => { rec = { frames: [], start: performance.now(), dur, done: res }; }),
    feed(f, t) {
      if (!rec) return null;
      if (f) rec.frames.push(f);
      const el = t - rec.start;
      if (el >= rec.dur) { const r = rec; rec = null; r.done(r.frames); return 1; }
      return Math.min(1, el / rec.dur);
    }
  };
}
