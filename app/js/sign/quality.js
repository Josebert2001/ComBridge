// Capture validation shared by button mode, continuous mode and the model boundary.
import { FRAME_LEN, MIN_CLIP_FRAMES } from '../core/constants.js';

export function validFrame(f) {
  if (!(f instanceof Float32Array) || f.length !== FRAME_LEN) return false;
  for (let i = 0; i < f.length; i++) {
    const v = f[i];
    if (!Number.isFinite(v) || (i >= 66 && (v < 0 || v > 1))) return false;
  }
  return true;
}

export function handCount(f) {
  if (!validFrame(f)) return 0;
  let count = 0;
  for (const start of [66, 108]) {
    for (let i = start; i < start + 42; i++) {
      if (f[i] !== 0) { count++; break; }
    }
  }
  return count;
}

// Bound work before inspecting untrusted/uploaded clips. Live capture is much smaller.
export const MAX_CLIP_FRAMES = 10000;
export function usableClip(frames) {
  if (!Array.isArray(frames) || frames.length < MIN_CLIP_FRAMES || frames.length > MAX_CLIP_FRAMES) return false;
  let hands = 0;
  for (const f of frames) {
    if (!validFrame(f)) return false;
    if (handCount(f)) hands++;
  }
  return hands >= MIN_CLIP_FRAMES;
}

export const finitePoint = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
export const validPoint = p => finitePoint(p) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
export const visiblePoint = p => finitePoint(p) && (p.visibility === undefined || (Number.isFinite(p.visibility) && p.visibility >= .5));

export function trackingQuality(pr, f, light = 'unknown') {
  const p = pr?.landmarks?.[0];
  const shoulders = visiblePoint(p?.[11]) && visiblePoint(p?.[12]);
  return {
    handsVisible: handCount(f),
    bodyVisible: !!shoulders,
    // Framing heuristic, not a measured physical distance.
    tooClose: !!(shoulders && (Math.hypot(p[11].x - p[12].x, p[11].y - p[12].y) > .65 ||
      [p[11], p[12]].some(s => s.x < .03 || s.x > .97 || s.y < .03 || s.y > .97))),
    light,
    trackingError: null,
    cameraError: null
  };
}
