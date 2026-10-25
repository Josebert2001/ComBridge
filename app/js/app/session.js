// TRACK B. Session: which inputs are allowed right now. Pure orchestration over injected sign/voice controllers,
// so it can be tested with fakes. The camera starts only when a mode needs it; the microphone only on toggleMic().
import { MODES, resolveMode, needsCamera, needsMic, loadMode, saveMode } from './mode.js';

export function createSession({ storage, sign, voice, onChange = () => {} }) {
  let mode = resolveMode(loadMode(storage), voice.supported);
  let teaching = false;

  const apply = () => {
    if (needsCamera(mode, teaching)) sign.start(); else sign.stop();
    if (teaching || !needsMic(mode)) voice.stop();
    onChange({ mode, teaching });
  };

  return {
    get mode() { return mode; },
    get teaching() { return teaching; },
    start: apply,
    setMode(next) {
      if (!MODES.includes(next)) return mode;
      if (next !== 'sign' && !voice.supported) return mode; // fail closed: no voice without support
      mode = next; saveMode(storage, mode); apply();
      return mode;
    },
    setTeaching(on) { teaching = on === true; apply(); },
    canSign: () => !teaching && needsCamera(mode),
    // The only path that can reach the microphone. Returns false when it must not.
    toggleMic() {
      if (teaching || !needsMic(mode) || !voice.supported) return false;
      voice.toggle();
      return true;
    },
  };
}
