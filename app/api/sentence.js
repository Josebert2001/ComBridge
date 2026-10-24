// Vercel serverless function: turns recognised sign words into one natural English sentence.
// Set GEMINI_API_KEY in Vercel > Project > Settings > Environment Variables. Without it, the app uses its offline phrasebook.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const words = (req.body && req.body.words) || [];
  if (!Array.isArray(words) || !words.length || words.length > 30 || !words.every(w => typeof w === 'string' && w.length <= 40))
    return res.status(400).json({ error: 'words must be 1-30 short strings' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'sentence service not configured' });
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const model = process.env.SENTENCE_MODEL || 'gemini-2.5-flash';
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'You turn a sequence of Nigerian Sign Language word glosses, in signing order, into ONE short natural English sentence said by the signer (first person). Keep the meaning; do not add facts. Output only the sentence.' }] },
        contents: [{ role: 'user', parts: [{ text: words.join(' | ') }] }],
        generationConfig: { maxOutputTokens: 100, temperature: 0.2 }
      })
    });
    const j = await r.json();
    const t = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;
    const sentence = typeof t === 'string' ? t.trim() : null;
    if (!r.ok || !sentence) return res.status(502).json({ error: 'no sentence' });
    res.status(200).json({ sentence });
  } catch (e) {
    res.status(502).json({ error: 'upstream failed' });
  } finally { clearTimeout(timer); }
};
