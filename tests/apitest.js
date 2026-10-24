const h = require('../bundle/ComBridge/app/api/sentence.js');
const call = async (method, body, env = {}) => {
  process.env.ANTHROPIC_API_KEY = env.key || ''; let out = {};
  const res = { status(c) { out.code = c; return this; }, json(j) { out.body = j; return this; } };
  await h({ method, body }, res); return out;
};
(async () => {
  let sent;
  global.fetch = async (url, opt) => { sent = { url, body: JSON.parse(opt.body), headers: opt.headers }; return { json: async () => ({ content: [{ type: 'text', text: 'I need help and some water.' }] }) }; };
  console.log('GET ->', (await call('GET')).code);
  console.log('bad body ->', (await call('POST', { words: 'help' }, { key: 'k' })).code);
  console.log('no key ->', (await call('POST', { words: ['help'] })).code);
  const ok = await call('POST', { words: ['help', 'water'] }, { key: 'k' });
  console.log('ok ->', ok.code, ok.body, '| model', sent.body.model, '| url', sent.url, '| has key header', !!sent.headers['x-api-key']);
  global.fetch = async () => { throw new Error('down'); };
  console.log('upstream down ->', (await call('POST', { words: ['help'] }, { key: 'k' })).code);
})();
