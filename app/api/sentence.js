// Vercel serverless function: turns recognised sign words into one natural English sentence.
// Set ANTHROPIC_API_KEY in Vercel > Project > Settings > Environment Variables. Without it, the app uses its offline phrasebook.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const words = (req.body && req.body.words) || [];
  if (!Array.isArray(words) || !words.length || words.length > 30 || !words.every(w => typeof w === 'string' && w.length <= 40))
    return res.status(400).json({ error: 'words must be 1-30 short strings' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: 'sentence service not configured' });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.SENTENCE_MODEL || 'claude-haiku-5-5',
        max_tokens: 100,
        system: 'You turn a sequence of Nigerian Sign Language word glosses, in signing order, into ONE short natural English sentence said by the signer (first person). Keep the meaning; do not add facts. Output only the sentence.',
        messages: [{ role: 'user', content: words.join(' | ') }]
      })
    });
    const j = await r.json();
    const sentence = j && j.content && j.content[0] && j.content[0].text ? j.content[0].text.trim() : null;
    if (!sentence) return res.status(502).json({ error: 'no sentence' });
    res.status(200).json({ sentence });
  } catch (e) {
    res.status(502).json({ error: 'upstream failed' });
  }
};
