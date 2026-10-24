// TRACK B. Speech -> text. Calls onMessage(text) per result. Toggles on repeated calls.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;

export function toggleListening({ onMessage, onState }) {
  if (!SR) { onMessage('(Speech recognition needs Chrome or Edge)'); return; }
  if (rec) { rec.stop(); return; }
  rec = new SR(); rec.lang = 'en-NG'; rec.interimResults = false;
  onState(true);
  rec.onresult = e => onMessage(e.results[0][0].transcript);
  rec.onerror = e => onMessage('(mic: ' + e.error + ')');
  rec.onend = () => { rec = null; onState(false); };
  rec.start();
}
