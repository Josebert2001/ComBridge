// TRACK B. Appearance settings: theme and text size. Pure bits exported for tests.
export const SIZES = ['m', 'l', 'x'];
export const THEME_KEY = 'combridge_theme';
export const SIZE_KEY = 'combridge_size';

export const resolveTheme = saved => (saved === 'light' || saved === 'dark' ? saved : 'system');

export const applyTheme = (doc, saved) => {
  const t = resolveTheme(saved);
  delete doc.dataset.theme;
  if (t !== 'system') doc.dataset.theme = t;
  return t;
};

export const resolveSize = saved => (SIZES.includes(saved) ? saved : 'm');

export const applySize = (doc, saved) => {
  const s = resolveSize(saved);
  doc.dataset.tsize = s;
  return s;
};

const read = (w, k) => { try { return w.localStorage.getItem(k); } catch (e) { return null; } };
const write = (w, k, v) => { try { v == null ? w.localStorage.removeItem(k) : w.localStorage.setItem(k, v); } catch (e) {} };

export function initSettings(w = window) {
  const doc = w.document.documentElement;
  const group = (name, apply, key) => {
    const saved = read(w, key);
    w.document.querySelectorAll(`input[name="${name}"]`).forEach(r => {
      r.checked = r.value === apply(doc, saved);
      r.addEventListener('change', () => { write(w, key, r.value); apply(doc, r.value); });
    });
  };
  group('theme', applyTheme, THEME_KEY);
  group('tsize', applySize, SIZE_KEY);
}
