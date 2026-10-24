// TRACK A. Taught-sign store. `storage` is injected (localStorage in the browser) so it is testable.
import { STORAGE_KEY_TAUGHT } from '../core/constants.js';

const VERSION_KEY = 'combridge_taught_model';

// `modelVersion` (meta.version) tags saved embeddings: vectors from another model are meaningless to this one.
export function createTaughtStore(storage, embeddingDim = 192, modelVersion = null) {
  let taught = {};
  try { taught = JSON.parse(storage.getItem(STORAGE_KEY_TAUGHT) || '{}'); } catch (e) { taught = {}; }
  const save = () => {
    try { storage.setItem(STORAGE_KEY_TAUGHT, JSON.stringify(taught)); if (modelVersion != null) storage.setItem(VERSION_KEY, String(modelVersion)); } catch (e) {}
  };
  return {
    all: () => taught,
    // Drops saved examples made with a different model (or untagged ones from before versioning). True if something was cleared.
    checkVersion() {
      if (modelVersion == null) return false;
      let saved = null; try { saved = storage.getItem(VERSION_KEY); } catch (e) {}
      const stale = saved !== String(modelVersion) && Object.keys(taught).length > 0;
      if (stale) taught = {};
      save();
      return stale;
    },
    add(word, emb) { (taught[word] = taught[word] || []).push(Array.from(emb).map(v => +v.toFixed(5))); save(); },
    remove(word) { delete taught[word]; save(); },
    clear() { taught = {}; save(); },
    exportJson: () => JSON.stringify({ combridge: 3, model: modelVersion, taught }),
    // Returns true if the text was a ComBridge export. Only vectors of the right length are kept.
    importJson(text) {
      const j = JSON.parse(text);
      if (modelVersion != null && j.model !== modelVersion) throw new Error('model mismatch');
      for (const [w, list] of Object.entries(j.taught || {})) {
        if (Array.isArray(list)) (taught[w] = taught[w] || []).push(...list.filter(v => Array.isArray(v) && v.length === embeddingDim));
      }
      save();
      return true;
    }
  };
}
