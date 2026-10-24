// TRACK A. Taught-sign store. `storage` is injected (localStorage in the browser) so it is testable.
import { STORAGE_KEY_TAUGHT } from '../core/constants.js';

export function createTaughtStore(storage, embeddingDim = 192) {
  let taught = {};
  try { taught = JSON.parse(storage.getItem(STORAGE_KEY_TAUGHT) || '{}'); } catch (e) { taught = {}; }
  const save = () => { try { storage.setItem(STORAGE_KEY_TAUGHT, JSON.stringify(taught)); } catch (e) {} };
  return {
    all: () => taught,
    add(word, emb) { (taught[word] = taught[word] || []).push(Array.from(emb).map(v => +v.toFixed(5))); save(); },
    remove(word) { delete taught[word]; save(); },
    clear() { taught = {}; save(); },
    exportJson: () => JSON.stringify({ combridge: 3, taught }),
    // Returns true if the text was a ComBridge export. Only vectors of the right length are kept.
    importJson(text) {
      const j = JSON.parse(text);
      for (const [w, list] of Object.entries(j.taught || {})) {
        if (Array.isArray(list)) (taught[w] = taught[w] || []).push(...list.filter(v => Array.isArray(v) && v.length === embeddingDim));
      }
      save();
      return true;
    }
  };
}
