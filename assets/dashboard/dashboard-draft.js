/* Tab-local, explicitly user-submitted drafts. Never auto-replay a POST. */
(function (root) {
  const KEY = 'agent-control.natural-task-draft/v1';
  function create(storage) {
    let pending = false;
    const read = () => { try { return storage.getItem(KEY) || ''; } catch { return ''; } };
    const save = (value) => { try { storage.setItem(KEY, value); } catch { /* Storage may be disabled; the DOM remains authoritative. */ } };
    const clear = () => { try { storage.removeItem(KEY); } catch { /* best effort */ } };
    return {
      read, save,
      begin(value) { if (pending || typeof value !== 'string' || !value.trim()) return false; pending = true; save(value); return true; },
      succeeded(value, current) { pending = false; if (current === value) { clear(); return true; } save(current); return false; },
      uncertain(current) { pending = false; save(current); },
      get pending() { return pending; }
    };
  }
  const api = {create};
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AgentControlDraft = api;
})(typeof window === 'undefined' ? globalThis : window);
