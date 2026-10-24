// Wiring only: connects Track A (js/sign) to Track B (js/app). Keep logic out of this file.
import { TEACH_N, MIN_CLIP_FRAMES } from './core/constants.js';
import { emit, on } from './core/bus.js';
import { loadModel, decide } from './sign/recogniser.js';
import { startTracking, startCamera, runLoop, createRecorder } from './sign/capture.js';
import { createSegmenter } from './sign/segmenter.js';
import { createTaughtStore } from './sign/teach.js';
import * as ui from './app/ui.js';
import { buildSentence, speak } from './app/output.js';
import { toggleListening, stopListening, voiceSupported } from './app/voice.js';
import { createSession } from './app/session.js';
import { addToTray, replaceLast } from './app/tray.js';
import { initLayers, layerIsOpen } from './app/layers.js';

const { $ } = ui;
const video = $('video'), canvas = $('overlay');
let model = null, trackers = null, stopLoop = null, running = false, want = false, starting = null;
let busy = false, words = [];
let taught = createTaughtStore(localStorage);
const recorder = createRecorder(), seg = createSegmenter();

const refreshTaught = () => ui.renderTaught(taught.all(), k => { if (ui.confirmDelete(k)) { taught.remove(k); refreshTaught(); } });
const setWords = next => { words = next; $('built').textContent = ''; refreshWords(); };
const refreshWords = () => ui.renderWords(words, i => setWords(words.filter((_, j) => j !== i)));
const addWord = w => { const next = addToTray(words, w); if (next !== words) setWords(next); };

// ---------- bus: recognition results -> UI/output ----------
on('sign:result', r => {
  ui.showResult(r, undefined, alt => {
    if (r.pick) { setWords(replaceLast(words, r.pick, alt)); ui.toast(`Changed to "${alt}"`); }
    else { addWord(alt); ui.addMsg('sign', alt); if ($('tts').checked) speak(alt); }
  });
  if (r.pick) { addWord(r.pick); ui.addMsg('sign', r.pick); if ($('tts').checked) speak(r.pick); }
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
  stopLoop?.(); stopLoop = null; running = false;
  releaseCamera(); ui.setReady(false); ui.setLive(false); ui.setPills(null);
  ui.setStage('off'); ui.setStatus(trackers ? 'Camera off' : 'Voice ready', 'ready');
}

const session = createSession({
  storage: localStorage,
  sign: { start: startSign, stop: stopSign },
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
  if (!words.length) return;
  $('built').textContent = '…';
  const text = await buildSentence(words);
  $('built').textContent = text; ui.addMsg('sign', text); if ($('tts').checked) speak(text);
};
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
