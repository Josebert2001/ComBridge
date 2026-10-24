// TRACK B. Overlay layers: Options sheet and the "Show to the other person" full-screen view.
// Focus is trapped while a layer is open, Esc closes it, focus returns to the opener.

// Pure helpers (tested in node).
export const PRESENT_SIZES = [2.5, 3.5, 5, 7, 9, 12]; // rem
export const PRESENT_KEY = 'combridge_present_size';
export const clampIndex = (i, n = PRESENT_SIZES.length) => (Number.isInteger(i) ? Math.min(n - 1, Math.max(0, i)) : 2);
export const stepSize = (i, dir, n = PRESENT_SIZES.length) => clampIndex(clampIndex(i, n) + (dir < 0 ? -1 : 1), n);
// Next focus index inside a trap of `len` items; -1 when there is nothing to focus.
export const wrapFocus = (i, len, back) => (len <= 0 ? -1 : back ? (i <= 0 ? len - 1 : i - 1) : (i < 0 || i >= len - 1 ? 0 : i + 1));

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const visible = el => !el.hidden && el.getClientRects().length > 0;

let openLayerState = null;

export function openLayer(root, opener) {
  if (openLayerState) closeLayer();
  root.hidden = false;
  document.body.classList.add('lock');
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); closeLayer(); return; }
    if (e.key !== 'Tab') return;
    const items = [...root.querySelectorAll(FOCUSABLE)].filter(visible);
    if (!items.length) { e.preventDefault(); return; }
    const at = items.indexOf(document.activeElement);
    if (at < 0 || (e.shiftKey && at === 0) || (!e.shiftKey && at === items.length - 1)) {
      e.preventDefault(); items[wrapFocus(at, items.length, e.shiftKey)].focus();
    }
  };
  document.addEventListener('keydown', onKey, true);
  openLayerState = { root, opener, onKey };
  const first = root.querySelector('[data-autofocus]') || [...root.querySelectorAll(FOCUSABLE)].filter(visible)[0];
  first?.focus();
}

export function closeLayer() {
  const s = openLayerState; if (!s) return;
  openLayerState = null;
  document.removeEventListener('keydown', s.onKey, true);
  s.root.hidden = true;
  document.body.classList.remove('lock');
  try { s.opener?.focus(); } catch (e) {}
}

export const layerIsOpen = () => !!openLayerState;

export function initLayers({ presentText }) {
  const $ = id => document.getElementById(id);
  const sheet = $('sheet'), present = $('present');
  let idx = 2;
  try { idx = clampIndex(parseInt(localStorage.getItem(PRESENT_KEY), 10)); } catch (e) {}

  const paintPresent = () => {
    const t = (presentText() || '').trim();
    const out = $('presentText');
    out.textContent = t || 'Nothing to show yet.';
    out.classList.toggle('empty', !t);
    present.style.setProperty('--present', PRESENT_SIZES[idx] + 'rem');
    $('sizeDown').disabled = idx === 0; $('sizeUp').disabled = idx === PRESENT_SIZES.length - 1;
  };
  const resize = dir => {
    idx = stepSize(idx, dir);
    try { localStorage.setItem(PRESENT_KEY, String(idx)); } catch (e) {}
    paintPresent();
  };

  $('moreBtn').addEventListener('click', e => openLayer(sheet, e.currentTarget));
  $('showBtn').addEventListener('click', e => { paintPresent(); openLayer(present, e.currentTarget); });
  $('sizeDown').addEventListener('click', () => resize(-1));
  $('sizeUp').addEventListener('click', () => resize(1));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeLayer));
  // Live: new recognised text appears in the hand-off view while it is open.
  document.addEventListener('cb:text', () => { if (!present.hidden) paintPresent(); });
}
