// Wiring only: connects Track A (js/sign) to Track B (js/app). Keep logic out of this file.
import { TEACH_N, MIN_CLIP_FRAMES } from './core/constants.js';
import { emit, on } from './core/bus.js';
import { loadModel, decide } from './sign/recogniser.js';
import { startTracking, startCamera, runLoop, createRecorder } from './sign/capture.js';
import { createSegmenter } from './sign/segmenter.js';
import { createTaughtStore } from './sign/teach.js';
import * as ui from './app/ui.js';
import { buildSentence, speak, printLines } from './app/output.js';
import { toggleListening, stopListening, voiceSupported } from './app/voice.js';
import { createSession } from './app/session.js';
import { addToTray, applyAlt } from './app/tray.js';
import { createApproval } from './app/approve.js';
import { cameraWanted, micAllowed } from './app/presence.js';
import { routeOf } from './app/router.js';
import { initLayers, layerIsOpen } from './app/layers.js';

const { $ } = ui;
const video = $('video'), canvas = $('overlay');
let model = null, trackers = null, stopLoop = null, running = false, want = false, starting = null;
let busy = false, words = [], building = 0;
const approval = createApproval();
let taught = createTaughtStore(localStorage);
const recorder = createRecorder(), seg = createSegmenter();

const refreshTaught = () => ui.renderTaught(taught.all(), k => { if (ui.confirmDelete(k)) { taught.remove(k); refreshTaught(); } });
const closeDraft = msg => { if (approval.discard()) ui.hideApproval(msg); };
const setWords = next => {
  if (approval.open && next !== words) { closeDraft('Words changed. Make the sentence again.'); ui.toast('Words changed, make the sentence again'); }
  building++; words = next; refreshWords();
};
const refreshWords = () => ui.renderWords(words, i => setWords(words.filter((_, j) => j !== i)));
const addWord = w => { const next = addToTray(words, w); if (next !== words) setWords(next); };

// ---------- bus: recognition results -> UI/output ----------
// Recognised words only reach the tray. Nothing is added to the conversation or spoken until the user approves a sentence.
on('sign:result', r => {
  let shown = r.pick; // the word this result currently stands for in the tray
  ui.showResult(r, undefined, alt => {
    if (!shown) { addWord(alt); shown = alt; ui.toast(`Added "${alt}" to the tray`); return; }
    const a = applyAlt(words, shown, alt);
    if (a.changed) { setWords(a.words); shown = a.shown; ui.toast(`Changed to "${alt}"`); }
    else ui.toast('That word is no longer in the tray');
  });
  if (r.pick) addWord(r.pick);
});
on('sign:error', msg => ui.showResult(null, msg));
on('voice:text', t => ui.addMsg('voice', t));

async function recognise(frames) {
  if (frames.length < MIN_CLIP_FRAMES) return emit('sign:error', "Couldn't see you clearly. Step back so shoulders and hands are in view.");
  try { emit('sign:result', decide(await model.infer(frames), { mode: $('vocab').value, taught: taught.all(), meta: model.meta })); }
  catch (e) { console.error(e); emit('sign:error', 'Recognition failed. Please try again.'); }
}

// ---------- sign pipeline: started only when a mode needs the camera ----------
async function loadSign() {
  if (!model) {
    ui.setLoad(1, 3, 'Loading sign model…');
    model = await loadModel(ort);
    taught = createTaughtStore(localStorage, model.meta.embedding_dim, model.meta.version);
    if (taught.checkVersion()) $('teachInfo').textContent = 'Model updated, please re-teach your signs.';
    refreshTaught();
    $('wordlist').innerHTML = model.meta.labels.map(l => `<option value="${l}">`).join('');
  }
  if (!trackers) { ui.setLoad(2, 3, 'Loading hand tracking…'); trackers = await startTracking(); }
}
const releaseCamera = () => { video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; };

// Camera follows presence: only on Translate/Teach, tab visible, and a mode that needs it. Models/trackers stay loaded.
const reconcileCamera = () => {
  const on = cameraWanted({ route: routeOf(location.hash), mode: session.mode, teaching: session.teaching, visible: document.visibilityState === 'visible' });
  if (on) startSign(); else stopSign();
};
const reconcilePresence = () => {
  reconcileCamera();
  if (!micAllowed({ route: routeOf(location.hash), visible: document.visibilityState === 'visible' })) stopListening();
};
addEventListener('hashchange', reconcilePresence);
document.addEventListener('visibilitychange', reconcilePresence);

function startSign() {
  want = true;
  if (running) return Promise.resolve();
  ui.setStage('loading');
  if (starting) return starting;
  starting = (async () => {
    try {
      await loadSign();
      if (!want) return;
      ui.setLoad(3, 3, 'Starting camera…');
      await startCamera(video);
      if (!want) { releaseCamera(); return; }
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      if (video.videoWidth && video.videoHeight) $('stage')?.style.setProperty('--ar', (video.videoWidth / video.videoHeight).toFixed(4));
      running = true; ui.setStage('live'); ui.setStatus('Ready', 'ready'); ui.setReady(true);
      stopLoop = runLoop(video, trackers, ({ f, pr, hr, t }) => {
        ui.draw(canvas, pr, hr); ui.setPills(f);
        if (recorder.active) {
          const p = recorder.feed(f, t); ui.setProgress(p === 1 ? 0 : p);
        } else if ($('auto').checked && !session.teaching) {
          const clip = seg.push(f, t); ui.setLive(seg.on);
          if (clip) recognise(clip);
        }
      });
    } catch (e) {
      console.error(e);
      const d = ui.describeCameraError(e);
      ui.setStage(d.state, d.text); ui.setStatus(d.state === 'blocked' ? 'Camera blocked' : 'Could not start', 'err');
    } finally { starting = null; }
  })();
  return starting;
}
function stopSign() {
  want = false;
  recorder.start(0); // cancels any recording in progress
  stopLoop?.(); stopLoop = null; running = false;
  releaseCamera(); ui.setReady(false); ui.setLive(false); ui.setPills(null);
  ui.setStage('off'); ui.setStatus(trackers ? 'Camera off' : 'Voice ready', 'ready');
}

const session = createSession({
  storage: localStorage,
  sign: { start: reconcileCamera, stop: reconcileCamera }, // session says what the mode needs; presence decides
  voice: {
    supported: voiceSupported(),
    stop: stopListening,
    toggle: () => toggleListening({
      onMessage: t => emit('voice:text', t),
      onInterim: ui.setInterim,
      onState: ui.setListening,
      onError: ui.showVoiceError,
    }),
  },
  onChange: ({ mode, teaching }) => { ui.setMode(mode, voiceSupported(), teaching); ui.setTab(teaching); },
});

// ---------- buttons ----------
$('retryBtn').onclick = () => { if (want) { startSign(); } };
document.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener('change', () => {
  const m = session.setMode(r.value); ui.setMode(m, voiceSupported(), session.teaching);
  ui.toast({ sign: 'Sign: camera on, microphone off', voice: 'Voice: camera off, tap the mic to listen', both: 'Both: camera on, tap the mic to listen' }[m]);
}));
$('micBtn').onclick = () => session.toggleMic();

$('signBtn').onclick = async () => {
  if (busy || !running || !session.canSign()) return;
  busy = true; $('signBtn').disabled = true;
  try {
    ui.setPhase('countdown'); await ui.countdown();
    ui.setPhase('recording'); const fr = await recorder.start(+$('dur').value);
    ui.setPhase('recognising'); await recognise(fr);
  } finally { ui.setPhase('idle'); busy = false; $('signBtn').disabled = !running; }
};
addEventListener('keydown', e => {
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(e.target.tagName) && !layerIsOpen() && session.canSign()) { e.preventDefault(); $('signBtn').click(); }
});
$('tabUse').onclick = () => session.setTeaching(false);
$('tabTeach').onclick = () => session.setTeaching(true);

$('buildBtn').onclick = async () => {
  if (!words.length || approval.open) return;
  const ticket = ++building;
  ui.setBuilding(true);
  const text = await buildSentence(words);
  if (ticket !== building) return; // words changed while waiting: the sentence would be stale
  ui.setBuilding(false);
  if (approval.show(text)) ui.showApproval(text); else ui.toast('Could not make a sentence. Try again.');
};
$('approveBtn').onclick = () => {
  if (approval.open) approval.edit($('builtText').value); // take any inline edit
  const text = approval.approve();
  if (!text) { ui.toast('Type a sentence first, or discard'); return; }
  ui.hideApproval('Sentence approved'); ui.addMsg('sign', text);
  if ($('tts').checked) speak(text);
  if ($('printAuto').checked) printLines([{ who: 'Signer', text }]);
  words = []; refreshWords();
};
const transcript = () => [...document.querySelectorAll('#msgs .msg')].map(m => ({ who: m.querySelector('small span')?.textContent || '', text: m.querySelector('p')?.textContent || '' }));
const syncOut = () => { const has = transcript().length > 0; $('readBtn').disabled = !has; $('printBtn').disabled = !has; };
new MutationObserver(syncOut).observe($('msgs'), { childList: true });
$('readBtn').onclick = () => { const t = transcript().filter(l => l.who === 'Signer').pop(); if (t) speak(t.text); };
$('printBtn').onclick = () => printLines(transcript());
for (const id of ['tts', 'printAuto']) {
  try { const v = localStorage.getItem('combridge_out_' + id); if (v !== null) $(id).checked = v === '1'; } catch (e) {}
  $(id).addEventListener('change', () => { try { localStorage.setItem('combridge_out_' + id, $(id).checked ? '1' : '0'); } catch (e) {} });
}
$('editBtn').onclick = () => ui.setEditing($('builtText').readOnly);
$('builtText').addEventListener('input', e => approval.edit(e.target.value));
$('discardBtn').onclick = () => { closeDraft('Sentence discarded'); $('buildBtn').focus(); };
$('clearBtn').onclick = () => setWords([]);

$('teachBtn').onclick = async () => {
  const w = $('teachWord').value.trim().toLowerCase().slice(0, 40);
  if (!w) { $('teachInfo').textContent = 'Type a word first.'; return; }
  if (busy || !running) return; busy = true; $('teachBtn').disabled = true;
  let got = 0, misses = 0;
  ui.setTeachStep(0, TEACH_N, 0);
  for (let i = 0; i < TEACH_N; i++) {
    $('teachInfo').textContent = `Example ${i + 1} of ${TEACH_N}…`; ui.setTeachStep(got, TEACH_N, got);
    ui.setPhase('countdown'); await ui.countdown(); ui.setPhase('recording'); const fr = await recorder.start(+$('dur').value);
    if (fr.length < MIN_CLIP_FRAMES) {
      if (++misses >= 3) { $('teachInfo').textContent = 'Could not see you. Step back into view and try again.'; break; }
      $('teachInfo').textContent = 'Could not see you, retrying…'; i--; await new Promise(r => setTimeout(r, 800)); continue;
    }
    ui.setPhase('recognising');
    taught.add(w, (await model.infer(fr)).emb); got++; refreshTaught(); ui.setTeachStep(got, TEACH_N, got);
  }
  ui.setPhase('idle');
  if (got) $('teachInfo').textContent = `Saved ${got} examples of "${w}".`;
  busy = false; $('teachBtn').disabled = !running;
};
$('exportBtn').onclick = () => {
  const blob = new Blob([taught.exportJson()], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'combridge_taught.json'; a.click();
};
$('importFile').onchange = async e => {
  try { taught.importJson(await e.target.files[0].text()); refreshTaught(); $('teachInfo').textContent = 'Imported.'; }
  catch (err) { $('teachInfo').textContent = err.message === 'model mismatch' ? 'That export is from an older model, please re-teach.' : 'That file is not a ComBridge export.'; }
};
$('wipeBtn').onclick = () => { if (ui.confirmDelete('all words')) { taught.clear(); refreshTaught(); } };

initLayers({ presentText: ui.presentText });
ui.setTeachStep(0, TEACH_N);
refreshTaught(); refreshWords();
ui.setProgress(0);
session.start();
