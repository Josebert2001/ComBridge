// Track B gap fixes: camera presence, approve-before-speak (NFR-02), alternative chips, tablet portrait layout.
// Runs with plain node: node tests/app/ui-gaps.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let n = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log('ok  ', name); },
  e => { console.error('FAIL', name, '\n', e); process.exitCode = 1; }
);
const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const imp = p => import('../../app/js/app/' + p);

// ---------- 1. camera presence ----------
await t('cameraWanted: camera only on use/teach, visible tab, camera mode', async () => {
  const { cameraWanted } = await imp('presence.js');
  const base = { route: 'use', mode: 'sign', teaching: false, visible: true };
  assert.equal(cameraWanted(base), true);
  assert.equal(cameraWanted({ ...base, mode: 'both' }), true);
  assert.equal(cameraWanted({ ...base, route: 'teach', teaching: true, mode: 'voice' }), true, 'teach recorder needs camera');
  assert.equal(cameraWanted({ ...base, mode: 'voice' }), false);
  for (const route of ['landing', 'about', 'settings', 'contribute']) assert.equal(cameraWanted({ ...base, route }), false, route);
  assert.equal(cameraWanted({ ...base, visible: false }), false);
});
await t('cameraWanted fails closed on missing or odd input', async () => {
  const { cameraWanted, micAllowed } = await imp('presence.js');
  for (const bad of [undefined, {}, { route: 'use', mode: 'sign' }, { route: 'use', mode: 'sign', visible: 'yes' }, { route: undefined, mode: 'sign', visible: true }, { route: 'use', mode: 'bogus', visible: true }])
    assert.equal(cameraWanted(bad), false, JSON.stringify(bad));
  assert.equal(micAllowed({ route: 'use', visible: true }), true);
  assert.equal(micAllowed({ route: 'about', visible: true }), false);
  assert.equal(micAllowed({ route: 'use', visible: false }), false);
  assert.equal(micAllowed(), false);
});
await t('main.js: camera and speech follow route + tab visibility, models are not reloaded', () => {
  const m = read('app/js/main.js');
  assert.ok(m.includes("addEventListener('hashchange'") && m.includes("'visibilitychange'"));
  assert.ok(/cameraWanted\(/.test(m) && /micAllowed\(/.test(m));
  assert.ok(/sign: \{ start: reconcileCamera, stop: reconcileCamera \}/.test(m), 'session cannot bypass presence');
  assert.ok(m.includes('stopListening()'), 'speech recognition stopped when away');
  assert.ok(m.includes('recorder.start(0)'), 'in-progress recording cancelled when the camera stops');
  const stop = m.slice(m.indexOf('function stopSign'), m.indexOf('const session'));
  assert.ok(!/model\s*=|trackers\s*=/.test(stop), 'stop keeps the loaded model and trackers');
  assert.ok(/getTracks\(\)\.forEach\(t => t\.stop\(\)\)/.test(m), 'tracks stopped so the browser camera indicator goes off');
});

// ---------- 2. nothing spoken before approval ----------
await t('approval: show/edit/approve/discard', async () => {
  const { createApproval } = await imp('approve.js');
  const a = createApproval();
  assert.equal(a.open, false); assert.equal(a.approve(), null, 'nothing to approve');
  assert.equal(a.show('  I need   water. '), true); assert.equal(a.open, true); assert.equal(a.text, 'I need water.');
  assert.equal(a.edited, false);
  a.edit('I need water now.'); assert.equal(a.edited, true);
  assert.equal(a.approve(), 'I need water now.'); assert.equal(a.open, false);
  assert.equal(a.approve(), null, 'approve is one-shot');
  a.show('Yes.'); assert.equal(a.discard(), true); assert.equal(a.approve(), null); assert.equal(a.discard(), false);
});
await t('approval fails closed: empty, whitespace, non-string never approve', async () => {
  const { createApproval } = await imp('approve.js');
  const a = createApproval();
  for (const bad of ['', '   ', null, undefined, 42, {}]) assert.equal(a.show(bad), false);
  assert.equal(a.open, false);
  a.show('Okay.'); a.edit('   '); assert.equal(a.approve(), null, 'blanked text cannot be approved'); assert.equal(a.open, true, 'draft stays open');
  a.edit(undefined); assert.equal(a.approve(), null);
  a.edit('Fixed.'); assert.equal(a.approve(), 'Fixed.');
  assert.equal(a.edit('x'), false, 'edit with no draft');
});
await t('main.js: only the Approve handler speaks or adds a signer bubble', () => {
  const m = read('app/js/main.js');
  assert.equal([...m.replace(/^import[^\n]*\n/gm, '').matchAll(/\bspeak\(/g)].length, 2, 'speak() only in Approve and the explicit Read aloud button');
  assert.ok(m.slice(m.indexOf("$('readBtn').onclick"), m.indexOf("$('printBtn').onclick")).includes('speak('), 'second speak() is the Read aloud button');
  assert.equal([...m.matchAll(/addMsg\('sign'/g)].length, 1, 'exactly one signer bubble');
  const ap = m.slice(m.indexOf("$('approveBtn').onclick"), m.indexOf("$('editBtn')"));
  assert.ok(ap.includes('speak(') && ap.includes("addMsg('sign'") && ap.includes('approval.approve()'));
  const res = m.slice(m.indexOf("on('sign:result'"), m.indexOf("on('sign:error'"));
  assert.ok(!res.includes('speak(') && !res.includes('addMsg('), 'recognised words stay silent');
  const build = m.slice(m.indexOf("$('buildBtn').onclick"), m.indexOf("$('approveBtn')"));
  assert.ok(!build.includes('speak(') && !build.includes('addMsg('), 'Make sentence does not speak');
  assert.ok(/on\('voice:text', t => ui\.addMsg\('voice', t\)\)/.test(m) && !/voice:text[^\n]*speak/.test(m), 'speaker transcripts are text only');
});
await t('markup: approve bar is labelled, hidden by default, keyboard buttons, live region', () => {
  const h = read('app/index.html');
  const bar = h.slice(h.indexOf('id="built"'), h.indexOf('id="builtLive"'));
  assert.ok(/id="built"[^>]*hidden/.test(h) && /role="group"/.test(bar));
  assert.ok(bar.includes('Machine guess, check before using'));
  for (const id of ['approveBtn', 'editBtn', 'discardBtn']) assert.ok(new RegExp(`<button id="${id}"[^>]*type="button"`).test(bar), id);
  assert.ok(/<textarea id="builtText"[^>]*readonly/.test(bar) && bar.includes('for="builtText"'));
  assert.ok(/id="builtLive"[^>]*aria-live="polite"/.test(h));
  const c = read('app/css/app.css');
  assert.ok(c.includes('.approve-btns .btn{flex:1 1 5.5rem}') && c.includes('min-height:var(--tap)'), '48px targets, wrap at 360');
});
await t('present view never shows the unapproved draft', () => {
  const u = read('app/js/app/ui.js');
  const line = u.split('\n').find(l => l.startsWith('export const presentText'));
  assert.ok(line && !line.includes('built'));
});

// ---------- 2b. "Did you mean" chips ----------
await t('applyAlt: swaps the tray word and keeps working on repeated taps', async () => {
  const { applyAlt } = await imp('tray.js');
  let r = applyAlt(['help', 'water'], 'water', 'fever');
  assert.deepEqual(r, { words: ['help', 'fever'], shown: 'fever', changed: true });
  r = applyAlt(r.words, r.shown, 'sick');
  assert.deepEqual(r.words, ['help', 'sick'], 'second chip tap still updates');
  assert.equal(r.shown, 'sick');
});
await t('applyAlt: word gone from tray -> unchanged, never invents a word', async () => {
  const { applyAlt } = await imp('tray.js');
  const w = ['help'];
  const r = applyAlt(w, 'water', 'fever');
  assert.equal(r.changed, false); assert.equal(r.words, w); assert.equal(r.shown, 'water');
  for (const bad of ['', '  ', null, undefined, 3]) assert.equal(applyAlt(['a'], 'a', bad).changed, false, String(bad));
  assert.equal(applyAlt([], 'a', 'b').changed, false);
});

// ---------- 3. tablet portrait layout ----------
await t('css: portrait tablet gets a one-column layout; laptop two-column rule kept', () => {
  const c = read('app/css/app.css');
  const i = c.indexOf('@media (min-width:720px) and (orientation:portrait)');
  assert.ok(i > 0, 'portrait tablet block');
  const blk = c.slice(i, c.indexOf('@media (min-width:1100px)'));
  assert.ok(blk.includes('grid-template-columns:minmax(0,1fr)') && blk.includes('grid-template-rows:auto minmax(0,1fr)'));
  assert.ok(blk.includes('.side .grow{grid-column:1/-1'), 'conversation spans full width and takes the remaining height');
  assert.ok(c.includes('grid-template-columns:minmax(0,1.3fr) minmax(19rem,1fr)'), 'laptop two-column kept');
});

console.log(`${n} passed`);
