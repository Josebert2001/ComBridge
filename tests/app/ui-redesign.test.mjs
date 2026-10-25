// Track B UI redesign tests: input mode choice, mic/camera gating, voice errors, layers, markup wiring.
// Runs with plain node: node tests/app/ui-redesign.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODES, MODE_KEY, resolveMode, needsCamera, needsMic, loadMode, saveMode, MODE_NOTES, VOICE_UNSUPPORTED } from '../../app/js/app/mode.js';
import { createSession } from '../../app/js/app/session.js';
import { describeVoiceError, voiceSupported, toggleListening, stopListening } from '../../app/js/app/voice.js';
import { addToTray, replaceLast, MAX_WORDS } from '../../app/js/app/tray.js';
import { stepSize, clampIndex, wrapFocus, PRESENT_SIZES } from '../../app/js/app/layers.js';
import { describeCameraError, confidenceLevel } from '../../app/js/app/ui.js';

let n = 0;
const t = (name, fn) => Promise.resolve(fn()).then(
  () => { n++; console.log('ok  ', name); },
  e => { console.error('FAIL', name, '\n', e); process.exitCode = 1; }
);
const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const store = (init = {}) => { const m = { ...init }; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, m }; };
const rig = (init, supported = true) => {
  const calls = [];
  const storage = store(init);
  const s = createSession({
    storage,
    sign: { start: () => calls.push('sign.start'), stop: () => calls.push('sign.stop') },
    voice: { supported, toggle: () => calls.push('voice.toggle'), stop: () => calls.push('voice.stop') },
    onChange: () => calls.push('change'),
  });
  return { s, calls, storage };
};

await t('mode: three modes, unknown values and unsupported voice fall back to Sign', () => {
  assert.deepEqual(MODES, ['sign', 'voice', 'both']);
  for (const m of MODES) assert.equal(resolveMode(m, true), m);
  assert.equal(resolveMode('banana', true), 'sign');
  assert.equal(resolveMode(null), 'sign');
  assert.equal(resolveMode('voice', false), 'sign');
  assert.equal(resolveMode('both', false), 'sign');
});

await t('mode: camera only for sign/both/teach, microphone only for voice/both', () => {
  assert.equal(needsCamera('sign'), true); assert.equal(needsCamera('both'), true); assert.equal(needsCamera('voice'), false);
  assert.equal(needsCamera('voice', true), true, 'Teach needs the camera in any mode');
  assert.equal(needsCamera('voice', 'yes'), false, 'only a real true counts');
  assert.equal(needsMic('sign'), false); assert.equal(needsMic('voice'), true); assert.equal(needsMic('both'), true);
});

await t('mode: storage failures never throw', () => {
  const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); } };
  assert.equal(loadMode(bad), null);
  saveMode(bad, 'voice');
  const ok = store(); saveMode(ok, 'both'); assert.equal(ok.m[MODE_KEY], 'both'); assert.equal(loadMode(ok), 'both');
});

await t('mode: notes are one line, voice notes mention the browser vendor, Sign says the mic stays off', () => {
  for (const m of MODES) assert.ok(MODE_NOTES[m] && !MODE_NOTES[m].includes('\n'));
  assert.match(MODE_NOTES.voice, /browser vendor/);
  assert.match(MODE_NOTES.both, /browser vendor/);
  assert.match(MODE_NOTES.sign, /microphone stays off/i);
  assert.ok(VOICE_UNSUPPORTED.length < 200);
});

await t('session: Sign mode starts the camera and can never reach the microphone', () => {
  const { s, calls } = rig();
  s.start();
  assert.equal(s.mode, 'sign');
  assert.ok(calls.includes('sign.start'));
  assert.equal(s.toggleMic(), false);
  assert.ok(!calls.includes('voice.toggle'), 'microphone must not be requested in Sign mode');
});

await t('session: Voice mode never starts the camera; mic only after toggleMic', () => {
  const { s, calls } = rig({ [MODE_KEY]: 'voice' });
  s.start();
  assert.equal(s.mode, 'voice');
  assert.ok(!calls.includes('sign.start'), 'camera must not start in Voice mode');
  assert.ok(calls.includes('sign.stop'));
  assert.ok(!calls.includes('voice.toggle'), 'choosing Voice alone must not touch the microphone');
  assert.equal(s.toggleMic(), true);
  assert.ok(calls.includes('voice.toggle'));
  assert.equal(s.canSign(), false);
});

await t('session: Both starts the camera, mic still waits for a tap', () => {
  const { s, calls } = rig({ [MODE_KEY]: 'both' });
  s.start();
  assert.ok(calls.includes('sign.start')); assert.ok(!calls.includes('voice.toggle'));
  assert.equal(s.toggleMic(), true);
});

await t('session: choice is remembered and switching away from voice stops listening', () => {
  const { s, calls, storage } = rig();
  assert.equal(s.setMode('voice'), 'voice');
  assert.equal(storage.m[MODE_KEY], 'voice');
  assert.equal(rig({ [MODE_KEY]: storage.m[MODE_KEY] }).s.mode, 'voice', 'a fresh session restores it');
  calls.length = 0;
  s.setMode('sign');
  assert.ok(calls.includes('voice.stop')); assert.ok(calls.includes('sign.start'));
});

await t('session: junk mode names are ignored', () => {
  const { s } = rig();
  assert.equal(s.setMode('banana'), 'sign'); assert.equal(s.setMode(undefined), 'sign'); assert.equal(s.setMode({}), 'sign');
});

await t('session: without speech support Voice/Both are refused and a saved voice choice is ignored', () => {
  const { s, calls } = rig({ [MODE_KEY]: 'voice' }, false);
  assert.equal(s.mode, 'sign');
  assert.equal(s.setMode('voice'), 'sign'); assert.equal(s.setMode('both'), 'sign');
  assert.equal(s.toggleMic(), false);
  assert.ok(!calls.includes('voice.toggle'));
});

await t('session: Teach opens the camera even in Voice mode and blocks the mic', () => {
  const { s, calls } = rig({ [MODE_KEY]: 'voice' });
  s.start(); calls.length = 0;
  s.setTeaching(true);
  assert.ok(calls.includes('sign.start')); assert.ok(calls.includes('voice.stop'));
  assert.equal(s.toggleMic(), false);
  s.setTeaching(false);
  assert.ok(calls.includes('sign.stop'));
  s.setTeaching('truthy-string'); assert.equal(s.teaching, false);
});

await t('voice: error codes map to plain sentences; aborted is silent; unknown codes still say something', () => {
  for (const c of ['not-allowed', 'service-not-allowed', 'no-speech', 'audio-capture', 'network', 'language-not-supported']) assert.ok(describeVoiceError(c).length > 10, c);
  assert.match(describeVoiceError('not-allowed'), /blocked/i);
  assert.match(describeVoiceError('network'), /internet/i);
  assert.equal(describeVoiceError('aborted'), null);
  assert.match(describeVoiceError('weird'), /weird/);
  assert.ok(describeVoiceError(undefined));
});

await t('voice: support detection and unsupported browsers fail closed with an error, not a chat message', () => {
  assert.equal(voiceSupported({}), false);
  assert.equal(voiceSupported({ webkitSpeechRecognition: function () {} }), true);
  const got = { msg: [], err: [] };
  toggleListening({ onMessage: m => got.msg.push(m), onError: (c, m) => got.err.push(c) }, {});
  assert.deepEqual(got.msg, []); assert.deepEqual(got.err, ['unsupported']);
});

await t('voice: interim results, final results, errors and start failures', () => {
  let made = 0, inst;
  class FakeSR { constructor() { made++; inst = this; } start() { this.started = true; } stop() { this.onend?.(); } }
  const g = { SpeechRecognition: FakeSR };
  assert.equal(made, 0, 'nothing is constructed at import');
  const log = [];
  const o = { onMessage: m => log.push(['msg', m]), onInterim: m => log.push(['int', m]), onState: s => log.push(['state', s]), onError: (c, m) => log.push(['err', c]), lang: 'en-GB' };
  toggleListening(o, g);
  assert.equal(made, 1); assert.equal(inst.started, true); assert.equal(inst.lang, 'en-GB'); assert.equal(inst.interimResults, true);
  const res = (text, isFinal) => Object.assign([{ transcript: text }], { isFinal });
  inst.onresult({ resultIndex: 0, results: [res('hello th', false)] });
  inst.onresult({ resultIndex: 0, results: [res('hello there', true)] });
  inst.onresult({ resultIndex: 1, results: [res('x', true), res('   ', true)] });
  inst.onerror({ error: 'aborted' }); inst.onerror({ error: 'no-speech' });
  assert.deepEqual(log.filter(l => l[0] === 'msg'), [['msg', 'hello there']], 'blank finals are dropped');
  assert.deepEqual(log.filter(l => l[0] === 'int').map(l => l[1]), ['hello th', '', '']);
  assert.deepEqual(log.filter(l => l[0] === 'err'), [['err', 'no-speech']]);
  toggleListening(o, g); // second tap stops, does not create another recogniser
  assert.equal(made, 1);
  assert.deepEqual(log.filter(l => l[0] === 'state').map(l => l[1]), [true, false]);
  // start() throwing (e.g. already started) must not leave a stuck recogniser
  class Boom { start() { throw new Error('InvalidStateError'); } }
  const errs = []; toggleListening({ onError: c => errs.push(c), onState: () => {} }, { SpeechRecognition: Boom });
  assert.deepEqual(errs, ['start-failed']);
  stopListening();
  toggleListening(o, g); assert.equal(made, 2, 'recogniser can be started again after a failure');
  stopListening();
});

await t('tray: add/replace are pure, de-duplicate, cap length, and ignore blanks', () => {
  const a = ['help']; assert.equal(addToTray(a, 'help'), a); assert.equal(addToTray(a, '  '), a); assert.equal(addToTray(a, 7), a);
  assert.deepEqual(addToTray(a, 'water'), ['help', 'water']); assert.deepEqual(a, ['help']);
  let w = []; for (let i = 0; i < MAX_WORDS + 5; i++) w = addToTray(w, 'w' + i);
  assert.equal(w.length, MAX_WORDS); assert.equal(w[w.length - 1], 'w' + (MAX_WORDS + 4));
  assert.deepEqual(replaceLast(['a', 'b', 'a'], 'a', 'c'), ['a', 'b', 'c']);
  const x = ['a']; assert.equal(replaceLast(x, 'zzz', 'c'), x); assert.equal(replaceLast(x, 'a', ''), x);
});

await t('layers: text-size steps clamp, bad indexes recover, focus wraps both ways', () => {
  assert.equal(stepSize(0, -1), 0); assert.equal(stepSize(PRESENT_SIZES.length - 1, 1), PRESENT_SIZES.length - 1);
  assert.equal(stepSize(2, 1), 3); assert.equal(stepSize(2, -1), 1);
  assert.equal(clampIndex(NaN), 2); assert.equal(clampIndex(99), PRESENT_SIZES.length - 1); assert.equal(clampIndex(-4), 0);
  assert.equal(wrapFocus(2, 3, false), 0); assert.equal(wrapFocus(0, 3, true), 2); assert.equal(wrapFocus(-1, 3, false), 0);
  assert.equal(wrapFocus(-1, 3, true), 2); assert.equal(wrapFocus(0, 0, false), -1); assert.equal(wrapFocus(1, 3, false), 2);
});

await t('ui: camera errors become actionable text; blocked is distinct', () => {
  assert.equal(describeCameraError({ name: 'NotAllowedError' }).state, 'blocked');
  assert.match(describeCameraError({ name: 'NotAllowedError' }).text, /Retry/);
  assert.match(describeCameraError({ name: 'NotFoundError' }).text, /No camera/);
  assert.match(describeCameraError({ name: 'NotReadableError' }).text, /in use/);
  assert.equal(describeCameraError(new Error('boom')).state, 'error');
  assert.ok(describeCameraError(null).text); assert.ok(describeCameraError(undefined).text);
  assert.equal(confidenceLevel(0.9), 'high'); assert.equal(confidenceLevel(0.7), 'mid'); assert.equal(confidenceLevel(0.2), 'low');
});

await t('markup: segmented mode control, privacy wording, dialogs and stage states exist', () => {
  const h = read('app/index.html');
  for (const m of MODES) assert.ok(h.includes(`name="mode" value="${m}"`), 'mode radio ' + m);
  assert.ok(h.includes('role="radiogroup" aria-label="Input mode"'));
  assert.ok(h.includes('viewport-fit=cover'), 'safe-area insets need viewport-fit=cover');
  assert.equal((h.match(/role="dialog"[^>]*aria-modal="true"/g) || []).length, 2, 'options sheet and present view are modal dialogs');
  assert.ok(h.includes('Show to the other person'));
  assert.ok(h.includes('Smaller text') && h.includes('Larger text'));
  assert.ok(h.includes('id="retryBtn"'));
  assert.ok(h.includes('role="log"'));
  assert.ok(h.includes('role="meter"'));
  assert.ok(/id="tts"[^>]*checked/.test(h) || /id="tts"[\s\S]{0,40}checked/.test(h), 'Read aloud stays a visible toggle, on by default');
  const cut = h.indexOf('id="sheet"');
  assert.ok(h.indexOf('id="vocab"') > cut && h.indexOf('id="dur"') > cut, 'vocabulary and recording length live in the Options sheet');
});

await t('markup: every id main.js and ui.js look up exists in index.html', () => {
  const h = read('app/index.html');
  const ids = new Set();
  for (const f of ['app/js/main.js', 'app/js/app/ui.js', 'app/js/app/layers.js']) {
    for (const m of read(f).matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)) ids.add(m[1]);
  }
  assert.ok(ids.size > 40);
  const missing = [...ids].filter(i => !h.includes(`id="${i}"`));
  assert.deepEqual(missing, []);
});

await t('markup: bottom tab bar has Translate, Teach, About, Settings; Contribute still reachable', () => {
  const h = read('app/index.html');
  const nav = h.slice(h.indexOf('<nav id="mainNav"'), h.indexOf('</nav>'));
  for (const l of ['Translate', 'Teach', 'About', 'Settings']) assert.ok(nav.includes(`<span>${l}</span>`), l);
  assert.ok(h.includes('href="#/contribute"'));
});

await t('main.js: the microphone is only reachable through the session, never at load', () => {
  const m = read('app/js/main.js');
  assert.equal((m.match(/toggleListening\(/g) || []).length, 1, 'one call site');
  assert.ok(m.indexOf('toggleListening(') > m.indexOf('createSession('), 'inside the session voice controller');
  assert.ok(m.includes("$('micBtn').onclick = () => session.toggleMic()"));
  assert.ok(!/startCamera\(video\);\s*$/m.test(m.split('async function init')[1] || ''), 'no eager init() camera start');
  assert.ok(!m.includes('init();'), 'camera is not started unconditionally');
});

await t('css: dvh/svh not bare 100vh for sizing, safe-area insets, 48px targets, mobile-first breakpoint', () => {
  const c = read('app/css/app.css');
  assert.ok(c.includes('dvh') && c.includes('svh'));
  assert.ok(c.includes('env(safe-area-inset-bottom'));
  assert.ok(c.includes('position:sticky'), 'sticky action bar');
  assert.ok(c.includes('position:fixed;left:0;right:0;bottom:0'), 'bottom tab bar on phones');
  assert.ok(c.includes('@media (min-width:720px)'));
  assert.ok(c.includes('.seg-opt span{display:flex;align-items:center;justify-content:center;gap:.4rem;min-height:var(--tap)'));
  assert.ok(c.includes('prefers-reduced-motion'));
  // every 100vh must be paired with a dvh fallback declaration
  for (const m of c.matchAll(/height:calc\(100vh[^;]*;height:calc\(100dvh/g)) assert.ok(m);
  assert.ok(!/[^d]100vh(?![^;]*;height:calc\(100dvh)/.test(c.replace(/height:calc\(100vh[^;]*;height:calc\(100dvh/g, '')), 'no bare 100vh');
});

console.log(`${n} passed`);
