// TRACK B. Sentence building and speech output.
export const PHRASE = { "help": "I need help", "water": "I need water", "toilet": "I need the toilet", "hospital": "Take me to the hospital", "medicine": "I need medicine", "emergency": "This is an emergency", "nurse": "Please call a nurse", "hurt": "I am hurt", "headache": "I have a headache", "fever": "I have a fever", "sick": "I feel sick", "dizzy": "I feel dizzy", "vomit": "I feel like vomiting", "thank you": "Thank you", "good morning": "Good morning", "how are you": "How are you?", "yes": "Yes", "no": "No", "stop": "Stop", "okay": "Okay" };

export function localSentence(ws) {
  const parts = ws.map(w => PHRASE[w] || w);
  return parts.map(p => p.charAt(0).toUpperCase() + p.slice(1)).map(p => /[.?!]$/.test(p) ? p : p + '.').join(' ');
}

// Tries the server sentence service, falls back to the phrasebook on any failure. `fetchFn` is injectable for tests.
export async function buildSentence(words, fetchFn = fetch) {
  let text = null;
  try {
    const r = await fetchFn('/api/sentence', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ words }) });
    if (r.ok) text = (await r.json()).sentence;
  } catch (e) {}
  return text || localSentence(words);
}

export function speak(t) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-NG'; u.rate = 0.95; speechSynthesis.speak(u); } catch (e) {} }

// Print: fills #printSheet (only visible in @media print) and opens the browser print dialog. `lines`: [{who, text}].
export function printLines(lines, doc = document, win = window) {
  const sheet = doc.getElementById('printSheet');
  if (!sheet || !lines.length) return false;
  sheet.replaceChildren();
  const h = doc.createElement('h1'); h.textContent = 'ComBridge';
  const m = doc.createElement('p'); m.className = 'pmeta'; m.textContent = new Date().toLocaleString();
  sheet.append(h, m);
  for (const l of lines) { const p = doc.createElement('p'); p.textContent = (l.who ? l.who + ': ' : '') + l.text; sheet.append(p); }
  const f = doc.createElement('p'); f.className = 'pfoot'; f.textContent = 'Machine-assisted interpretation. Check before relying on it.'; sheet.append(f);
  win.print();
  return true;
}
