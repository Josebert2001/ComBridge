// Run: node tests/app/output-stage.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { printLines } from '../../app/js/app/output.js';
const read = p => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
let n = 0; const t = async (name, fn) => { try { await fn(); n++; console.log('ok  ', name); } catch (e) { console.error('FAIL', name, '\n', e); process.exitCode = 1; } };

const fakeDoc = () => {
  const mk = tag => ({ tag, textContent: '', className: '', children: [], append(...c) { this.children.push(...c); }, replaceChildren() { this.children = []; } });
  const sheet = mk('div');
  return { sheet, doc: { getElementById: id => id === 'printSheet' ? sheet : null, createElement: mk } };
};

await t('printLines: prints a header, each line and the machine-guess footer', () => {
  const { doc, sheet } = fakeDoc(); let printed = 0;
  assert.equal(printLines([{ who: 'Signer', text: 'I need water.' }, { who: 'Speaker', text: 'OK' }], doc, { print: () => printed++ }), true);
  assert.equal(printed, 1);
  const texts = sheet.children.map(c => c.textContent);
  assert.ok(texts.includes('Signer: I need water.') && texts.includes('Speaker: OK'));
  assert.ok(texts.some(x => /Machine-assisted/.test(x)));
});
await t('printLines: nothing to print or no sheet fails closed (no print dialog)', () => {
  let printed = 0; const { doc } = fakeDoc();
  assert.equal(printLines([], doc, { print: () => printed++ }), false);
  assert.equal(printLines([{ text: 'x' }], { getElementById: () => null }, { print: () => printed++ }), false);
  assert.equal(printed, 0);
});
await t('markup: output choices are always visible in the Sentence card; Read/Print buttons on the conversation', () => {
  const h = read('app/index.html');
  const sentence = h.slice(h.indexOf('aria-label="Sentence"'), h.indexOf('aria-label="Conversation"'));
  assert.ok(sentence.includes('id="tts"') && sentence.includes('id="printAuto"'), 'output switches in Sentence card, outside the hidden approve bar');
  const approve = h.slice(h.indexOf('id="built"'), h.indexOf('id="builtLive"'));
  assert.ok(!approve.includes('id="tts"'), 'not inside the hidden approve bar');
  for (const id of ['readBtn', 'printBtn', 'printSheet', 'stage']) assert.ok(h.includes(`id="${id}"`), id);
});
await t('stage follows the camera feed aspect ratio, so portrait phone feeds are not cropped', () => {
  assert.ok(/\.stage\{[^}]*aspect-ratio:var\(--ar/.test(read('app/css/app.css')), 'css uses --ar');
  assert.ok(read('app/js/main.js').includes("setProperty('--ar'"), 'main.js sets --ar from videoWidth/videoHeight');
});
console.log(n + ' passed');
