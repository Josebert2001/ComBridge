// Track B milestone 1 tests: hash router, theme system, design-token and landing contracts.
// Runs with plain node: node tests/app/milestone1.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROUTES, routeOf, needsApp, ROUTE_TITLES } from '../../app/js/app/router.js';
import { SIZES, THEME_KEY, SIZE_KEY, resolveTheme, applyTheme, resolveSize, applySize } from '../../app/js/app/settings.js';

let n = 0;
const t = (name, fn) => Promise.resolve(fn()).then(
  () => { n++; console.log('ok  ', name); },
  e => { console.error('FAIL', name, '\n', e); process.exitCode = 1; }
);
const css = () => readFileSync(new URL('../../app/css/app.css', import.meta.url), 'utf8');
const html = () => readFileSync(new URL('../../app/index.html', import.meta.url), 'utf8');
const boot = () => readFileSync(new URL('../../app/js/app/boot.js', import.meta.url), 'utf8');
const fake = () => ({ dataset: {} });

await t('router: every route resolves, unknown or empty hash lands on the landing page', () => {
  for (const r of ROUTES) assert.equal(routeOf('#/' + r), r);
  assert.equal(routeOf(''), 'landing');
  assert.equal(routeOf('#/'), 'landing');
  assert.equal(routeOf('#/banana'), 'landing');
  assert.equal(routeOf('#/USE'), 'use');
  assert.equal(routeOf(null), 'landing');
  assert.equal(routeOf(undefined), 'landing');
  assert.equal(routeOf(42), 'landing');
});

await t('router: only use/teach need the sign app loaded', () => {
  assert.equal(needsApp('use'), true);
  assert.equal(needsApp('teach'), true);
  for (const r of ['landing', 'contribute', 'about', 'settings']) assert.equal(needsApp(r), false);
});

await t('router: every route has a titled document', () => {
  for (const r of ROUTES) {
    assert.ok(ROUTE_TITLES[r], 'missing title for ' + r);
    assert.ok(ROUTE_TITLES[r].includes('ComBridge'));
  }
});

await t('theme: explicit choices win, anything else follows the system', () => {
  assert.equal(resolveTheme('light'), 'light');
  assert.equal(resolveTheme('dark'), 'dark');
  assert.equal(resolveTheme('system'), 'system');
  assert.equal(resolveTheme('sepia'), 'system');
  assert.equal(resolveTheme(null), 'system');
  const d = fake();
  assert.equal(applyTheme(d, 'light'), 'light');
  assert.equal(d.dataset.theme, 'light');
  applyTheme(d, 'nonsense');
  assert.ok(!('theme' in d.dataset), 'system must clear any forced theme');
  applyTheme(d, 'dark');
  assert.equal(d.dataset.theme, 'dark');
});

await t('text size: only known sizes apply, the rest defaults', () => {
  assert.deepEqual(SIZES, ['m', 'l', 'x']);
  assert.equal(resolveSize('l'), 'l');
  assert.equal(resolveSize('x'), 'x');
  assert.equal(resolveSize('huge'), 'm');
  assert.equal(resolveSize(null), 'm');
  const d = fake();
  assert.equal(applySize(d, 'l'), 'l');
  assert.equal(d.dataset.tsize, 'l');
  assert.equal(applySize(d, 'zzz'), 'm');
  assert.equal(d.dataset.tsize, 'm');
});

await t('settings keys match the pre-paint inline bootstrap in index.html', () => {
  const h = html();
  assert.ok(h.includes(`localStorage.getItem("${THEME_KEY}")`), 'index.html reads combridge_theme before first paint');
  assert.ok(typeof SIZE_KEY === 'string' && SIZE_KEY.startsWith('combridge_'));
});

await t('css: brand tokens and light/dark theme wiring exist', () => {
  const c = css();
  assert.ok(c.includes('--accent:#18c29c'), 'teal token');
  assert.ok(c.includes('--amber:#f5b942') || c.includes('--accent2:#f5b942'), 'amber token');
  assert.ok(c.includes('[data-theme="light"]'));
  assert.ok(c.includes('[data-theme="dark"]'));
  assert.ok(c.includes('@media (prefers-color-scheme: light)'), 'system preference still honoured when user picks "System"');
});

await t('css: accessibility baseline - visible focus, reduced motion, 48px targets', () => {
  const c = css();
  assert.ok(c.includes(':focus-visible'), 'keyboard focus must be visible');
  assert.ok(c.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(c.includes('--tap:48px'), 'touch target token');
  assert.ok(c.includes('min-height:var(--tap)'), 'interactive controls must reach 48px');
});

await t('css: router view wiring and responsive breakpoints exist', () => {
  const c = css();
  for (const r of ['landing', 'contribute', 'about', 'settings', 'use', 'teach']) assert.ok(c.includes(`body[data-route="${r}"]`), 'route hook for ' + r);
  assert.ok(c.includes('@media (min-width:720px)'), 'mobile-first: base styles are the phone layout, wider screens opt in');
  assert.ok(c.includes('html[data-tsize="l"]'), 'text-size token hook');
});

await t('index.html: every element main.js wires exists, so a lazy load cannot crash it', () => {
  const required = ['status', 'statusText', 'app', 'tabUse', 'tabTeach', 'video', 'overlay', 'pPose', 'pL', 'pR', 'pLive', 'count', 'rec', 'signBtn', 'auto', 'vocab', 'dur', 'micBtn', 'tts', 'teachWord', 'wordlist', 'teachBtn', 'teachInfo', 'word', 'conf', 'alts', 'sentence', 'buildBtn', 'clearBtn', 'built', 'msgs', 'empty', 'taught', 'exportBtn', 'importFile', 'wipeBtn',
    'modeGroup', 'modeNote', 'stageState', 'stageMsg', 'loadBar', 'retryBtn', 'phase', 'captions', 'interim', 'micLbl', 'moreBtn', 'sheet', 'showBtn', 'present', 'presentText', 'sizeDown', 'sizeUp', 'resultCard', 'resultTag', 'meter', 'altsLabel', 'teachDots', 'offline', 'toast'];
  const h = html();
  for (const id of required) assert.ok(h.includes(`id="${id}"`), 'missing id: ' + id);
});

await t('index.html: landing shows logo, tagline, one Start, consent notice and three trust points', () => {
  const h = html();
  assert.ok(h.includes('class="brand-mark"') && h.includes('assets/logo-mark.png'), 'FR-01 logo in the top bar');
  assert.ok(!h.includes('class="logo"'), 'no logo in the landing hero');
  assert.ok(h.includes('Bridging Communication Gaps'), 'FR-01 tagline');
  assert.ok(h.includes('>Start</a>') && h.includes('href="#/use"'), 'one primary Start action');
  assert.ok(h.includes('permission'), 'FR-03 consent notice');
  assert.ok(h.toLowerCase().includes('never leave'), 'FR-03 privacy promise');
  assert.ok((h.match(/<li><b>/g) || []).length >= 3, 'three trust points');
});

await t('index.html: footer links and aria-live regions are in place', () => {
  const h = html();
  for (const r of ['#/teach', '#/contribute', '#/settings', '#/about']) assert.ok(h.includes(`href="${r}"`), 'footer/nav link ' + r);
  assert.ok((h.match(/aria-live="polite"/g) || []).length >= 2, 'recognised sign and conversation must announce');
});

await t('index.html: no eager app, no eager runtime - the landing requests nothing', () => {
  const h = html();
  assert.ok(!/<script[^>]*js\/main\.js/.test(h), 'main.js must load via js/app/boot.js, not eagerly');
  assert.ok(!/<script[^>]+src=["']https:\/\/cdn/.test(h), 'landing must not download the model runtime');
  assert.ok(h.includes('<script type="module" src="js/app/boot.js">'));
  assert.ok(boot().includes('onnxruntime-web@1.17.3'), 'runtime keeps its pinned version');
  assert.ok(boot().includes("import('../main.js')"), 'boot defers the integrator wiring');
});

await t('router source: the Space shortcut is guarded outside the stage screens', () => {
  const src = readFileSync(new URL('../../app/js/app/router.js', import.meta.url), 'utf8');
  assert.ok(src.includes("code === 'Space'"));
  assert.ok(src.includes('stopPropagation()'));
});

console.log(`${n} passed`);
