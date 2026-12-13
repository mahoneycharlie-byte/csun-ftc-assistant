// CSUN FTC assistant embed page. No build step, no secrets: the agent is public.
import { Conversation } from "https://esm.sh/@elevenlabs/client@1.42.0";
import { parseVideo, resolveVideo, videoCardHtml, wireVideo, generateImage, createDocument, IMAGE_LIMIT } from "./features.js?v=20261213h";
import { ChatStore, buildResumeContext, TabSync, newId } from "./chat-persist.js?v=20261213h";

const AGENT_ID = "agent_6601m9pts8mxf72t9c24gpbc22f5";
const ALLOWED_HOSTS = ["csun.edu", "www.csun.edu", "canvas.csun.edu", "csun.hosted.panopto.com"];

const $ = (id) => document.getElementById(id);
const logEl = $("log"), statusEl = $("status"), textEl = $("text"), callBtn = $("call"), sendBtn = $("send"), canvas = $("orb"), talkBtn = $("talk");
const chips = Array.from(document.querySelectorAll(".chip"));

// ---------- views: landing (orb + intro + chips) and live (small orb + transcript) ----------
let started = false;
function showLive() {
  if (started) return;
  started = true;
  document.body.classList.remove("landing");
  document.body.classList.add("live");
}

// ---------- safe links ----------
// Extra official/reputable hosts that may appear as written links, file chips and thumbnails (never opened automatically).
const EXTRA_HOST_SUFFIXES = ["wikipedia.org", "wikimedia.org", "respondus.com", "instructure.com", "canvaslms.com", "zoom.us", "panopto.com", "v-cdn.net", "youtube.com", "youtu.be", "youtube-nocookie.com", "vimeo.com", "guidde.com"];
const hostMatches = (host, suf) => host === suf || host.endsWith("." + suf);
function safeHref(raw, strict) {
  try {
    const u = new URL(raw);
    if (u.protocol === "mailto:") return strict ? null : u.href;
    const host = u.hostname.toLowerCase();
    if (u.protocol !== "https:") return null;
    // CSUN links: the listed hosts plus any public *.csun.edu subdomain (search results can come from library, catalog, etc.)
    if (ALLOWED_HOSTS.includes(host) || host.endsWith(".csun.edu")) return u.href;
    if (!strict && EXTRA_HOST_SUFFIXES.some((s) => hostMatches(host, s))) return u.href;
  } catch (e) {}
  return null;
}
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Minimal markdown: [text](url) for allowed links only, **bold**, line breaks. Everything else is escaped text.
const FILE_RE = /\.(pdf|docx?|pptx?|xlsx?|csv|zip|dmg|pkg|exe|msi|txt|rtf|odt|ods|odp|epub|mp3|mp4|m4a|mov|png|jpe?g|gif|webp)$/i;
const IMG_RE = /\.(png|jpe?g|gif|webp)$/i;
const isCsunHost = (h) => h === "csun.edu" || h.endsWith(".csun.edu");
function fileNameOf(href) {
  try { const u = new URL(href); const n = decodeURIComponent(u.pathname.split("/").pop() || ""); return n || null; } catch (e) { return null; }
}
export function renderMarkdown(src) {
  const parts = [];
  const files = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0, m;
  while ((m = re.exec(src))) {
    parts.push(inline(src.slice(last, m.index)));
    const href = safeHref(m[2]);
    parts.push(href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(m[1]) + "</a>" : esc(m[1]));
    if (href && !href.startsWith("mailto:") && !files.some((f) => f.href === href)) {
      const fname = fileNameOf(href);
      let h = ""; try { h = new URL(href).hostname.toLowerCase(); } catch (e) {}
      if (fname && FILE_RE.test(fname)) files.push({ href, fname, img: IMG_RE.test(fname), label: m[1] });
      else if (!isCsunHost(h) && /download|installer/i.test(m[1])) files.push({ href, fname: m[1].slice(0, 60), label: m[1], noext: true }); // vendor download link without a file extension
    }
    last = re.lastIndex;
  }
  parts.push(inline(src.slice(last)));
  let html = parts.join("").replace(/\n/g, "<br>");
  if (files.length) {
    html += '<div class="files">' + files.map((f) => {
      const ext = f.noext ? "GET" : (f.fname.split(".").pop() || "file").toUpperCase().slice(0, 4);
      const thumb = f.img ? '<a class="thumb" href="' + esc(f.href) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(f.href) + '" alt="' + esc(f.label || f.fname) + '" referrerpolicy="no-referrer" onerror="this.closest(\'.thumb\').remove()"></a>' : "";
      return thumb + '<a class="file" href="' + esc(f.href) + '" target="_blank" rel="noopener noreferrer" download>' +
        '<span class="ext">' + esc(ext) + '</span><span class="fn">' + esc(f.img ? (f.label || f.fname) : f.fname) + '</span><span class="dl" aria-hidden="true">&#8681;</span></a>';
    }).join("") + "</div>";
  }
  return html;
}
function inline(s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>"); }

// ---------- transcript ----------
const transcript = []; // {role, text, at}
// ---------- persistence: the chat survives tab/app switches, reloads and re-opens (localStorage, 24 h) ----------
const store = new ChatStore({ key: "ftc_chat_v1", ttlMs: 24 * 3600 * 1000 });
const items = [];          // structured chat items, persisted: {id,t:"msg"|"card"|"video"|"doc",...}
const seenIds = new Set();
let restoring = false;     // true while re-rendering saved/mirrored items (no logging, no broadcast)
const tabs = new TabSync("ftc-chat", { item: (m) => onRemoteItem(m.item), claim: () => onRemoteClaim(), clear: () => onRemoteClear() });
function logItem(it) {
  if (restoring) return;
  it.id = it.id || newId(); it.at = it.at || Date.now();
  items.push(it); seenIds.add(it.id); store.save(items); tabs.post("item", { item: it });
}
const hasHistory = () => items.some((i) => i.t === "msg");
function addMsg(role, text) {
  transcript.push({ role: role === "user" ? "user" : "agent", text, at: Date.now() });
  logItem({ t: "msg", role: role === "user" ? "user" : "agent", text });
  document.body.classList.add("has-msgs");
  const d = document.createElement("div");
  d.className = "msg " + (role === "user" ? "user" : "agent");
  d.innerHTML = renderMarkdown(text);
  logEl.appendChild(d);
  logEl.scrollTop = logEl.scrollHeight;
  return d;
}
function addSys(text) {
  transcript.push({ role: "note", text, at: Date.now() });
  const d = document.createElement("div");
  d.className = "sys"; d.textContent = text; logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
}

// ---------- transcript download (.md keeps links, .txt turns links into "text (url)") ----------
function buildTranscript(kind) {
  const stamp = new Date().toLocaleString();
  const lines = [];
  if (kind === "md") lines.push("# CSUN FTC Assistant (demo): conversation transcript", "", "_" + stamp + "_", "");
  else lines.push("CSUN FTC Assistant (demo): conversation transcript", stamp, "");
  for (const m of transcript) {
    const who = m.role === "user" ? "You" : m.role === "agent" ? "Assistant" : "Note";
    const body = kind === "md" ? m.text : m.text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => (u.startsWith("mailto:") ? t + " (" + u.slice(7) + ")" : t + " (" + u + ")")).replace(/\*\*([^*]+)\*\*/g, "$1");
    lines.push(kind === "md" ? "**" + who + ":** " + body : who + ": " + body, "");
  }
  return lines.join("\n");
}
function downloadTranscript(kind) {
  if (!transcript.length) return;
  const blob = new Blob([buildTranscript(kind)], { type: kind === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const d = new Date(), pad = (n) => String(n).padStart(2, "0");
  link.href = url; link.download = "ftc-assistant-transcript-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + "." + kind;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
$("dlmd").addEventListener("click", () => downloadTranscript("md"));
$("dltxt").addEventListener("click", () => downloadTranscript("txt"));

// ---------- open_url client tool (allow-listed, https only) ----------
function openUrl(params) {
  const href = params && safeHref(String(params.url || ""), true);
  if (!href || href.startsWith("mailto:")) return "That link is not on the allowed CSUN list, so it was not opened.";
  const w = window.open(href, "_blank", "noopener,noreferrer");
  if (!w) return "The browser blocked the new tab. Tell the user to tap the link in the chat.";
  return "Opened " + href;
}
// share_link client tool: the only way the agent shows a link, download, or image. Its replies contain no URLs (they are spoken aloud).
let lastCard = { url: "", at: 0 };
function cardHtml(href, title, kind) {
  const isMail = href.startsWith("mailto:");
  const fname = isMail ? null : fileNameOf(href);
  let k = kind;
  if (k !== "image" && k !== "download" && k !== "link") k = fname && IMG_RE.test(fname) ? "image" : fname && FILE_RE.test(fname) ? "download" : "link";
  const label = esc(String(title || fname || "Link").slice(0, 90));
  const ext = isMail ? "MAIL" : k === "link" ? "LINK" : fname && fname.includes(".") ? esc(fname.split(".").pop().toUpperCase().slice(0, 4)) : k === "image" ? "IMG" : "GET";
  const thumb = k === "image" ? '<a class="thumb" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(href) + '" alt="' + label + '" referrerpolicy="no-referrer" onerror="this.closest(\'.thumb\').remove()"></a>' : "";
  return thumb + '<a class="file" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer"' + (k === "download" || k === "image" ? " download" : "") + '>' +
    '<span class="ext">' + ext + '</span><span class="fn">' + label + '</span><span class="dl" aria-hidden="true">' + (k === "link" ? "&#8599;" : "&#8681;") + "</span></a>";
}
async function addVideoCard(href, title) {
  const v = parseVideo(href);
  if (!v) return false;
  const info = await resolveVideo(v, href);
  if (!info) return false; // private, removed or blocked
  if (lastCard.url === href && Date.now() - lastCard.at < 30000) return true;
  lastCard = { url: href, at: Date.now() };
  logItem({ t: "video", url: href, title: String(title || info.title || "Video") });
  transcript.push({ role: "agent", text: "[" + String(title || info.title || "Video").replace(/[\[\]]/g, "") + "](" + info.watchUrl + ")", at: Date.now() });
  document.body.classList.add("has-msgs");
  const d = document.createElement("div");
  d.className = "msg agent card videocard";
  d.innerHTML = videoCardHtml(v, info, title);
  wireVideo(d);
  logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
  return true;
}
function addCard(url, title, kind) {
  const href = safeHref(String(url || ""));
  if (!href) return false;
  if (kind === "video" || parseVideo(href)) { addVideoCard(href, title); return true; }
  if (lastCard.url === href && Date.now() - lastCard.at < 30000) return true; // avoid duplicates
  lastCard = { url: href, at: Date.now() };
  logItem({ t: "card", url: href, title: String(title || href), kind });
  transcript.push({ role: "agent", text: "[" + String(title || href).replace(/[\[\]]/g, "") + "](" + href + ")", at: Date.now() });
  document.body.classList.add("has-msgs");
  const d = document.createElement("div");
  d.className = "msg agent card";
  d.innerHTML = '<div class="files">' + cardHtml(href, title, kind) + "</div>";
  logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
  return true;
}
async function shareLink(params) {
  const href = params && safeHref(String(params.url || ""));
  if (href && (params.kind === "video" || parseVideo(href))) {
    const okv = await addVideoCard(href, params.title);
    return okv ? "Video shown in the chat. Now just say you put it in the chat; do not say or write any address." : "That video isn't available (private, removed or blocked), so it was not shown. Don't mention a video; use another source.";
  }
  const ok = addCard(params && params.url, params && params.title, params && params.kind);
  return ok ? "Shown in the chat. Now just say you put it in the chat; do not say or write any address." : "That link is not on the allowed list, so it was not shown. Describe where to find it in words instead.";
}
// Belt and suspenders: the agent's text is spoken aloud and must contain no addresses. If any slip through, show them as cards and strip them from the displayed text.
function stripAddresses(text) {
  const cards = [];
  let t = text.replace(/\[([^\]]*)\]\(((?:https?:|mailto:)[^)\s]*)\)/gi, (_, label, u) => { cards.push([u, label]); return label; });
  t = t.replace(/\bhttps?:\/\/[^\s)>\]]+/gi, (u) => { cards.push([u, ""]); return ""; });
  t = t.replace(/\bwww\.[^\s)>\]]+/gi, (u) => { cards.push(["https://" + u, ""]); return ""; });
  t = t.replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, (m) => { cards.push(["mailto:" + m, "Email"]); return ""; });
  t = t.replace(/[ \t]+([.,;!?])/g, "$1").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return { text: t, cards };
}
// ---------- create_document and generate_image ----------
const fmtSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
async function createDocumentTool(params) {
  let res;
  try { res = await createDocument(params || {}); } catch (e) { console.warn(e); return "The document couldn't be created. Tell the person briefly and give the steps in words instead."; }
  if (res.error) return res.error;
  logItem({ t: "doc", title: res.title + " (" + res.format.toUpperCase() + ")" });
  transcript.push({ role: "agent", text: "[" + res.title.replace(/[\[\]]/g, "") + " (" + res.format.toUpperCase() + " document)](" + "document: " + res.fileName + ")", at: Date.now() });
  document.body.classList.add("has-msgs");
  const d = document.createElement("div");
  d.className = "msg agent card doccard";
  const meta = [res.format.toUpperCase(), res.pages ? res.pages + (res.pages === 1 ? " page" : " pages") : null, fmtSize(res.size)].filter(Boolean).join(" · ");
  d.innerHTML = '<div class="doc"><div class="dhead"><span class="ext">' + esc(res.format.toUpperCase()) + '</span><div class="dt"><b>' + esc(res.title) + "</b><small>" + esc(meta) + '</small></div></div>' +
    '<pre class="dprev">' + esc(res.preview) + '</pre><div class="dbtns"><a class="dbtn primary" href="' + res.blobUrl + '" download="' + esc(res.fileName) + '">Download</a>' +
    (res.format === "md" ? "" : '<a class="dbtn" href="' + res.blobUrl + '" target="_blank" rel="noopener">Open</a>') + "</div></div>";
  logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
  return "The document was created and shown in the chat as a download. Just say you put it in the chat; do not say or write any address.";
}
async function generateImageTool(params) {
  const res = await generateImage(params && params.prompt, params && params.aspect);
  if (res.error) return res.error;
  transcript.push({ role: "agent", text: "[Generated image: " + String(res.alt).slice(0, 80).replace(/[\[\]]/g, "") + "](generated image)", at: Date.now() });
  document.body.classList.add("has-msgs");
  const d = document.createElement("div");
  d.className = "msg agent card gencard";
  d.innerHTML = '<div class="gen"><a class="thumb" href="' + res.blobUrl + '" target="_blank" rel="noopener"><img src="' + res.blobUrl + '" alt="' + esc(res.alt) + '"></a>' +
    '<div class="dbtns"><a class="dbtn primary" href="' + res.blobUrl + '" download="ftc-assistant-image.jpg">Download image</a></div><small class="gnote">AI-generated illustration</small></div>';
  logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
  return "The image was created and shown in the chat. Just say you put it in the chat. " + res.left + " more images allowed this session.";
}
const clientTools = { open_url: openUrl, share_link: shareLink, create_document: createDocumentTool, generate_image: generateImageTool };

// ---------- conversation ----------
let conv = null, mode = "idle", status = "disconnected", lastTyped = { text: "", at: 0 };

// ---------- echo protection ----------
// Evidence (conv_1101...): the bot's own speech came back through the mic as user turns and cut the bot off mid-sentence.
// Default is half-duplex: the mic is muted while the bot speaks. "Headphones" mode allows talking over the bot.
let talkOver = false; try { talkOver = localStorage.getItem("ftc_talkover") === "1"; } catch (e) {}
let bargeIn = false, micMuted = null, lastBotAudio = 0, mutedSince = 0; const HOLD_MS = 1600, MAX_MUTE_MS = 40000;
const hpBtn = document.getElementById("hp"), bargeBtn = document.getElementById("barge");
function paintHp() { if (hpBtn) { hpBtn.textContent = talkOver ? "Headphones mode: on" : "Using headphones? Let me talk over it"; hpBtn.setAttribute("aria-pressed", String(talkOver)); } }
function syncMic() {
  if (!conv || conv.type !== "voice" || !conv.setMicMuted) return;
  let out = 0; try { out = conv.getOutputVolume() || 0; } catch (e) {}
  const speaking = mode === "speaking";
  // any sign the bot is (still) producing audio keeps the mic closed; reopen only after HOLD_MS of real quiet
  if (speaking || out > 0.05) lastBotAudio = Date.now();
  let botActive = Date.now() - lastBotAudio < HOLD_MS;
  // safety: never keep the mic closed for more than MAX_MUTE_MS in a row (a stuck mute once swallowed a whole question)
  if (botActive && micMuted && Date.now() - mutedSince > MAX_MUTE_MS) { botActive = false; bargeIn = true; }
  document.body.classList.toggle("speaking", botActive && !talkOver);
  const wantMuted = !!pendingChip || hiddenNow || (!talkOver && !bargeIn && botActive);
  if (wantMuted !== micMuted) { micMuted = wantMuted; mutedSince = wantMuted ? Date.now() : 0; try { conv.setMicMuted(wantMuted); } catch (e) {} }
  if (!wantMuted) { // belt and braces: make sure the live mic track is really enabled
    for (const s of openStreams) for (const t of s.getAudioTracks()) if (t.readyState === "live" && !t.enabled) { try { conv.setMicMuted(false); t.enabled = true; } catch (e) {} }
  }
}
function onModeForMic(m) {
  if (m === "speaking") bargeIn = false;
  lastBotAudio = Date.now(); syncMic();
}
// the bot's text arrives before/while its audio plays, and tool calls leave gaps between sentences: stay closed
function botTurnStarted() { lastBotAudio = Date.now(); bargeIn = false; syncMic(); }
setInterval(syncMic, 120);
if (hpBtn) { paintHp(); hpBtn.addEventListener("click", () => { talkOver = !talkOver; try { localStorage.setItem("ftc_talkover", talkOver ? "1" : "0"); } catch (e) {} paintHp(); syncMic(); }); }
if (bargeBtn) bargeBtn.addEventListener("click", () => { bargeIn = true; syncMic(); });

// ---------- voice barge-in with sustained speech ----------
// While the bot talks the real mic track stays disabled (so echo, coughs and bumps cannot stop it). A second, local-only copy of the
// mic (echo-cancelled) feeds a tiny level meter. Voice clearly above the echo floor for BARGE_MS opens the mic.
// The AudioContext is created/resumed inside user gestures (iOS keeps contexts created later suspended, which silently killed the meter).
const BARGE_MS = 280, VAD_MS = 40, MIN_THR = 0.018, ECHO_MULT = 2.0;
let tap = null, tapCtx = null, vadSustained = 0, vadEcho = 0.01, fakeRms = null, vadLevel = 0, vadThr = 0.03;
const tapStreams = new WeakSet();
function primeAudio() {
  try {
    if (!tapCtx || tapCtx.state === "closed") { const Ctx = window.AudioContext || window.webkitAudioContext; if (Ctx) tapCtx = new Ctx(); }
    if (tapCtx && tapCtx.state !== "running") tapCtx.resume().catch(() => {});
  } catch (e) {}
}
["pointerdown", "touchstart", "touchend", "click", "keydown"].forEach((ev) => document.addEventListener(ev, primeAudio, { capture: true, passive: true }));
function ensureTap() {
  primeAudio();
  if (tap && tap.track.readyState === "live" && tap.ctx === tapCtx) return tap;
  if (tap) { try { tap.src.disconnect(); } catch (e) {} tap = null; }
  if (!tapCtx) return null;
  let src = null;
  for (const s of openStreams) if (!tapStreams.has(s) && s.getAudioTracks().some((t) => t.readyState === "live")) src = s;
  if (!src) return null;
  try {
    const track = src.getAudioTracks().find((t) => t.readyState === "live").clone(); track.enabled = true;
    const stream = new MediaStream([track]); tapStreams.add(stream); openStreams.add(stream);
    const an = tapCtx.createAnalyser(); an.fftSize = 1024; const msrc = tapCtx.createMediaStreamSource(stream); msrc.connect(an);
    tap = { track, stream, ctx: tapCtx, an, src: msrc, buf: new Float32Array(an.fftSize) };
    return tap;
  } catch (e) { return null; }
}
function micLevel() {
  if (fakeRms !== null) return fakeRms;
  const t = ensureTap(); if (!t) return 0;
  t.an.getFloatTimeDomainData(t.buf); let s = 0; for (let i = 0; i < t.buf.length; i++) s += t.buf[i] * t.buf[i];
  return Math.sqrt(s / t.buf.length);
}
const lvlEl = document.getElementById("lvl");
function paintLevel(active) {
  if (!lvlEl) return;
  lvlEl.classList.toggle("on", active);
  if (!active) return;
  const f = Math.min(1, vadLevel / (vadThr * 2)); // full bar = twice the interrupt threshold
  lvlEl.firstElementChild.style.width = Math.round(f * 100) + "%";
  lvlEl.classList.toggle("hot", vadLevel > vadThr);
}
function vadTick() {
  const active = !!conv && conv.type === "voice" && !talkOver && !bargeIn && micMuted && !pendingChip;
  if (!active) { vadSustained = 0; paintLevel(false); return; }
  const rms = micLevel(); vadLevel = rms; vadThr = Math.max(MIN_THR, vadEcho * ECHO_MULT);
  if (rms > vadThr) { vadSustained += VAD_MS; vadEcho = vadEcho * 0.998 + rms * 0.002; }
  else { vadSustained = Math.max(0, vadSustained - VAD_MS); vadEcho = vadEcho * 0.97 + rms * 0.03; }
  paintLevel(true);
  if (vadSustained >= BARGE_MS) { vadSustained = 0; bargeIn = true; syncMic(); }
}
setInterval(vadTick, VAD_MS);
window.__vad = { level: () => micLevel(), ctxState: () => (tapCtx ? tapCtx.state : "none"), thr: () => vadThr, setRms: (v) => { fakeRms = v; }, state: () => ({ bargeIn, micMuted, vadEcho, vadSustained }) };

function renderItem(it) {
  lastCard = { url: "", at: 0 };
  if (it.t === "msg") addMsg(it.role, it.text);
  else if (it.t === "card") addCard(it.url, it.title, it.kind);
  else if (it.t === "video") addVideoCard(it.url, it.title);
  else if (it.t === "doc") addSys("Earlier document: " + it.title + " (the download is not kept after a reload; ask for it again if needed)");
}
function restoreChat() {
  const s = store.load();
  if (!s || !s.items.length) return false;
  restoring = true;
  for (const it of s.items) { items.push(it); seenIds.add(it.id); renderItem(it); }
  restoring = false;
  showLive();
  addSys("Welcome back. Your chat is restored from this device (kept for 24 hours). Keep typing, or tap Start call to talk. New chat clears it.");
  setStatus();
  return true;
}
function onRemoteItem(it) {
  if (!it || seenIds.has(it.id)) return;
  restoring = true; items.push(it); seenIds.add(it.id); showLive(); renderItem(it); restoring = false;
}
function resetChatLocal() {
  items.length = 0; seenIds.clear(); transcript.length = 0; logEl.innerHTML = ""; lastCard = { url: "", at: 0 };
  document.body.classList.remove("has-msgs"); lastTyped = { text: "", at: 0 };
  needsReconnect = null; backToLanding();
}
function onRemoteClear() { suppressReconnect = true; if (conv) endCall(); resetChatLocal(); }
// Only one tab holds the live session: a tab that starts a session claims it; the previous holder steps down and keeps mirroring.
function onRemoteClaim() {
  claimedElsewhere = true; needsReconnect = null;
  if (conv) { suppressReconnect = true; addSys("This chat is now continuing in another tab. Send a message here to bring it back."); endCall(); }
}
async function newChat() {
  suppressReconnect = true; if (conv) await endCall();
  store.clear(); tabs.post("clear"); resetChatLocal();
}
// After any session starts: hand the new session the earlier conversation so it continues instead of restarting.
function afterSessionStart(c, pendingUser) {
  claimedElsewhere = false; needsReconnect = null; tabs.post("claim");
  let list = items;
  if (pendingUser) { const last = items[items.length - 1]; if (last && last.t === "msg" && last.role === "user" && last.text === pendingUser) list = items.slice(0, -1); }
  if (!list.some((i) => i.t === "msg")) return;
  try { c.sendContextualUpdate(buildResumeContext(list)); } catch (e) { console.warn(e); }
}
let needsReconnect = null, suppressReconnect = false, claimedElsewhere = false, pausedByHide = false, endingForPageHide = false;

const baseOptions = () => ({
  agentId: AGENT_ID,
  dynamicVariables: { client_surface: "embed" },
  clientTools,
  onMessage: ({ message, role }) => {
    if (!message) return;
    if (role === "user" && lastTyped.text === message && Date.now() - lastTyped.at < 5000) return; // typed text already shown
    if (role === "user") { addMsg("user", message); return; }
    botTurnStarted();
    const s = stripAddresses(message);
    if (s.text) addMsg("agent", s.text);
    for (const [u, label] of s.cards) addCard(u, label || undefined, undefined);
  },
  onModeChange: ({ mode: m }) => {
    mode = m; setStatus(); onModeForMic(m);
    if (pendingChip) {
      if (m === "speaking") sawSpeaking = true;
      // sending happens in quietWatch() once the agent has been silent for a while
    }
  },
  onStatusChange: ({ status: s }) => { status = s; setStatus(); },
  onDisconnect: () => {
    const wasVoice = !!conv && conv.type === "voice";
    const expected = suppressReconnect; suppressReconnect = false;
    if (!expected && !userEnded) { needsReconnect = { voice: wasVoice, why: pausedByHide ? "hidden" : endingForPageHide ? "pagehide" : "dropped" }; }
    userEnded = false; pausedByHide = false; endingForPageHide = false;
    try { if (tap) tap.src.disconnect(); } catch (e) {} tap = null; vadSustained = 0; document.body.classList.remove("speaking"); micMuted = null; lastBotAudio = 0; conv = null; mode = "idle"; status = "disconnected"; pendingChip = null; callBtn.textContent = "Start call"; callBtn.classList.remove("live"); document.body.classList.add("ended"); setStatus(); },
  onError: (m) => { addSys("Connection problem. Please try again."); console.warn(m); },
});

function setStatus() {
  if (status === "connecting") statusEl.textContent = "Connecting…";
  else if (status === "connected") statusEl.textContent = conv && conv.type === "voice" ? (mode === "speaking" ? "Speaking…" : "Listening…") : "Chat connected";
  else statusEl.textContent = started ? "Not connected. Type to continue, or tap Start call to talk." : "";
}

let nextOverrides = null, userEnded = false;
let startPending = null;
async function startCall() {
  callBtn.disabled = true; talkBtn.disabled = true;
  showLive();
  document.body.classList.remove("ended");
  try {
    status = "connecting"; setStatus();
    let ov = nextOverrides; nextOverrides = null;
    if (!ov && hasHistory()) ov = { agent: { firstMessage: "" } }; // resuming: no second greeting
    conv = await Conversation.startSession(ov ? { ...baseOptions(), overrides: ov } : baseOptions());
    afterSessionStart(conv, startPending); startPending = null; setStatus();
    callBtn.textContent = "End call"; callBtn.classList.add("live");
    return true;
  } catch (e) {
    conv = null; status = "disconnected"; setStatus();
    addSys("Could not start the call. Check microphone permission, or type instead.");
    pendingChip = null;
    console.warn(e);
    return false;
  } finally { callBtn.disabled = false; talkBtn.disabled = false; }
}
talkBtn.addEventListener("click", () => startCall());

// ---------- example chips: start a voice call, then send the question once the spoken intro is done ----------
let pendingChip = null, sawSpeaking = false, chipTimer = null;
function sendPendingChip() {
  if (!pendingChip || !conv) return;
  const q = pendingChip; pendingChip = null; clearTimeout(chipTimer);
  try { conv.setMicMuted && conv.setMicMuted(false); micMuted = false; mutedSince = 0; } catch (e) {}
  lastTyped = { text: q, at: Date.now() };
  addMsg("user", q);
  try { conv.sendUserMessage(q); } catch (e) { console.warn(e); }
}
// Send the chip question only after the greeting has really finished:
// the agent has spoken, and it has then been "listening" with near-zero output volume for 1.5 s.
function quietWatch() {
  let quietSince = 0;
  const iv = setInterval(() => {
    if (!pendingChip || !conv) { clearInterval(iv); return; }
    let out = 0; try { out = conv.getOutputVolume() || 0; } catch (e) {}
    if (out > 0.02) sawSpeaking = true;
    const quiet = sawSpeaking && mode === "listening" && out < 0.02;
    if (!quiet) { quietSince = 0; return; }
    if (!quietSince) quietSince = Date.now();
    if (Date.now() - quietSince >= 1500) { clearInterval(iv); sendPendingChip(); }
  }, 250);
}
async function askChip(q) {
  if (conv) return;
  showLive();
  // 1) show the question straight away, 2) start the session with no spoken greeting, 3) send the question as the first turn
  lastTyped = { text: q, at: Date.now() };
  addMsg("user", q);
  nextOverrides = { agent: { firstMessage: "" } };
  startPending = q;
  const ok = await startCall();
  if (!ok || !conv) return;
  try { conv.sendUserMessage(q); } catch (e) { console.warn(e); }
  lastBotAudio = Date.now(); syncMic();
}
chips.forEach((c) => c.addEventListener("click", () => askChip(c.textContent.trim())));
async function endCall() { if (conv) { try { await conv.endSession(); } catch (e) {} } releaseMic(); }
// Stop any microphone tracks still open (the SDK normally does this on endSession; this is a belt-and-braces check).
const openStreams = new Set();
(function trackMic() {
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) return;
  const orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => { const s = await orig(c); openStreams.add(s); return s; };
})();
function releaseMic() {
  for (const s of openStreams) { try { s.getTracks().forEach((t) => { if (t.readyState === "live") t.stop(); }); } catch (e) {} }
  openStreams.clear();
}

// ---------- tab hidden / app backgrounded / page closed ----------
// The session is NOT ended when the tab is hidden. While hidden the mic is closed (privacy, no stray noise). After HIDE_PAUSE_MS hidden the
// session is paused to save the line; the chat stays, and it reconnects (with the earlier conversation as context) when the person returns.
// If the connection drops anyway (iOS suspends the mic/WebRTC in the background), the same reconnect path runs.
const HIDE_PAUSE_MS = 180000;
let hideTimer = null, hiddenNow = document.visibilityState === "hidden", lastAutoTry = 0;
async function pauseForHide() {
  hideTimer = null;
  if (!conv) return;
  pausedByHide = true; pendingChip = null; clearTimeout(chipTimer);
  await endCall();
}
async function maybeResume() {
  if (hiddenNow || claimedElsewhere || !started) return;
  if (conv && status === "disconnected") { suppressReconnect = false; try { await conv.endSession(); } catch (e) {} }
  if (conv || !needsReconnect) return;
  if (Date.now() - lastAutoTry < 6000) return; lastAutoTry = Date.now();
  const nr = needsReconnect;
  if (nr.voice) {
    const ok = await startCall(); // voice again, no greeting, context handed over
    if (!ok) { needsReconnect = null; addSys("Voice could not restart. Type to continue, or tap Start call."); }
  } else {
    addSys("Reconnected quietly in the background; just keep typing."); needsReconnect = null; // text sessions start on the next message
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    hiddenNow = true; syncMic();
    if (conv && !hideTimer) hideTimer = setTimeout(pauseForHide, HIDE_PAUSE_MS);
  } else {
    hiddenNow = false; clearTimeout(hideTimer); hideTimer = null; syncMic();
    maybeResume();
  }
});
window.addEventListener("online", () => maybeResume());
document.addEventListener("resume", () => maybeResume());
// The page is really going away (close, reload, navigate): hang up so the mic and the line are released. The chat is already saved.
window.addEventListener("pagehide", () => { if (conv) { endingForPageHide = true; endCall(); } else releaseMic(); });
window.addEventListener("pageshow", (e) => { if (e.persisted) { hiddenNow = false; maybeResume(); } });
window.addEventListener("storage", (e) => { if (e.key === "ftc_chat_v1" && e.newValue === null && items.length) onRemoteClear(); });
// Back to the "Tap to talk" start screen (the transcript is kept and can still be downloaded).
function backToLanding() {
  if (conv) return;
  started = false;
  document.body.classList.remove("live", "ended");
  document.body.classList.add("landing");
  statusEl.textContent = "";
  callBtn.textContent = "Start call"; callBtn.classList.remove("live");
}
callBtn.addEventListener("click", async () => {
  if (conv && conv.type === "voice") { userEnded = true; endCall(); return; }
  if (conv) { suppressReconnect = true; await endCall(); } // a text-only session: swap it for voice
  document.body.classList.remove("ended"); startCall();
});

async function sendText() {
  const t = textEl.value.trim();
  if (!t) return;
  textEl.value = "";
  lastTyped = { text: t, at: Date.now() };
  showLive();
  addMsg("user", t);
  try {
    if (!conv) {
      status = "connecting"; setStatus();
      conv = await Conversation.startSession({ ...baseOptions(), textOnly: true, overrides: { agent: { firstMessage: "" } } });
      afterSessionStart(conv, t);
    }
    conv.sendUserMessage(t);
  } catch (e) {
    conv = null; status = "disconnected"; setStatus();
    addSys("Could not send. Please try again.");
    console.warn(e);
  }
}
sendBtn.addEventListener("click", sendText);
textEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); sendText(); } });

const newBtn = document.getElementById("newchat");
if (newBtn) newBtn.addEventListener("click", () => { if (items.length && !confirm("Clear this chat from this device?")) return; newChat(); });
restoreChat();

// ---------- orb ----------
const ctx = canvas.getContext("2d");
let level = 0, t0 = performance.now();
function volumes() {
  if (!conv || conv.type !== "voice") return { i: 0, o: 0 };
  try { return { i: conv.getInputVolume() || 0, o: conv.getOutputVolume() || 0 }; } catch (e) { return { i: 0, o: 0 }; }
}
function frame(now) {
  const t = (now - t0) / 1000, W = canvas.width, H = canvas.height, c = W / 2;
  const v = volumes();
  const live = status === "connected" && conv && conv.type === "voice";
  const speaking = live && mode === "speaking";
  const target = live ? Math.min(1, (speaking ? v.o : v.i) * 1.6) : status === "connecting" ? 0.25 + 0.15 * Math.sin(t * 6) : 0.08 + 0.05 * Math.sin(t * 1.5);
  level += (target - level) * 0.22;
  const hue = speaking ? [[70, 120, 230], [150, 90, 220]] : live ? [[20, 170, 150], [60, 130, 220]] : [[120, 150, 190], [170, 190, 220]];
  const [a, b] = hue;
  const R = c * (0.62 + 0.2 * level);
  ctx.clearRect(0, 0, W, H);
  ctx.save(); ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.clip();
  const base = ctx.createRadialGradient(c, c, R * 0.1, c, c, R);
  base.addColorStop(0, "rgb(" + b.join(",") + ")"); base.addColorStop(1, "rgb(" + a.join(",") + ")");
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
  for (let k = 0; k < 4; k++) {
    const ang = t * (0.5 + k * 0.23) + k * 1.7, rad = R * (0.25 + 0.3 * level) * (0.6 + 0.4 * Math.sin(t * 0.8 + k));
    const x = c + Math.cos(ang) * rad, y = c + Math.sin(ang * 1.1) * rad;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R * (0.55 + 0.25 * level));
    const col = k % 2 ? a : b;
    g.addColorStop(0, "rgba(" + col.join(",") + ",0.85)"); g.addColorStop(1, "rgba(" + col.join(",") + ",0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const hl = ctx.createRadialGradient(c - R * 0.35, c - R * 0.4, 0, c - R * 0.35, c - R * 0.4, R * 0.7);
  hl.addColorStop(0, "rgba(255,255,255,0.45)"); hl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = hl; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__ftc = { items: () => items, store, tabs, newChat, restoreChat, maybeResume, pauseForHide, get needsReconnect() { return needsReconnect; }, createDocument, createDocumentTool, generateImageTool, shareLink, stripAddresses, addCard, shareLink, renderMarkdown, safeHref, get conv() { return conv; }, get mode() { return mode; }, get status() { return status; }, get level() { return level; } };
