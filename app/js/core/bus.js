// Tiny event bus: the only way Track A (js/sign) and Track B (js/app) talk besides direct calls in main.js.
// Event names and payloads are listed in docs/CONTRACT.md.
const handlers = new Map();
export const on = (name, fn) => { (handlers.get(name) || handlers.set(name, new Set()).get(name)).add(fn); return () => handlers.get(name)?.delete(fn); };
export const emit = (name, payload) => { for (const fn of handlers.get(name) || []) { try { fn(payload); } catch (e) { console.error('bus handler failed for', name, e); } } };
