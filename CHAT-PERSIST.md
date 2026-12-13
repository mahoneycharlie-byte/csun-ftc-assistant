# chat-persist.js: keep a chat alive across tabs, app switches and reloads

Dependency-free ES module (no secrets, no network). Drop it next to any ElevenLabs-SDK chat page.

- `ChatStore({key, ttlMs=24h, max=300})`: `load()` / `save(items)` / `clear()` (localStorage, expires, never throws)
- `buildResumeContext(items, {maxChars, maxTurns, intro})`: short recap string to pass to `conversation.sendContextualUpdate()` on a NEW session
- `TabSync(name, {item, claim, clear})`: BroadcastChannel (storage-event fallback); `post("item"|"claim"|"clear", payload)`
- `newId()`

## Wiring (what app.js does)
1. Log every rendered thing as an item: `{t:"msg",role,text}`, `{t:"card",url,title,kind}`, `{t:"video",url,title}`, `{t:"doc",title}`; save + `tabs.post("item")`.
2. On load, re-render saved items (no re-logging) and show the live view with a "Welcome back" note. A **New chat** button clears the store and tells other tabs.
3. Never end the session on tab hide. Close the mic while hidden; after 3 min hidden, pause the session (chat stays). On visible/online/resume/pageshow, if the drop was not user-initiated, reconnect (voice again, or text on the next message).
4. Every new session: `overrides: { agent: { firstMessage: "" } }` (no second greeting; needs "first_message" override enabled on the agent) then `sendContextualUpdate(buildResumeContext(items))`. Exclude the message you are about to send.
5. Typed text with no live session starts a `textOnly: true` session.
6. One live tab: when a tab starts a session it posts `claim`; the other tab hangs up quietly and keeps mirroring items.
7. Agent prompt needs one line: a page context update about the earlier part of the same chat is normal history; continue without greeting.

Limits: iOS/Safari may suspend or kill the mic and WebRTC in the background (the page then reconnects on return, voice if the permission still holds, otherwise text). Generated documents are blobs and are not kept across reloads. Storage is per browser profile (24 h); private mode may block it, then the chat just isn't saved.
