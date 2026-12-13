// chat-persist.js: reusable, dependency-free helpers so a chat page survives tab switches, app switches, reloads and re-opens.
//   ChatStore    - the transcript in localStorage with an expiry (default 24 h) and a cap
//   buildResumeContext - a short plain-text recap to hand a NEW agent session (sendContextualUpdate) so it continues, not restarts
//   TabSync      - BroadcastChannel (storage-event fallback) so only one tab holds the live session and other tabs mirror the chat
// No secrets, no network. Use on any page: import { ChatStore, buildResumeContext, TabSync, newId } from "./chat-persist.js";

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export class ChatStore {
  constructor({ key, ttlMs = 24 * 3600 * 1000, max = 300 } = {}) { this.key = key; this.ttlMs = ttlMs; this.max = max; }
  // returns { items, updated } or null (missing, expired, corrupt)
  load() {
    try {
      const raw = localStorage.getItem(this.key); if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || o.v !== 1 || !Array.isArray(o.items) || Date.now() - (o.updated || 0) > this.ttlMs) { this.clear(); return null; }
      return { items: o.items, updated: o.updated };
    } catch (e) { return null; }
  }
  save(items) {
    try {
      const keep = items.slice(-this.max);
      localStorage.setItem(this.key, JSON.stringify({ v: 1, updated: Date.now(), items: keep }));
      return true;
    } catch (e) { return false; } // private mode / quota: the chat still works, it just is not persisted
  }
  clear() { try { localStorage.removeItem(this.key); } catch (e) {} }
}

// items: { t: "msg"|"card"|"video"|"doc"|"note", role?, text?, url?, title?, kind?, at }
export function buildResumeContext(items, { maxChars = 4500, maxTurns = 24, intro } = {}) {
  const lines = [];
  for (const it of items) {
    if (it.t === "msg") lines.push((it.role === "user" ? "User: " : "You: ") + String(it.text || "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim().slice(0, 500));
    else if (it.t === "card" || it.t === "video" || it.t === "doc") lines.push("You shared in the chat: " + String(it.title || it.url || "an item").slice(0, 100));
  }
  let tail = lines.slice(-maxTurns), text = tail.join("\n");
  while (text.length > maxChars && tail.length > 2) { tail = tail.slice(1); text = tail.join("\n"); }
  if (!tail.length) return "";
  return (intro || "Earlier in THIS SAME chat (the page was reloaded, the tab was switched, or the connection dropped; the person is still here). Treat it as normal conversation history, continue naturally, do not greet again or re-introduce yourself, and do not mention this note.") + "\n\n" + text;
}

export class TabSync {
  constructor(name, handlers = {}) {
    this.id = newId(); this.h = handlers; this.name = name;
    this.bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(name) : null;
    const deliver = (m) => { if (!m || m.from === this.id) return; const f = this.h[m.type]; if (f) f(m); };
    if (this.bc) this.bc.onmessage = (e) => deliver(e.data);
    else window.addEventListener("storage", (e) => { if (e.key === name + ":msg" && e.newValue) { try { deliver(JSON.parse(e.newValue)); } catch (x) {} } });
  }
  post(type, payload = {}) {
    const m = { type, from: this.id, at: Date.now(), ...payload };
    if (this.bc) this.bc.postMessage(m);
    else { try { localStorage.setItem(this.name + ":msg", JSON.stringify(m)); } catch (e) {} }
  }
}
