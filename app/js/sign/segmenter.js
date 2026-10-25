// TRACK A. Continuous-mode segmenter: a pure state machine. push(frame, t) returns a clip (Float32Array[]) or null.
import { MIN_CLIP_FRAMES } from '../core/constants.js';
import { handCount, usableClip, validFrame } from './quality.js';

export const hasHand = f => handCount(f) > 0;

export function createSegmenter() {
  const seg = { on: false, frames: [], idle: 0, pre: [], cool: 0, start: 0, gap: 0 };
  return {
    get on() { return seg.on; },
    reset() { seg.on = false; seg.pre = []; seg.idle = 0; seg.frames = []; seg.gap = 0; },
    push(f, t) {
      if (!validFrame(f)) f = null;
      if (t < seg.cool) return null;
      if (!seg.on) {
        seg.pre.push(f); if (seg.pre.length > 6) seg.pre.shift();
        if (hasHand(f)) seg.idle = Math.min(seg.idle + 1, 3); else seg.idle = 0;
        if (seg.idle >= 3) { seg.on = true; seg.start = t; seg.frames = seg.pre.filter(Boolean); seg.gap = 0; }
        return null;
      }
      if (f) seg.frames.push(f);
      seg.gap = hasHand(f) ? 0 : seg.gap + 1;
      const len = t - seg.start;
      if (seg.gap >= 8 || len > 3000) {
        seg.on = false; seg.pre = []; seg.idle = 0; seg.cool = t + 400;
        const fr = seg.gap >= 8 ? seg.frames.slice(0, seg.frames.length - seg.gap) : seg.frames;
        if (len >= 450 && fr.length >= MIN_CLIP_FRAMES && usableClip(fr)) return fr;
      }
      return null;
    }
  };
}
