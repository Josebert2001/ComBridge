// TRACK B. Sentence tray helpers (pure).
export const MAX_WORDS = 20;

export function addToTray(words, w) {
  if (typeof w !== 'string' || !w.trim() || words[words.length - 1] === w) return words;
  const next = [...words, w];
  return next.length > MAX_WORDS ? next.slice(next.length - MAX_WORDS) : next;
}

// "Did you mean ...": swap the most recent occurrence of `from` for `to`. No match -> unchanged.
export function replaceLast(words, from, to) {
  const i = words.lastIndexOf(from);
  if (i < 0 || typeof to !== 'string' || !to.trim()) return words;
  const next = [...words]; next[i] = to;
  return next;
}

// "Did you mean" chip on one result. `shown` is the word this result currently stands for in the tray
// (starts as the pick). Tapping chips repeatedly keeps working: each tap swaps `shown` for the new word.
// Word not in the tray any more (cleared or approved) -> unchanged, changed:false.
export function applyAlt(words, shown, alt) {
  const next = replaceLast(words, shown, alt);
  return next === words ? { words, shown, changed: false } : { words: next, shown: alt, changed: true };
}
