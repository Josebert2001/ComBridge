// TRACK B. Input mode (Sign / Voice / Both): pure helpers, no DOM. Decides what may be requested.
export const MODES = ['sign', 'voice', 'both'];
export const MODE_KEY = 'combridge_mode';

// Saved value -> a usable mode. Unknown values, or voice modes without speech support, fall back to Sign.
export const resolveMode = (saved, voiceOk = true) => {
  const m = MODES.includes(saved) ? saved : 'sign';
  return !voiceOk && m !== 'sign' ? 'sign' : m;
};

// Camera: Sign, Both, or any time the Teach recorder is open. Never in Voice-only.
export const needsCamera = (mode, teaching = false) => teaching === true || mode === 'sign' || mode === 'both';
// Microphone / speech recognition: only Voice and Both, and only once the mic button is tapped.
export const needsMic = mode => mode === 'voice' || mode === 'both';

export const loadMode = storage => { try { return storage.getItem(MODE_KEY); } catch (e) { return null; } };
export const saveMode = (storage, mode) => { try { storage.setItem(MODE_KEY, mode); } catch (e) {} };

export const VOICE_PRIVACY = "Voice uses your browser's speech recognition, which may send your audio to the browser vendor's speech service. Your camera video never leaves your device.";
export const VOICE_UNSUPPORTED = "Voice isn't available in this browser (speech recognition is missing). Try Chrome or Edge. Sign still works.";

export const MODE_NOTES = {
  sign: 'Camera only. The microphone stays off.',
  voice: VOICE_PRIVACY,
  both: VOICE_PRIVACY,
};
