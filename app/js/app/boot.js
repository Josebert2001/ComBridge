// TRACK B. Entry module. The landing stays free of camera, microphone and model downloads:
// js/main.js (integration wiring, owned by the integrator) loads only after the user picks Use or Teach.
import { initRouter } from './router.js';
import { initSettings } from './settings.js';
import { setStatus, initOffline } from './ui.js';
import { META_URL } from '../sign/recogniser.js';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/ort.min.js';
let pending = null;

function loadOrt() {
  if (window.ort) return Promise.resolve();
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = ORT;
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => no(new Error('Could not download the sign-model runtime (onnxruntime-web). Check your connection and reload.'));
    document.head.appendChild(s);
  });
}

function loadApp() {
  return pending ||= (async () => {
    try {
      setStatus('Preparing…');
      await loadOrt();
      await import('../main.js');
    } catch (e) {
      setStatus(e.message || 'Could not start.', 'err');
      pending = null;
    }
  })();
}

function initAbout() {
  const v = document.getElementById('aboutVersion');
  if (!v) return;
  fetch(META_URL)
    .then(r => (r.ok ? r.json() : null))
    .then(m => {
      if (!m) return;
      v.textContent = 'combridge_v' + m.version;
      const s = document.getElementById('aboutSigns');
      if (s) s.textContent = Array.isArray(m.labels) ? m.labels.length + ' NSL words' : '—';
      const a = document.getElementById('aboutAcc');
      if (a) a.textContent = typeof m.asl_accuracy_unseen_signers === 'number' ? (m.asl_accuracy_unseen_signers * 100).toFixed(1) + '%' : '—';
    })
    .catch(() => {});
}

initRouter({ loadApp });
initSettings();
initOffline();
initAbout();
