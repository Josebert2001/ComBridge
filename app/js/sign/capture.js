// TRACK A. Camera + MediaPipe tracking + frame building + fixed-length recording.
import { FilesetResolver, PoseLandmarker, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { FRAME_LEN } from '../core/constants.js';
import { finitePoint, validPoint, validFrame, usableClip, trackingQuality, MAX_CLIP_FRAMES } from './quality.js';

// One frame: pose 0-32, left hand 33-53, right hand 54-74. Missing = zero.
export function buildFrame(pr, hr) {
  const pl = pr?.landmarks?.[0];
  if (!Array.isArray(pl) || pl.length !== 33 || !Array.from(pl).every(finitePoint)) return null;
  const f = new Float32Array(FRAME_LEN);
  for (let i = 0; i < 33; i++) {
    // Match training input: retain raw finite pose coordinates, even offscreen.
    f[2 * i] = pl[i].x; f[2 * i + 1] = pl[i].y;
  }
  const raw = hr?.landmarks;
  const hs = Array.isArray(raw) && raw.length <= 2
    ? raw.filter(h => Array.isArray(h) && h.length === 21 && Array.from(h).every(validPoint)) : [];
  // Without both pose wrists, left/right assignment is ambiguous: omit hands.
  if (!finitePoint(pl[15]) || !finitePoint(pl[16])) return f;
  const d = (h, i) => Math.hypot(h[0].x - pl[i].x, h[0].y - pl[i].y);
  let left = null, right = null;
  if (hs.length === 1) { d(hs[0], 15) <= d(hs[0], 16) ? left = hs[0] : right = hs[0]; }
  else if (hs.length === 2) {
    if (d(hs[0], 15) + d(hs[1], 16) <= d(hs[0], 16) + d(hs[1], 15)) { left = hs[0]; right = hs[1]; }
    else { left = hs[1]; right = hs[0]; }
  }
  for (const [h, a] of [[left, 33], [right, 54]]) {
    if (h) h.forEach((p, j) => { f[2 * (a + j)] = p.x; f[2 * (a + j) + 1] = p.y; });
  }
  return f;
}

function closeTrackers(...trackers) {
  for (const tracker of trackers) { try { tracker?.close(); } catch { /* Continue releasing the other tracker. */ } }
}

export async function startTracking() {
  const fs = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  const mk = (Cls, url, extra, delegate) => Cls.createFromOptions(fs, { baseOptions: { modelAssetPath: url, delegate }, runningMode: "VIDEO", ...extra });
  const P = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
  const H = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
  for (const delegate of ['GPU', 'CPU']) {
    let pose, hands;
    try {
      pose = await mk(PoseLandmarker, P, { numPoses: 1 }, delegate);
      hands = await mk(HandLandmarker, H, { numHands: 2 }, delegate);
      return { pose, hands };
    } catch (error) {
      closeTrackers(pose, hands);
      if (delegate === 'CPU') throw error;
    }
  }
}

export async function startCamera(video) {
  if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
    throw new Error('Camera unavailable: use HTTPS and a browser with camera support.');
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false });
    video.srcObject = stream;
    await video.play();
    return stream;
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    if (video?.srcObject === stream) video.srcObject = null;
    // Preserve browser error names (permission denied, missing or busy device).
    throw error;
  }
}

// Only a 16x16 local sample, at most twice a second. No retained pixels or network.
function lightMeter(video) {
  let ctx = null, last = -Infinity, light = 'unknown';
  try { ctx = globalThis.document?.createElement('canvas').getContext('2d', { willReadFrequently: true }); }
  catch { /* Quality remains unknown when pixel access is unavailable. */ }
  if (ctx) { ctx.canvas.width = 16; ctx.canvas.height = 16; }
  return t => {
    if (!ctx || t - last < 500) return light;
    last = t;
    try {
      ctx.drawImage(video, 0, 0, 16, 16);
      const pixels = ctx.getImageData(0, 0, 16, 16).data;
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4) sum += .2126 * pixels[i] + .7152 * pixels[i + 1] + .0722 * pixels[i + 2];
      light = sum / 256 < 40 ? 'low' : 'ok';
    } catch { light = 'unknown'; }
    return light;
  };
}

// Additive quality data for the UI; return a stop function for screen teardown.
export function runLoop(video, { pose, hands }, onTick) {
  let nextDue = null, lastVideoTime = -1, lastFresh = -Infinity, stopped = false, id;
  const measureLight = lightMeter(video);
  const loop = () => {
    if (stopped) return;
    try {
      const t = performance.now();
      const interval = 1000 / 30;
      if (nextDue === null) nextDue = t;
      if (t + .01 < nextDue) return;
      // Keep a stable cadence on 60 Hz displays rather than rounding to 3 RAFs.
      nextDue += Math.max(1, Math.floor((t - nextDue) / interval) + 1) * interval;
      const track = video.srcObject?.getVideoTracks?.()[0];
      const unavailable = video.readyState < 2 || video.paused || video.ended || track?.readyState === 'ended' || track?.muted;
      const fresh = !unavailable && Number.isFinite(video.currentTime) && video.currentTime !== lastVideoTime;
      // Duplicate decoded frames never become additional model samples. A heartbeat
      // after a stall lets active recordings finish without reusing stale landmarks.
      if (!fresh && !unavailable && t - lastFresh < 500) return;
      let pr = { landmarks: [] }, hr = { landmarks: [] }, f = null, trackingError = null;
      if (fresh) {
        lastVideoTime = video.currentTime; lastFresh = t;
        try {
          pr = pose.detectForVideo(video, t) || { landmarks: [] };
          hr = hands.detectForVideo(video, t) || { landmarks: [] };
          f = buildFrame(pr, hr);
        } catch (error) {
          pr = { landmarks: [] }; hr = { landmarks: [] };
          trackingError = String(error?.message || error);
        }
      }
      const quality = trackingQuality(pr, f, fresh ? measureLight(t) : 'unknown');
      quality.trackingError = trackingError;
      quality.cameraError = fresh ? null : unavailable ? 'Camera is not delivering frames.' : 'Camera frames stalled.';
      onTick({ f, pr, hr, t, quality });
    } finally {
      if (!stopped) id = requestAnimationFrame(loop);
    }
  };
  id = requestAnimationFrame(loop);
  return () => { stopped = true; cancelAnimationFrame(id); };
}

// Fixed-duration recording; resolve [] for insufficient hand data or cancellation.
export function createRecorder() {
  let rec = null;
  const finish = (accept = true) => {
    if (!rec) return;
    const r = rec; rec = null; clearTimeout(r.timer);
    r.done(accept && usableClip(r.frames) ? r.frames : []);
  };
  return {
    get active() { return !!rec; },
    start(dur) {
      finish(false);
      if (!Number.isFinite(dur) || dur <= 0 || dur > 10000) return Promise.resolve([]);
      return new Promise(done => {
        rec = { frames: [], start: performance.now(), last: -Infinity, dur, done };
        // Also settles when requestAnimationFrame is paused in a hidden tab.
        rec.timer = setTimeout(() => finish(), dur);
      });
    },
    feed(f, t) {
      if (!rec) return null;
      if (!Number.isFinite(t) || t < rec.start || t <= rec.last) return 0;
      rec.last = t;
      const elapsed = t - rec.start;
      if (elapsed <= rec.dur && validFrame(f)) {
        if (rec.frames.length >= MAX_CLIP_FRAMES) { finish(false); return 1; }
        rec.frames.push(f.slice());
      }
      if (elapsed >= rec.dur) { finish(); return 1; }
      return Math.min(1, elapsed / rec.dur);
    }
  };
}
