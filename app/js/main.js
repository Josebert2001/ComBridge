// Wiring only: connects Track A (js/sign) to Track B (js/app). Keep logic out of this file.
import { TEACH_N, MIN_CLIP_FRAMES } from './core/constants.js';
import { emit, on } from './core/bus.js';
import { loadModel, decide } from './sign/recogniser.js';
import { startTracking, startCamera, runLoop, createRecorder } from './sign/capture.js';
import { createSegmenter } from './sign/segmenter.js';
import { createTaughtStore } from './sign/teach.js';
import * as ui from './app/ui.js';
import { buildSentence, speak } from './app/output.js';
import { toggleListening } from './app/voice.js';

const { $ } = ui;
const video = $('video'), canvas = $('overlay');
let model = null, teaching = false, busy = false, words = [];
let taught = createTaughtStore(localStorage);
const recorder = createRecorder(), seg = createSegmenter();

const refreshTaught = () => ui.renderTaught(taught.all(), k => { if (ui.confirmDelete(k)) { taught.remove(k); refreshTaught(); } });
const refreshWords = () => ui.renderWords(words, i => { words.splice(i, 1); refreshWords(); });
const addWord = w => { if (words[words.length - 1] !== w) { words.push(w); if (words.length > 20) words.shift(); refreshWords(); } };

// ---------- bus: recognition results -> UI/output ----------
on('sign:result', r => {
  ui.showResult(r);
  if (r.pick) { addWord(r.pick); ui.addMsg('sign', r.pick); if ($('tts').checked) speak(r.pick); }
});
on('sign:error', msg => ui.showResult(null, msg));
on('voice:text', t => ui.addMsg('voice', t));

async function recognise(frames) {
  if (frames.length < MIN_CLIP_FRAMES) return emit('sign:error', "Couldn't see you clearly. Step back so shoulders and hands are in view.");
  emit('sign:result', decide(await model.infer(frames), { mode: $('vocab').value, taught: taught.all(), meta: model.meta }));
}

async function init() {
  try {
    ui.setStatus('Loading sign model…');
    model = await loadModel(ort);
    taught = createTaughtStore(localStorage, model.meta.embedding_dim, model.meta.version);
    if (taught.checkVersion()) $('teachInfo').textContent = 'Model updated, please re-teach your signs.';
    refreshTaught();
    $('wordlist').innerHTML = model.meta.labels.map(l => `<option value="${l}">`).join('');
    ui.setStatus('Loading hand tracking…');
    const trackers = await startTracking();
    ui.setStatus('Starting camera…');
    await startCamera(video);
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    ui.setStatus('Ready', 'ready'); $('signBtn').disabled = false; $('teachBtn').disabled = false;
    runLoop(video, trackers, ({ f, pr, hr, t }) => {
      ui.draw(canvas, pr, hr); ui.setPills(f);
      if (recorder.active) {
        const p = recorder.feed(f, t); ui.setProgress(p === 1 ? 0 : p);
      } else if ($('auto').checked && !teaching) {
        const clip = seg.push(f, t); ui.setLive(seg.on);
        if (clip) recognise(clip);
      }
    });
  } catch (e) {
    console.error(e);
    ui.setStatus(e.name === 'NotAllowedError' ? 'Camera blocked: allow camera access and reload' : 'Could not start: ' + (e.message || e), 'err');
  }
}

// ---------- buttons ----------
$('signBtn').onclick = async () => {
  if (busy) return; busy = true; $('signBtn').disabled = true;
  await ui.countdown(); const fr = await recorder.start(+$('dur').value); await recognise(fr);
  busy = false; $('signBtn').disabled = false;
};
addEventListener('keydown', e => { if (e.code === 'Space' && !['INPUT', 'SELECT'].includes(e.target.tagName) && !teaching) { e.preventDefault(); $('signBtn').click(); } });
$('tabUse').onclick = () => { teaching = false; ui.setTab(false); };
$('tabTeach').onclick = () => { teaching = true; ui.setTab(true); };

$('buildBtn').onclick = async () => {
  if (!words.length) return;
  $('built').textContent = '…';
  const text = await buildSentence(words);
  $('built').textContent = text; ui.addMsg('sign', text); if ($('tts').checked) speak(text);
};
$('clearBtn').onclick = () => { words = []; refreshWords(); $('built').textContent = ''; };

$('micBtn').onclick = () => toggleListening({
  onMessage: t => emit('voice:text', t),
  onState: listening => { $('micBtn').classList.toggle('active', listening); $('micBtn').textContent = listening ? '● Listening…' : '🎤 Speak'; }
});

$('teachBtn').onclick = async () => {
  const w = $('teachWord').value.trim().toLowerCase().slice(0, 40);
  if (!w) { $('teachInfo').textContent = 'Type a word first.'; return; }
  if (busy) return; busy = true; $('teachBtn').disabled = true;
  let got = 0, misses = 0;
  for (let i = 0; i < TEACH_N; i++) {
    $('teachInfo').textContent = `Example ${i + 1} of ${TEACH_N}…`;
    await ui.countdown(); const fr = await recorder.start(+$('dur').value);
    if (fr.length < MIN_CLIP_FRAMES) {
      if (++misses >= 3) { $('teachInfo').textContent = 'Could not see you. Step back into view and try again.'; break; }
      $('teachInfo').textContent = 'Could not see you, retrying…'; i--; await new Promise(r => setTimeout(r, 800)); continue;
    }
    taught.add(w, (await model.infer(fr)).emb); got++; refreshTaught();
  }
  if (got) $('teachInfo').textContent = `Saved ${got} examples of "${w}".`;
  busy = false; $('teachBtn').disabled = false;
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

refreshTaught(); refreshWords();
init();
