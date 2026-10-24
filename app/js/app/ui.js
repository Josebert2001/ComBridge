// TRACK B. All DOM rendering. No recognition logic here.
import { BONES, HB } from './skeleton.js';

export const $ = id => document.getElementById(id);
export const setStatus = (t, c) => { $('statusText').textContent = t; $('status').className = c || ''; };

export function renderTaught(taught, onDelete) {
  const el = $('taught'); el.innerHTML = '';
  const ks = Object.keys(taught).sort();
  if (!ks.length) el.innerHTML = '<span class="hint">Nothing taught yet.</span>';
  ks.forEach(k => {
    const c = document.createElement('span'); c.className = 'chip'; c.textContent = k;
    const b = document.createElement('b'); b.textContent = taught[k].length; c.appendChild(b);
    c.title = 'Click to delete'; c.style.cursor = 'pointer'; c.onclick = () => onDelete(k); el.appendChild(c);
  });
}
export const confirmDelete = k => window.confirm ? window.confirm(`Delete taught examples for "${k}"?`) : true;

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
export const setProgress = p => { $('rec').style.width = (p * 100) + '%'; };

export async function countdown() {
  const c = $('count'); c.style.display = 'flex';
  for (const n of [3, 2, 1]) { c.textContent = n; await new Promise(r => setTimeout(r, 600)); }
  c.textContent = 'Go'; setTimeout(() => c.style.display = 'none', 300);
}

export function showResult(r, err) {
  const w = $('word'), alts = $('alts'); alts.innerHTML = '';
  if (err) { w.textContent = '—'; w.className = ''; $('conf').textContent = err; return; }
  if (!r.pick) { w.textContent = "Didn't recognise that"; w.className = 'none'; $('conf').textContent = 'Not one of the words it knows (or unclear). Try again, or teach it in the Teach tab.'; }
  else { w.textContent = r.pick; w.className = ''; $('conf').textContent = `${Math.round(r.conf * 100)}% match`; }
  r.top.forEach(({ w: lab, s, tag }) => {
    const d = document.createElement('div'); d.className = 'alt';
    d.innerHTML = `<span></span><span class="bar"><b style="width:${(s * 100).toFixed(0)}%"></b></span><span>${Math.round(s * 100)}%</span>`;
    d.firstChild.textContent = lab + (tag ? ' ★' : ''); alts.appendChild(d);
  });
}

export function renderWords(words, onRemove) {
  const el = $('sentence'); el.innerHTML = '';
  if (!words.length) { el.innerHTML = '<span class="hint">Recognised words collect here. Click a word to remove it.</span>'; return; }
  words.forEach((w, i) => { const t = document.createElement('span'); t.className = 'tok'; t.textContent = w; t.onclick = () => onRemove(i); el.appendChild(t); });
}

export function addMsg(kind, text) {
  $('empty')?.remove();
  const m = document.createElement('div'); m.className = 'msg ' + kind;
  const s = document.createElement('small'); s.textContent = kind === 'sign' ? 'Signer' : 'Speaker'; m.appendChild(s); m.appendChild(document.createTextNode(text));
  $('msgs').appendChild(m); $('msgs').scrollTop = 1e9;
}

export const setTab = teaching => { $('app').classList.toggle('teaching', teaching); $('tabUse').classList.toggle('on', !teaching); $('tabTeach').classList.toggle('on', teaching); };
