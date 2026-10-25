// TRACK B. Approval of a machine-built sentence (PRD NFR-02). Pure: nothing here speaks or renders.
// open(text) shows a draft; edit(text) changes it; approve() returns the text to use, once, or null.
const clean = s => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

export function createApproval() {
  let draft = null;
  return {
    get open() { return draft !== null; },
    get text() { return draft ? draft.text : ''; },
    get edited() { return !!draft && clean(draft.text) !== draft.original; },
    show(text) { const t = clean(text); if (!t) return false; draft = { text: t, original: t }; return true; },
    edit(text) { if (!draft) return false; draft.text = typeof text === 'string' ? text : ''; return true; },
    // Empty or whitespace-only text can never be approved; the draft stays open so it can be fixed.
    approve() {
      if (!draft) return null;
      const t = clean(draft.text); if (!t) return null;
      draft = null; return t;
    },
    discard() { const had = draft !== null; draft = null; return had; },
  };
}
