// TRACK B. Speech -> text. Nothing here touches the microphone until toggleListening() is called from a user tap.
// onMessage(text) per final phrase, onInterim(text) while speaking, onState(bool), onError(code, message).
const ERRORS = {
  'not-allowed': "Microphone is blocked. Allow microphone access for this site in your browser settings, then tap the mic again.",
  'service-not-allowed': "Speech recognition is blocked in this browser. Check the site's microphone permission, then tap the mic again.",
  'no-speech': "Didn't hear anything. Tap the mic and try again.",
  'audio-capture': 'No microphone found. Plug one in and try again.',
  'network': 'The speech service could not be reached. Voice needs an internet connection.',
  'language-not-supported': 'That language is not supported by this browser.',
  'unsupported': 'Speech recognition needs Chrome or Edge.',
};

// null for 'aborted' (we stopped it ourselves): not an error to show.
export const describeVoiceError = code => (code === 'aborted' ? null : ERRORS[code] || `Voice input stopped (${code || 'unknown error'}).`);

export const voiceCtor = (g = globalThis) => g.SpeechRecognition || g.webkitSpeechRecognition || null;
export const voiceSupported = (g = globalThis) => !!voiceCtor(g);

let rec = null;

export function stopListening() { if (rec) { try { rec.stop(); } catch (e) {} } }

export function toggleListening({ onMessage = () => {}, onInterim = () => {}, onState = () => {}, onError = () => {}, lang = 'en-NG' } = {}, g = globalThis) {
  if (rec) { stopListening(); return; }
  const SR = voiceCtor(g);
  if (!SR) { onError('unsupported', ERRORS.unsupported); return; }
  const mine = new SR();
  mine.lang = lang; mine.interimResults = true; mine.continuous = true;
  mine.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i], text = (r[0]?.transcript || '').trim();
      if (r.isFinal) { if (text) onMessage(text); } else interim += (interim ? ' ' : '') + text;
    }
    onInterim(interim);
  };
  mine.onerror = e => { const m = describeVoiceError(e.error); if (m) onError(e.error, m); };
  mine.onend = () => { if (rec === mine) rec = null; onInterim(''); onState(false); };
  rec = mine;
  try { mine.start(); onState(true); }
  catch (e) { rec = null; onState(false); onError('start-failed', 'Could not start the microphone. Try again.'); }
}
