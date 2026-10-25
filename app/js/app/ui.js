// TRACK B. All DOM rendering. No recognition logic here; it only renders what it is given.
import { BONES, HB } from './skeleton.js';
import { MODE_NOTES, VOICE_UNSUPPORTED } from './mode.js';

export const $ = id => document.getElementById(id);
export const setStatus = (t, c) => { $('statusText').textContent = t; $('status').className = c || ''; };

const textChanged = () => document.dispatchEvent(new Event('cb:text'));
const state = { words: [], lastSign: '' };
// Never the unapproved draft: the hand-off view shows tray words or the last approved sentence.
export const presentText = () => (state.words.join(' ') || state.lastSign);

// ---------- camera / model stage ----------
// Maps a getUserMedia / loader error to something a person can act on.
export function describeCameraError(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return { state: 'blocked', text: 'The camera is blocked. Allow camera access for this site (the camera icon in the address bar), then press Retry.' };
  if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError') return { state: 'error', text: 'No camera found. Plug one in, or switch to Voice, then press Retry.' };
  if (n === 'NotReadableError' || n === 'TrackStartError') return { state: 'error', text: 'Your camera is in use by another app or tab. Close it there, then press Retry.' };
  return { state: 'error', text: ((e && e.message) || 'Something went wrong starting the camera.') + ' Press Retry.' };
}

// state: off | loading | live | blocked | error
export function setStage(st, text) {
  $('app').dataset.stage = st;
  $('stageState').dataset.state = st;
  $('stageMsg').textContent = text || ({ loading: 'Loading…', off: 'Camera is off' }[st] || '');
  $('loadBar').hidden = st !== 'loading';
  $('retryBtn').hidden = st !== 'blocked' && st !== 'error';
  if (st !== 'loading') $('loadBar').value = 0;
}
export function setLoad(step, total, text) {
  $('loadBar').max = total; $('loadBar').value = step; $('stageMsg').textContent = text;
  setStatus(text);
}
export const setReady = on => { $('signBtn').disabled = !on; $('teachBtn').disabled = !on; };

// ---------- mode ----------
export function setMode(mode, voiceOk = true, teaching = false) {
  $('app').dataset.mode = teaching ? 'sign' : mode; // Teach always uses the camera view
  document.querySelectorAll('input[name="mode"]').forEach(r => {
    r.checked = r.value === mode;
    if (r.value !== 'sign') { r.disabled = !voiceOk; r.parentElement.title = voiceOk ? '' : VOICE_UNSUPPORTED; }
  });
  $('micBtn').disabled = !voiceOk;
  $('modeNote').textContent = voiceOk ? MODE_NOTES[mode] : VOICE_UNSUPPORTED;
}

// ---------- voice ----------
export function setListening(on) {
  const b = $('micBtn'), c = $('captions');
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.classList.toggle('listening', on);
  $('micLbl').textContent = on ? 'Listening…' : 'Speak';
  $('app').dataset.listening = on ? 'yes' : 'no';
  if (on) { c.dataset.kind = 'live'; $('interim').textContent = ''; }
  else if (c.dataset.kind !== 'error') { c.dataset.kind = ''; $('interim').textContent = ''; }
}
export function setInterim(t) { if ($('captions').dataset.kind !== 'error') $('interim').textContent = t || ''; }
export function showVoiceError(code, msg) {
  $('captions').dataset.kind = 'error'; $('interim').textContent = msg;
  toast(msg);
}

let toastTimer = 0;
export function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

export function initOffline() {
  const sync = () => { const off = navigator.onLine === false; $('offline').hidden = !off; document.body.classList.toggle('is-offline', off); };
  addEventListener('online', sync); addEventListener('offline', sync); sync();
}

// ---------- taught signs (Teach screen) ----------
export function renderTaught(taught, onDelete) {
  const el = $('taught'); el.replaceChildren();
  const ks = Object.keys(taught).sort();
  if (!ks.length) { const h = document.createElement('span'); h.className = 'hint'; h.textContent = 'Nothing taught yet.'; el.appendChild(h); }
  ks.forEach(k => {
    const c = document.createElement('button'); c.type = 'button'; c.className = 'chip';
    c.textContent = k; c.title = 'Delete "' + k + '"'; c.setAttribute('aria-label', `Delete ${k}, ${taught[k].length} examples`);
    const b = document.createElement('b'); b.textContent = taught[k].length; c.appendChild(b);
    c.onclick = () => onDelete(k); el.appendChild(c);
  });
}
export const confirmDelete = k => window.confirm ? window.confirm(`Delete taught examples for "${k}"?`) : true;

export function setTeachStep(done, total, current = -1) {
  const ol = $('teachDots');
  while (ol.children.length < total) ol.appendChild(document.createElement('li'));
  while (ol.children.length > total) ol.lastChild.remove();
  [...ol.children].forEach((li, i) => { li.className = i < done ? 'done' : i === current ? 'now' : ''; });
  ol.setAttribute('aria-label', `${done} of ${total} examples recorded`);
}

// ---------- overlay + pills ----------
export function draw(canvas, pr, hr) {
  const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height; ctx.clearRect(0, 0, W, H);
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(24,194,156,.9)';
  if (pr.landmarks?.length) { const l = pr.landmarks[0]; BONES.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(l[a].x * W, l[a].y * H); ctx.lineTo(l[b].x * W, l[b].y * H); ctx.stroke(); }); }
  ctx.strokeStyle = 'rgba(245,185,66,.95)'; ctx.fillStyle = '#fff'; ctx.lineWidth = 2;
  (hr.landmarks || []).forEach(l => { HB.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(l[a].x * W, l[a].y * H); ctx.lineTo(l[b].x * W, l[b].y * H); ctx.stroke(); }); l.forEach(p => { ctx.beginPath(); ctx.arc(p.x * W, p.y * H, 2.5, 0, 7); ctx.fill(); }); });
}

export function setPills(f) {
  $('pPose').className = 'pill ' + (f ? 'on' : 'off');
  $('pL').className = 'pill ' + (f && f[66] + f[67] ? 'on' : 'off');
  $('pR').className = 'pill ' + (f && f[108] + f[109] ? 'on' : 'off');
}
export const setLive = on => { $('pLive').style.display = on ? '' : 'none'; };

// Recording progress ring around the Sign button (r = 34, circumference ~ 213.6).
const RING = 2 * Math.PI * 34;
export const setProgress = p => {
  const arc = $('rec'); arc.style.strokeDasharray = RING.toFixed(1);
  arc.style.strokeDashoffset = (RING * (1 - Math.min(1, Math.max(0, p || 0)))).toFixed(1);
};

// phase: idle | countdown | recording | recognising
const PHASES = { countdown: 'Get ready…', recording: 'Recording…', recognising: 'Recognising…' };
export function setPhase(p) {
  $('app').dataset.phase = p;
  $('phase').textContent = PHASES[p] || '';
  $('phase').hidden = !PHASES[p];
  if (p === 'recognising') { $('resultTag').textContent = 'Recognising…'; $('resultCard').dataset.state = 'busy'; }
  if (p !== 'recording') setProgress(0);
}

export async function countdown() {
  const c = $('count'); c.style.display = 'flex';
  for (const n of [3, 2, 1]) { c.textContent = n; await new Promise(r => setTimeout(r, 600)); }
  c.textContent = 'Go'; setTimeout(() => c.style.display = 'none', 300);
}

// ---------- result card ----------
export function confidenceLevel(conf) { return conf >= 0.8 ? 'high' : conf >= 0.62 ? 'mid' : 'low'; }

export function showResult(r, err, onPick) {
  const w = $('word'), alts = $('alts'), card = $('resultCard'), meter = $('meter');
  alts.replaceChildren(); $('altsLabel').hidden = true;
  const setMeter = pct => { meter.style.setProperty('--v', pct + '%'); meter.setAttribute('aria-valuenow', String(pct)); };
  if (err) {
    w.textContent = '—'; w.className = ''; $('conf').textContent = err;
    card.dataset.state = 'error'; $('resultTag').textContent = 'Try again'; setMeter(0); return;
  }
  const pct = Math.round((r.conf || 0) * 100);
  if (!r.pick) {
    w.textContent = "Didn't recognise that"; w.className = 'none';
    $('conf').textContent = 'Not one of the words it knows, or unclear. Tap the closest match below, try again, or teach it in Teach.';
    card.dataset.state = 'none'; $('resultTag').textContent = 'Not sure'; setMeter(pct);
  } else {
    const lvl = confidenceLevel(r.conf);
    w.textContent = r.pick; w.className = lvl === 'high' ? '' : 'unsure';
    $('conf').textContent = `${pct}% match` + (lvl === 'high' ? '' : ' · check this one');
    card.dataset.state = lvl; $('resultTag').textContent = lvl === 'high' ? 'Recognised' : 'Probably';
    setMeter(pct);
  }
  const top = r.top || [];
  if (top.length) { $('altsLabel').hidden = false; $('altsLabel').textContent = r.pick && r.conf >= 0.8 ? 'Other possibilities' : 'Did you mean'; }
  top.forEach(({ w: lab, s, tag }) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'altchip';
    b.setAttribute('aria-pressed', lab === r.pick ? 'true' : 'false');
    const name = document.createElement('span'); name.textContent = lab + (tag ? ' ★' : '');
    const val = document.createElement('b'); val.textContent = Math.round(s * 100) + '%';
    b.append(name, val);
    b.onclick = () => { onPick?.(lab); alts.querySelectorAll('.altchip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
    alts.appendChild(b);
  });
}

// ---------- tray + conversation ----------
export function renderWords(words, onRemove) {
  state.words = [...words];
  const el = $('sentence'); el.replaceChildren();
  $('buildBtn').disabled = !words.length; $('clearBtn').disabled = !words.length;
  if (!words.length) { const h = document.createElement('span'); h.className = 'hint'; h.textContent = 'Recognised words collect here. Tap a word to remove it.'; el.appendChild(h); }
  words.forEach((w, i) => {
    const t = document.createElement('button'); t.type = 'button'; t.className = 'tok';
    t.setAttribute('aria-label', `Remove ${w}`);
    const s = document.createElement('span'); s.textContent = w;
    const x = document.createElement('i'); x.setAttribute('aria-hidden', 'true'); x.textContent = '×';
    t.append(s, x); t.onclick = () => onRemove(i); el.appendChild(t);
  });
  textChanged();
}

// ---------- approval bar (machine-built sentence waits here until the user approves it) ----------
export function showApproval(text) {
  const box = $('built'), ta = $('builtText');
  box.hidden = false; ta.value = text; ta.readOnly = true; setEditing(false);
  $('builtLive').textContent = `Sentence ready. Machine guess, check before using. ${text}`;
  $('approveBtn').focus();
}
export function setEditing(on) {
  const ta = $('builtText'), b = $('editBtn');
  ta.readOnly = !on; b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.textContent = on ? 'Done' : 'Edit';
  if (on) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
export function hideApproval(announce = '') {
  $('built').hidden = true; $('builtText').value = ''; setEditing(false);
  $('builtLive').textContent = announce;
}
export const setBuilding = on => { $('buildBtn').disabled = on || !state.words.length; if (on) $('builtLive').textContent = 'Making sentence…'; };

export function addMsg(kind, text) {
  $('empty')?.remove();
  const m = document.createElement('div'); m.className = 'msg ' + kind;
  const s = document.createElement('small');
  const who = document.createElement('span'); who.textContent = kind === 'sign' ? 'Signer' : 'Speaker';
  const tm = document.createElement('time'); tm.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  s.append(who, tm);
  const p = document.createElement('p'); p.textContent = text;
  m.append(s, p);
  const box = $('msgs'); box.appendChild(m); box.scrollTop = box.scrollHeight;
  if (kind === 'sign') state.lastSign = text;
  textChanged();
}

export const setTab = teaching => $('app').classList.toggle('teaching', teaching);
