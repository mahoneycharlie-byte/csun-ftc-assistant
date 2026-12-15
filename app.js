// CSUN FTC assistant embed page. No build step, no secrets: the agent is public.
import { Conversation } from "https://esm.sh/@elevenlabs/client@1.42.0";
import { ACCEPT, MAX_BYTES, classify, downscaleImage, extractText, looksLikeStudentRecords, framedText, framedNative } from "./attach.js?v=20261213r";
import { parseVideo, resolveVideo, videoCardHtml, wireVideo, generateImage, createDocument, IMAGE_LIMIT } from "./features.js?v=20261213r";
import { getLang, setLang, withLang, mountLangPicker, langLabel } from "./lang.js?v=20261214L1";
import { withVoice, mountVoicePicker, loadVoicePolicy, voiceLabel } from "./voice.js?v=20261214V1";
import { ChatStore, buildResumeContext, TabSync, newId } from "./chat-persist.js?v=20261213r";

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
const EXTRA_HOST_SUFFIXES = ["wikipedia.org", "wikimedia.org", "respondus.com", "instructure.com", "canvaslms.com", "zoom.us", "panopto.com", "v-cdn.net", "youtube.com", "youtu.be", "youtube-nocookie.com", "vimeo.com", "guidde.com", "mahoneycharlie-byte.github.io"];
// CSUN-operated hosts outside csun.edu. live-csu-northridge.pantheonsite.io is the Pantheon host that serves csun.edu files:
// CSUN pages link PDFs such as the "Importing Final Grades into SOLAR" guide there, and the crawled KB keeps those links.
const CSUN_HOSTED_HOSTS = ["live-csu-northridge.pantheonsite.io", "mycsun.box.com", "mycsun.app.box.com", "csun.libapps.com", "csun.libcal.com", "csun.topdesk.net"];
const hostMatches = (host, suf) => host === suf || host.endsWith("." + suf);
// Clean up what the model may pass: surrounding quotes/brackets, trailing punctuation, HTML entities, and plain http on CSUN hosts (upgraded to https).
function normalizeUrl(raw) {
  let s = String(raw || "").trim().replace(/&amp;/g, "&");
  const isOpen = (c) => c === '<' || c === '(' || c === '"' || c === "'" || c === '`' || /\s/.test(c);
  const isClose = (c) => isOpen(c) || c === '>' || c === ')' || '.,;:!?'.includes(c);
  while (s && isOpen(s[0])) s = s.slice(1);
  while (s && isClose(s[s.length - 1])) s = s.slice(0, -1);
  if (/^http:\/\//i.test(s)) {
    try { const h = new URL(s).hostname.toLowerCase(); if (h === "csun.edu" || h.endsWith(".csun.edu") || CSUN_HOSTED_HOSTS.includes(h)) s = "https://" + s.slice(7); } catch (e) {}
  }
  return s;
}
function safeHref(raw, strict) {
  try {
    const u = new URL(normalizeUrl(raw));
    if (u.protocol === "mailto:") return strict ? null : u.href;
    // tap-to-call cards: only the two verified CSUN numbers (IT Help Center 1400, Faculty Technology Center)
    if (u.protocol === "tel:") return !strict && /^tel:\+1(8186771400|8186773443)$/.test(u.href) ? u.href : null;
    const host = u.hostname.toLowerCase();
    if (u.protocol !== "https:") return null;
    // CSUN links: the listed hosts plus any public *.csun.edu subdomain (search results can come from library, catalog, etc.)
    if (ALLOWED_HOSTS.includes(host) || host.endsWith(".csun.edu") || CSUN_HOSTED_HOSTS.includes(host)) return u.href;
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
const items = [];          // structured chat items, persisted: {id,t:"msg"|"card"|"video"|"doc"|"attach",...}
const seenIds = new Set();
let restoring = false;     // true while re-rendering saved/mirrored items (no logging, no broadcast)
const tabs = new TabSync("ftc-chat", { item: (m) => onRemoteItem(m.item), claim: () => onRemoteClaim(), clear: () => onRemoteClear() });
function logItem(it) {
  if (restoring) return;
  it.id = it.id || newId(); it.at = it.at || Date.now();
  items.push(it); seenIds.add(it.id); store.save(items); tabs.post("item", { item: it });
}
const hasHistory = () => items.some((i) => i.t === "msg" || i.t === "attach");
function addMsg(role, text) {
  transcript.push({ role: role === "user" ? "user" : "agent", text, at: Date.now() });
  logItem({ t: "msg", role: role === "user" ? "user" : "agent", text });
  document.body.classList.add("has-msgs");
  const d = document.createElement("div");
  d.className = "msg " + (role === "user" ? "user" : "agent");
  d.dir = "auto"; // Arabic/Persian bubbles read right-to-left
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

// ---------- transcript download: one button, plain text, links written as "text (url)" ----------
function buildTranscript() {
  const stamp = new Date().toLocaleString();
  const lines = ["CSUN FTC Assistant (demo): conversation transcript", stamp, ""];
  for (const m of transcript) {
    const who = m.role === "user" ? "You" : m.role === "agent" ? "Assistant" : "Note";
    const body = m.text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => (u.startsWith("mailto:") ? t + " (" + u.slice(7) + ")" : t + " (" + u + ")")).replace(/\*\*([^*]+)\*\*/g, "$1");
    lines.push(who + ": " + body, "");
  }
  return lines.join("\n");
}
function downloadTranscript() {
  if (!transcript.length) return;
  const blob = new Blob([buildTranscript()], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const d = new Date(), pad = (n) => String(n).padStart(2, "0");
  link.href = url; link.download = "ftc-assistant-transcript-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".txt";
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
$("dlbtn").addEventListener("click", () => downloadTranscript());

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
  const isTel = href.startsWith("tel:");
  const fname = isMail ? null : fileNameOf(href);
  let k = kind;
  if (k !== "image" && k !== "download" && k !== "link") k = fname && IMG_RE.test(fname) ? "image" : fname && FILE_RE.test(fname) ? "download" : "link";
  const label = esc(String(title || fname || "Link").slice(0, 90));
  const ext = isTel ? "CALL" : isMail ? "MAIL" : k === "link" ? "LINK" : fname && fname.includes(".") ? esc(fname.split(".").pop().toUpperCase().slice(0, 4)) : k === "image" ? "IMG" : "GET";
  const thumb = k === "image" ? '<a class="thumb" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(href) + '" alt="' + label + '" referrerpolicy="no-referrer" onerror="this.closest(\'.thumb\').remove()"></a>' : "";
  return thumb + '<a class="file" href="' + esc(href) + '"' + (isTel ? "" : ' target="_blank"') + ' rel="noopener noreferrer"' + (k === "download" || k === "image" ? " download" : "") + '>' +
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
  return ok ? "Shown in the chat. Now just say you put it in the chat; do not say or write any address." : "That link was not shown because it is not an allowed CSUN link. Do NOT tell the person to search for it or look it up. Instead, answer their question yourself: give the steps or describe what the page or guide covers, in words. If you have a different URL for the same topic copied from a search result or the links document (for example the CSUN web page that links to this file), you may call share_link once with that URL.";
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
const QS = new URLSearchParams(location.search);
const DEBUG = QS.get("debug") === "1";
const FORCE_DUPLEX = QS.get("duplex"); // "auto" (default) | "gated" (mic closed whenever the bot talks) | "open" (headphones)
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let callStart = 0;
const dbgLines = [];
function dlog(msg) {
  const t = callStart ? ((Date.now() - callStart) / 1000).toFixed(1) + "s" : "-";
  dbgLines.push(t + " " + msg); if (dbgLines.length > 9) dbgLines.shift();
  if (DEBUG) console.log("[ftcdbg] " + msg);
}

// ---------- interruption design ----------
// Evidence (conv_1101, 3:56 AM): with the mic always open, the bot's own first words leaked back as "user" turns and cut it off (echo canceller
// not yet adapted at the start of each speech burst). Evidence (live tests, 8:1x AM): half-duplex with a one-shot "barge" flag never let people
// interrupt reliably: the flag was reset by every speaking/listening mode flap, and the only fallback needed a working local audio meter (iOS
// often leaves a second AudioContext suspended/interrupted). The SDK uses WebRTC here: output.interrupt() is a no-op, the SERVER decides.
// So: (1) the mic is closed only for the first SETTLE_MS of each bot speech burst, then open so the server's own barge-in works;
//     (2) while closed, a local meter opens it early on ~250 ms of real voice and mutes bot playback at once (backup);
//     (3) a big Stop button / orb tap mutes playback locally AND sends "Stop talking." as text, which stops the bot server-side without any mic;
//     (4) if an echo turn is detected (a "user" turn that is mostly the bot's own words) the rest of the call falls back to half-duplex.
// Voice barge-in is the default (talkOver = true): the mic stays open while the assistant talks, so the user can just start speaking.
// Opt-out: "voice interrupt off" (talkOver = false) = tap Stop / tap the orb only, mic closed while the assistant talks.
let talkOver = FORCE_DUPLEX !== "gated"; try { if (FORCE_DUPLEX !== "gated" && FORCE_DUPLEX !== "open" && localStorage.getItem("ftc_voiceint") === "0") talkOver = false; } catch (e) {}
let sessionGated = FORCE_DUPLEX === "gated";
let micMuted = null, lastBotAudio = 0, lastAudioAt = 0, burstStart = 0, wasSpeaking = false, mutedSince = 0;
let bargeUntil = 0, bargeUserMsg = false;
const ducked = new Set(); let duckedAt = 0, duckHold = false;
let nInterrupts = 0, nEcho = 0, nStops = 0, nVadBarge = 0;
const agentRecent = [];
const SETTLE_MS = 1500, QUIET_MS = 700, HOLD_AUTO = 500, HOLD_GATED = 1600, BARGE_HOLD_MS = 6000, MAX_MUTE_MS = 40000;
const hpBtn = document.getElementById("hp"), stopBtn = document.getElementById("stopbtn");
function paintHp() { if (hpBtn) { hpBtn.textContent = talkOver ? "Voice interrupt: on" : "Voice interrupt: off"; hpBtn.title = talkOver ? "Just start talking to interrupt the assistant. Tap to turn off (for speakerphone echo or a noisy room)." : "Tap Stop or the orb to interrupt. Tap to turn voice interrupt back on."; hpBtn.setAttribute("aria-pressed", String(talkOver)); } }
const botAudioEls = () => Array.from(document.querySelectorAll("audio"));
function duckPlayback(hold) {
  for (const a of botAudioEls()) { if (!a.muted) { a.muted = true; ducked.add(a); } }
  duckedAt = Date.now(); duckHold = !!hold;
}
function restorePlayback(why) {
  if (!ducked.size) return;
  for (const a of ducked) { try { a.muted = false; } catch (e) {} }
  ducked.clear(); dlog("playback restored (" + why + ")");
}
function botSpeakingNow() {
  let out = 0; try { out = conv.getOutputVolume() || 0; } catch (e) {}
  return mode === "speaking" || out > 0.05;
}
function syncMic() {
  if (!conv || conv.type !== "voice" || !conv.setMicMuted) return;
  const now = Date.now();
  const sp = botSpeakingNow();
  if (sp) { if (!wasSpeaking && now - lastAudioAt > QUIET_MS) burstStart = now; lastAudioAt = now; lastBotAudio = now; }
  wasSpeaking = sp;
  const botActive = now - lastBotAudio < (sessionGated ? HOLD_GATED : HOLD_AUTO);
  const settling = sessionGated || !talkOver; // opt-out / echo fallback: mic closed for the whole bot turn (Stop button or orb tap interrupts)
  // safety: never keep the mic closed for more than MAX_MUTE_MS in a row
  if (botActive && micMuted && now - mutedSince > MAX_MUTE_MS) bargeUntil = now + 4000;
  const barge = now < bargeUntil;
  document.body.classList.toggle("speaking", botActive && !talkOver);
  const wasBotSay = document.body.classList.contains("botsay");
  document.body.classList.toggle("botsay", botActive);
  // the Stop button appearing/disappearing changes the transcript height: keep the newest text in view if the reader was at the bottom
  if (wasBotSay !== botActive && logEl && logEl.scrollHeight - logEl.clientHeight - logEl.scrollTop < 80 + 60) logEl.scrollTop = logEl.scrollHeight;
  // chip question: keep the mic closed from the tap until the bot's first spoken reply has finished, so background speech
  // (a TV, someone nearby) can't be taken as the user's turn and hold back that reply (conv_1601, 11:45 AM: reply held ~20 s)
  // released as soon as the first reply's audio actually begins, so the user can barge in by voice during that reply
  if (chipMicHold && chipReplySpoke) { chipMicHold = false; dlog("chip mic hold released (first reply audio started)"); }
  if (chipMicHold && now - chipHoldStart > CHIP_HOLD_MAX_MS) { chipMicHold = false; dlog("chip mic hold timed out"); }
  // before the assistant's first audio of the call has started, keep the mic closed so background speech can't hold back the first reply
  if (!firstAudioSeen && firstGateStart && Date.now() - firstGateStart > 15000) { firstAudioSeen = true; dlog("first-audio mic hold timed out"); }
  if (!firstAudioSeen) { let o = 0; try { o = conv.getOutputVolume() || 0; } catch (e) {} if (o > 0.02) { firstAudioSeen = true; dlog("first assistant audio started"); } }
  const interruptOff = !talkOver || sessionGated;
  const wantMuted = !!pendingChip || chipMicHold || hiddenNow || !firstAudioSeen || (interruptOff && !barge && botActive);
  if (wantMuted !== micMuted) { micMuted = wantMuted; mutedSince = wantMuted ? now : 0; dlog("mic " + (wantMuted ? "CLOSED" : "OPEN")); try { conv.setMicMuted(wantMuted); } catch (e) { dlog("setMicMuted threw " + e); } }
  if (ducked.size && now - duckedAt > (duckHold ? 8000 : 3000)) restorePlayback(duckHold ? "stop timeout" : "no server interruption, false alarm");
}
function onModeForMic(m) { if (m === "speaking") { const now = Date.now(); if (now - lastAudioAt > QUIET_MS) burstStart = now; lastAudioAt = now; lastBotAudio = now; } syncMic(); }
// the bot's text arrives before/while its audio plays, and tool calls leave gaps between sentences
function noteChipReplyAudio() { if (chipMicHold && botSpeakingNow()) chipReplySpoke = true; }
setInterval(noteChipReplyAudio, 100);
function botTurnStarted() { const now = Date.now(); if (now - lastAudioAt > QUIET_MS) burstStart = now; lastBotAudio = now + 2500; /* keep closed until its audio starts */ syncMic(); }
setInterval(syncMic, 100);
if (hpBtn) { paintHp(); hpBtn.addEventListener("click", () => { talkOver = !talkOver; try { localStorage.setItem("ftc_voiceint", talkOver ? "1" : "0"); } catch (e) {} paintHp(); syncMic(); }); }

// local barge-in (backup while the mic is closed): voice opens the mic early and mutes bot playback right away
function bargeIn(src) {
  const now = Date.now();
  if (now < bargeUntil) return;
  bargeUntil = now + BARGE_HOLD_MS; bargeUserMsg = false; nVadBarge++;
  duckPlayback(false);
  dlog("BARGE (" + src + "): mic opened, bot playback muted");
  syncMic();
}
// Stop button / orb tap: works with no microphone at all
let lastStopAt = 0;
function stopBot(src) {
  const now = Date.now();
  if (now - lastStopAt < 600 || !conv) return;
  lastStopAt = now; nStops++;
  bargeUntil = now + 8000; bargeUserMsg = true;
  duckPlayback(true);
  lastTyped = { text: "Stop talking.", at: now };
  try { conv.sendUserMessage("Stop talking."); } catch (e) { dlog("sendUserMessage threw " + e); }
  dlog("STOP (" + src + "): playback muted, 'Stop talking.' sent, mic open");
  syncMic();
}
if (stopBtn) { stopBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); stopBot("button"); }); stopBtn.addEventListener("click", () => stopBot("button-click")); }
canvas.addEventListener("pointerdown", () => { if (document.body.classList.contains("botsay") && document.body.classList.contains("live")) stopBot("orb"); });

// echo check: a "user" turn that is mostly the bot's own recent words
function rememberAgent(text) { agentRecent.push({ text: String(text).toLowerCase(), at: Date.now() }); while (agentRecent.length > 3) agentRecent.shift(); }
function looksLikeEcho(text) {
  const now = Date.now();
  if (now - lastBotAudio > 3500) return false;
  const toks = String(text).toLowerCase().match(/[a-z']+/g) || [];
  if (toks.length < 3) return false;
  const pool = new Set(); for (const m of agentRecent) if (now - m.at < 90000) for (const w of (m.text.match(/[a-z']+/g) || [])) pool.add(w);
  let hit = 0; for (const w of toks) if (pool.has(w)) hit++;
  return hit / toks.length >= 0.6;
}

// ---------- local voice meter (backup barge-in while the mic is closed) ----------
// The AudioContext is created/resumed inside user gestures, re-resumed whenever it is not running (iOS leaves it suspended or "interrupted"
// after the capture session starts), rebuilt if it stays dead, and the tap is rebuilt if its level is exactly zero for 3 s.
const BARGE_MS = 250, VAD_MS = 40, MIN_THR = 0.015, ECHO_MULT = 2.2, MIN_BAND = 0.4;
let tap = null, tapCtx = null, vadSustained = 0, vadEcho = 0.01, fakeRms = null, vadLevel = 0, vadThr = 0.03, tapBand = 0, deadMs = 0, ctxBadMs = 0, lastResume = 0, lastRebuild = 0, lastTapRebuild = 0;
const tapStreams = new WeakSet();
function primeAudio() {
  try {
    if (!tapCtx || tapCtx.state === "closed") {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) { tapCtx = new Ctx(); tapCtx.onstatechange = () => { dlog("AudioContext " + (tapCtx && tapCtx.state)); if (tapCtx && tapCtx.state !== "running") tapCtx.resume().catch(() => {}); }; }
    }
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
    const an = tapCtx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.3; const msrc = tapCtx.createMediaStreamSource(stream); msrc.connect(an);
    tap = { track, stream, ctx: tapCtx, an, src: msrc, buf: new Float32Array(an.fftSize), fbuf: new Float32Array(an.frequencyBinCount) };
    dlog("mic tap (re)built");
    return tap;
  } catch (e) { dlog("tap build failed " + e); return null; }
}
function micLevel() {
  if (fakeRms !== null) { tapBand = 1; return fakeRms; }
  const t = ensureTap(); if (!t) { tapBand = 0; return 0; }
  t.an.getFloatTimeDomainData(t.buf); let s = 0; for (let i = 0; i < t.buf.length; i++) s += t.buf[i] * t.buf[i];
  const rms = Math.sqrt(s / t.buf.length);
  tapBand = 0;
  if (rms > MIN_THR * 0.7) { // share of energy in the voice band (250-3500 Hz): thumps and bumps are mostly below it
    t.an.getFloatFrequencyData(t.fbuf);
    const binHz = t.ctx.sampleRate / t.an.fftSize; let v = 0, tot = 0;
    for (let i = 1; i < t.fbuf.length; i++) { const p = Math.pow(10, t.fbuf[i] / 10), f = i * binHz; tot += p; if (f >= 250 && f <= 3500) v += p; }
    tapBand = tot > 0 ? v / tot : 0;
  }
  return rms;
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
  const voice = !!conv && conv.type === "voice";
  if (!voice) { vadSustained = 0; deadMs = 0; paintLevel(false); return; }
  const now = Date.now();
  if (tapCtx && tapCtx.state !== "running") {
    ctxBadMs += VAD_MS;
    if (now - lastResume > 600) { lastResume = now; tapCtx.resume().catch(() => {}); }
    if (ctxBadMs > 5000 && now - lastRebuild > 5000) { lastRebuild = now; ctxBadMs = 0; try { tapCtx.close(); } catch (e) {} tapCtx = null; tap = null; primeAudio(); dlog("AudioContext was stuck, rebuilt"); }
  } else ctxBadMs = 0;
  const gated = micMuted === true && !pendingChip && (!talkOver || sessionGated);
  const rms = micLevel(); vadLevel = rms; vadThr = Math.max(MIN_THR, vadEcho * ECHO_MULT);
  if (gated && rms === 0) { deadMs += VAD_MS; if (deadMs > 3000 && tap && now - lastTapRebuild > 10000) { lastTapRebuild = now; dlog("mic tap silent 3 s (" + trackInfo(tap.track) + "), rebuilding"); try { tap.src.disconnect(); tap.track.stop(); } catch (e) {} tap = null; deadMs = 0; } } else deadMs = 0;
  const hot = rms > vadThr && tapBand >= MIN_BAND;
  if (gated) {
    if (hot) { vadSustained += VAD_MS; vadEcho = vadEcho * 0.998 + rms * 0.002; }
    else { vadSustained = Math.max(0, vadSustained - VAD_MS); vadEcho = vadEcho * 0.97 + rms * 0.03; }
    paintLevel(true);
    if (vadSustained >= BARGE_MS) { vadSustained = 0; bargeIn("local voice " + rms.toFixed(3) + " > " + vadThr.toFixed(3)); }
  } else {
    vadSustained = 0; paintLevel(false);
    if (hot && now < bargeUntil) bargeUntil = Math.max(bargeUntil, now + 2500); // keep the mic open while the person is still talking
  }
}
setInterval(vadTick, VAD_MS);
const trackInfo = (t) => (t ? t.readyState + (t.enabled ? "" : " DISABLED") + (t.muted ? " MUTED" : "") : "none");
window.__vad = { level: () => micLevel(), ctxState: () => (tapCtx ? tapCtx.state : "none"), thr: () => vadThr, setRms: (v) => { fakeRms = v; }, state: () => ({ barge: Date.now() < bargeUntil, micMuted, vadEcho, vadSustained, sessionGated }) };
window.__dbg = () => ({ nInterrupts, nEcho, nStops, nVadBarge, sessionGated, micMuted, ducked: ducked.size, log: dbgLines.slice(-6) });

// ---------- ?debug=1 on-screen panel ----------
if (DEBUG) {
  const p = document.createElement("div");
  p.id = "dbg"; p.style.cssText = "position:fixed;left:3px;right:3px;top:3px;z-index:99999;font:10px/1.3 ui-monospace,Menlo,monospace;background:rgba(0,0,0,.82);color:#9f9;padding:5px 6px;border-radius:6px;white-space:pre-wrap;pointer-events:none";
  document.body.appendChild(p);
  setInterval(() => {
    const now = Date.now(); let sIn = "-", sOut = "-", sMuted = "?";
    try { if (conv && conv.type === "voice") { sIn = conv.getInputVolume().toFixed(3); sOut = conv.getOutputVolume().toFixed(3); sMuted = conv.input && conv.input.isMuted ? String(conv.input.isMuted()) : "?"; } } catch (e) {}
    const els = botAudioEls(), sdkTracks = []; for (const s of openStreams) if (!tapStreams.has(s)) for (const t of s.getAudioTracks()) sdkTracks.push(trackInfo(t));
    p.textContent = [
      "v=" + ((document.querySelector("script[src^='app.js']") || {}).src || "").split("?v=")[1] + " " + (IS_IOS ? "iOS" : "non-iOS") + " duplex=" + (talkOver ? "open(headphones)" : sessionGated ? "gated" + (FORCE_DUPLEX === "gated" ? "(url)" : "(echo fallback)") : "auto"),
      "session: " + status + " / " + mode + "  botActive=" + (now - lastBotAudio < (sessionGated ? HOLD_GATED : HOLD_AUTO) ? "Y" : "n") + " settle=" + (now - burstStart < SETTLE_MS ? "Y" : "n") + " barge=" + (now < bargeUntil ? ((bargeUntil - now) / 1000).toFixed(1) + "s" : "n"),
      "mic gate: " + (micMuted === null ? "?" : micMuted ? "CLOSED" : "OPEN") + "  sdkMuted=" + sMuted + "  sdkIn=" + sIn + "  sdkOut=" + sOut,
      "SDK mic track(s): " + (sdkTracks.join(" | ") || "none"),
      "tap: ctx=" + (tapCtx ? tapCtx.state : "none") + " track=" + (tap ? trackInfo(tap.track) : "none") + " rms=" + vadLevel.toFixed(4) + " band=" + tapBand.toFixed(2) + " thr=" + vadThr.toFixed(4) + " echo=" + vadEcho.toFixed(4) + " sust=" + vadSustained + "ms dead=" + deadMs,
      "audio els=" + els.length + " muted=" + els.map((a) => (a.muted ? "Y" : "n")).join("") + " paused=" + els.map((a) => (a.paused ? "Y" : "n")).join("") + "  ducked=" + ducked.size,
      "counts: serverInterrupts=" + nInterrupts + " vadBarges=" + nVadBarge + " stopTaps=" + nStops + " echoTurns=" + nEcho,
      ...dbgLines,
    ].join("\n");
  }, 200);
}

function renderItem(it) {
  lastCard = { url: "", at: 0 };
  if (it.t === "msg") addMsg(it.role, it.text);
  else if (it.t === "card") addCard(it.url, it.title, it.kind);
  else if (it.t === "video") addVideoCard(it.url, it.title);
  else if (it.t === "doc") addSys("Earlier document: " + it.title + " (the download is not kept after a reload; ask for it again if needed)");
  else if (it.t === "attach") addMsg("user", "[Attached file: " + it.name + "]");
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
function afterSessionStart(c, pendingUser) {
  claimedElsewhere = false; needsReconnect = null; tabs.post("claim");
  let list = items;
  if (pendingUser) { const last = items[items.length - 1]; if (last && last.t === "msg" && last.role === "user" && last.text === pendingUser) list = items.slice(0, -1); }
  if (!list.some((i) => i.t === "msg" || i.t === "attach")) return;
  try { c.sendContextualUpdate(buildResumeContext(list)); } catch (e) { console.warn(e); }
}
let needsReconnect = null, suppressReconnect = false, claimedElsewhere = false, pausedByHide = false, endingForPageHide = false, userEnded = false;

const baseOptions = () => ({
  agentId: AGENT_ID,
  dynamicVariables: { client_surface: "embed" },
  clientTools,
  onMessage: ({ message, role }) => {
    if (!message) return;
    if (role === "user" && lastTyped.text === message && Date.now() - lastTyped.at < 5000) return; // typed text already shown
    if (role === "user") {
      if (looksLikeEcho(message)) { nEcho++; if (!sessionGated) { sessionGated = true; } dlog("ECHO turn ignored (" + message.slice(0, 40) + "): half-duplex for the rest of this call"); return; }
      bargeUserMsg = true; addMsg("user", message); return;
    }
    if (ducked.size && duckHold) restorePlayback("new bot turn after Stop");
    if (bargeUserMsg) { bargeUserMsg = false; bargeUntil = 0; }
    rememberAgent(message);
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
  onInterruption: () => { nInterrupts++; dlog("server interruption event"); const n = Date.now(); if (n < bargeUntil) bargeUntil = Math.max(bargeUntil, n + 4000); if (ducked.size) setTimeout(() => restorePlayback("after server interruption"), 600); },
  onStatusChange: ({ status: s }) => { status = s; if (s === "connected" && !callStart) callStart = Date.now(); setStatus(); },
  onDisconnect: () => {
    const wasVoice = !!conv && conv.type === "voice";
    const expected = suppressReconnect; suppressReconnect = false;
    if (!expected && !userEnded) { needsReconnect = { voice: wasVoice, why: pausedByHide ? "hidden" : endingForPageHide ? "pagehide" : "dropped" }; }
    userEnded = false; pausedByHide = false; endingForPageHide = false;
    try { if (tap) tap.src.disconnect(); } catch (e) {} tap = null; vadSustained = 0; document.body.classList.remove("speaking", "botsay"); restorePlayback("call ended"); firstAudioSeen = false; firstGateStart = 0; micMuted = null; lastBotAudio = 0; lastAudioAt = 0; burstStart = 0; wasSpeaking = false; bargeUntil = 0; bargeUserMsg = false; sessionGated = FORCE_DUPLEX === "gated"; callStart = 0; conv = null; mode = "idle"; status = "disconnected"; pendingChip = null; callBtn.textContent = "Start call"; callBtn.classList.remove("live"); document.body.classList.add("ended"); setStatus(); },
  onError: (m) => { addSys("Connection problem. Please try again."); console.warn(m); },
});

// The button reads "End call" only while a voice call is active; otherwise "Start call" (text chats, restored chats, ended calls).
function syncCallBtn() {
  const voice = !!conv && conv.type === "voice" && (status === "connected" || status === "connecting");
  callBtn.textContent = voice ? "End call" : "Start call";
  callBtn.classList.toggle("live", voice && status === "connected");
}
function setStatus() {
  syncCallBtn();
  if (status === "connecting") statusEl.textContent = "Connecting…";
  else if (status === "connected") statusEl.textContent = conv && conv.type === "voice" ? (mode === "speaking" ? "Speaking…" : "Listening…") : "Chat connected";
  else statusEl.textContent = started ? "Not connected. Type to continue, or tap Start call to talk." : "";
}

let nextOverrides = null;
let startPending = null;
async function startCall() {
  callBtn.disabled = true; talkBtn.disabled = true;
  showLive();
  document.body.classList.remove("ended");
  try {
    status = "connecting"; setStatus();
    let ov = nextOverrides; nextOverrides = null;
    if (!ov && hasHistory()) ov = { agent: { firstMessage: "" } }; // resuming: no second greeting
    // no spoken greeting (resumed chat): nothing to wait for, so the mic is not held
    if (ov && ov.agent && ov.agent.firstMessage === "" && !startPending) firstAudioSeen = true;
    await loadVoicePolicy(); // owner's voice policy (cached 60 s, never blocks more than 2.5 s)
    conv = await Conversation.startSession(withVoice(withLang(ov ? { ...baseOptions(), overrides: ov } : baseOptions())));
    firstGateStart = Date.now();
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
let chipMicHold = false, chipReplySpoke = false, chipHoldStart = 0;
let firstAudioSeen = false, firstGateStart = 0;
const CHIP_HOLD_MAX_MS = 30000;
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
  chipMicHold = true; chipReplySpoke = false; chipHoldStart = Date.now();
  lastBotAudio = Date.now(); syncMic();
}
chips.forEach((c) => c.addEventListener("click", () => askChip(c.textContent.trim())));
async function endCall() { if (conv) { try { await conv.endSession(); } catch (e) {} } releaseMicFully(); } // release the shared mic too, so iOS drops the recording indicator after the call
// Microphone: acquire ONE MediaStream per page load and reuse it for every call, New chat and reconnect.
// iOS Safari can ask again each time a site calls getUserMedia after its tracks were stopped, and the ElevenLabs SDK
// calls getUserMedia on every startSession (a preliminary permission stream that it then stops, plus the real input)
// and stops the tracks on endSession. So getUserMedia is wrapped: the real device is opened once, and every caller
// (the SDK, the local level meter) gets a clone of that stream's track. Stopping a clone does not stop the original.
// Between calls the original track is disabled (enabled = false) so it sends silence and the mic indicator can go off.
// The original is stopped only when the page is really going away (pagehide, not a back/forward-cache store).
const openStreams = new Set();
let sharedMic = null, sharedMicPromise = null, micWanted = true;
function sharedLive() { return !!sharedMic && sharedMic.getAudioTracks().some((t) => t.readyState === "live"); }
function setSharedEnabled(on) { if (sharedMic) for (const t of sharedMic.getAudioTracks()) { try { t.enabled = on; } catch (e) {} } }
(function trackMic() {
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) return;
  const orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    if (!c || !c.audio || c.video) { const s = await orig(c); openStreams.add(s); return s; }
    // ask for echo cancellation, noise suppression and auto gain so the assistant's own voice from the speaker is not picked up as the user
    let cc = c;
    try {
      const a = (typeof c.audio === "object") ? { ...c.audio } : {};
      a.echoCancellation = true; a.noiseSuppression = true; a.autoGainControl = true;
      cc = { ...c, audio: a };
    } catch (e) {}
    if (!sharedLive()) {
      if (!sharedMicPromise) sharedMicPromise = orig(cc).then((s) => { sharedMic = s; sharedMicPromise = null; dlog("mic opened (once per page load)"); return s; }, (e) => { sharedMicPromise = null; throw e; });
      await sharedMicPromise;
    }
    micWanted = true; setSharedEnabled(true); // a caller wants the mic again
    let out;
    try { out = new MediaStream(sharedMic.getAudioTracks().map((t) => t.clone())); }
    catch (e) { out = sharedMic; }
    openStreams.add(out);
    return out;
  };
})();
function releaseMic() {
  // keep the shared mic open for the next call; just stop the clones and disable the original
  for (const s of openStreams) { if (s === sharedMic) continue; try { s.getTracks().forEach((t) => { if (t.readyState === "live") t.stop(); }); } catch (e) {} }
  openStreams.clear();
  micWanted = false; setSharedEnabled(false);
}
function releaseMicFully() {
  releaseMic();
  if (sharedMic) { try { sharedMic.getTracks().forEach((t) => t.stop()); } catch (e) {} sharedMic = null; }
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
    needsReconnect = null; // text sessions start on the next message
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
window.addEventListener("pagehide", (e) => { if (e.persisted) return; if (conv) { endingForPageHide = true; endCall(); } releaseMicFully(); });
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
      conv = await Conversation.startSession(withLang({ ...baseOptions(), textOnly: true, overrides: { agent: { firstMessage: "" } } }));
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

// ---------- file attachments (paperclip, paste, drag and drop) ----------
// Images and PDFs: ElevenLabs native file input (the agent's model reads them). Word/text files, and images/PDFs if native upload fails or
// ?attach=local: extracted in this browser (pdf.js, mammoth, tesseract.js, lazy-loaded) and only the text is sent. This page stores nothing.
const FORCE_LOCAL = QS.get("attach") === "local";
const attachBtn = $("attach"), fileInput = $("file");
if (fileInput) fileInput.accept = ACCEPT;
async function ensureSession() {
  if (conv) return true;
  try { status = "connecting"; setStatus(); conv = await Conversation.startSession(withLang({ ...baseOptions(), textOnly: true, overrides: { agent: { firstMessage: "" } } })); afterSessionStart(conv, null); return true; }
  catch (e) { conv = null; status = "disconnected"; setStatus(); addSys("Could not connect. Please try again."); console.warn(e); return false; }
}
function addAttachCard(file, kind) {
  const d = document.createElement("div"); d.className = "msg user attach";
  let thumb = ""; if (kind === "image") { try { thumb = '<img class="athumb" alt="" src="' + URL.createObjectURL(file) + '">'; } catch (e) {} }
  const ext = kind === "image" ? "IMG" : ((file.name || "").split(".").pop() || "FILE").toUpperCase().slice(0, 4);
  d.innerHTML = thumb + '<div class="arow"><span class="aext">' + esc(ext) + '</span><div class="at"><b>' + esc(String(file.name || "file").slice(0, 80)) + '</b><small class="ast"></small></div></div>';
  logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight; document.body.classList.add("has-msgs");
  transcript.push({ role: "user", text: "[Attached file: " + (file.name || "file") + "]", at: Date.now() });
  logItem({ t: "attach", name: String(file.name || "file").slice(0, 80), kind });
  const st = d.querySelector(".ast");
  const set = (s) => { st.textContent = s; logEl.scrollTop = logEl.scrollHeight; };
  return { status: (s) => { d.classList.remove("failed"); set(s); }, fail: (s) => { d.classList.add("failed"); set(s); } };
}
let attaching = Promise.resolve();
function attachFiles(list) {
  const files = Array.from(list || []).slice(0, 3);
  for (const f of files) attaching = attaching.then(() => attachOne(f)).catch((e) => console.warn(e));
}
async function attachOne(file) {
  const kind = classify(file);
  showLive();
  const card = addAttachCard(file, kind);
  if (!kind) return card.fail("This file type isn't supported. Try a PDF, Word (.docx), text file or an image.");
  if (file.size > MAX_BYTES) return card.fail("That file is over 10 MB, so it wasn't sent.");
  if (!(await ensureSession())) return card.fail("Couldn't connect, so it wasn't sent.");
  const question = textEl.value.trim(); textEl.value = "";
  const sent = (msg) => { lastTyped = { text: msg, at: Date.now() }; if (question) addMsg("user", question); };
  if ((kind === "image" || kind === "pdf") && !FORCE_LOCAL) {
    try {
      card.status("Uploading…");
      const f = kind === "image" ? await downscaleImage(file) : file;
      const { fileId } = await conv.uploadFile(f);
      const msg = framedNative(file.name, question);
      sent(msg); conv.sendMultimodalMessage({ text: msg, fileIds: [fileId] });
      return card.status("Sent to the assistant");
    } catch (e) { console.warn("native upload failed, reading it here instead", e); card.status("Reading the file here…"); }
  }
  try {
    card.status("Reading file…");
    const { text, truncated } = await extractText(file, kind, (s) => card.status(s));
    if (!text.trim()) return card.fail("I couldn't find any text in that file.");
    if (looksLikeStudentRecords(text) && !window.confirm("This file looks like it may contain student records or ID numbers. Please don't share student information. Send it anyway?")) return card.fail("Not sent: it looked like student records.");
    const msg = framedText(file.name, text, truncated, question);
    sent(msg); conv.sendUserMessage(msg);
    card.status("Sent " + text.length.toLocaleString("en-US") + " characters" + (truncated ? " (shortened)" : ""));
  } catch (e) { console.warn(e); card.fail("Sorry, I couldn't read that file. Try another format, or paste the text."); }
}
if (attachBtn && fileInput) {
  attachBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => { attachFiles(fileInput.files); fileInput.value = ""; });
}
document.addEventListener("paste", (e) => { const fs = e.clipboardData && e.clipboardData.files; if (fs && fs.length) { e.preventDefault(); attachFiles(fs); } });
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
document.addEventListener("dragenter", (e) => { if (hasFiles(e)) { dragDepth++; document.body.classList.add("dragging"); } });
document.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener("dragleave", (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); } });
document.addEventListener("drop", (e) => { if (hasFiles(e)) { e.preventDefault(); dragDepth = 0; document.body.classList.remove("dragging"); attachFiles(e.dataTransfer.files); } });
window.__attach = { attachFiles, FORCE_LOCAL };

const newBtn = document.getElementById("newchat");
// New chat clears immediately (no confirm dialog); a small Undo toast offers the cleared chat back for 8 s.
if (newBtn) newBtn.addEventListener("click", () => { const snap = items.length ? { items: items.map((i) => ({ ...i })), transcript: transcript.map((m) => ({ ...m })) } : null; Promise.resolve(newChat()).then(() => { if (snap) showUndo(snap); }); });
let undoEl = null, undoTimer = 0, snapRef = null;
function showUndo(snap) {
  if (!undoEl) {
    undoEl = document.createElement("div"); undoEl.id = "undotoast"; undoEl.setAttribute("role", "status");
    undoEl.innerHTML = "<span>Chat cleared</span><button type=\"button\">Undo</button>";
    undoEl.querySelector("button").addEventListener("click", () => { const s = snapRef; hideUndo(); undoClear(s); });
    document.body.appendChild(undoEl);
  }
  snapRef = snap;
  undoEl.classList.add("on");
  clearTimeout(undoTimer); undoTimer = setTimeout(hideUndo, 8000);
}
function hideUndo() { clearTimeout(undoTimer); if (undoEl) undoEl.classList.remove("on"); snapRef = null; }
function undoClear(snap) {
  if (!snap || items.length) return;
  restoring = true;
  for (const it of snap.items) { items.push(it); seenIds.add(it.id); renderItem(it); }
  restoring = false;
  transcript.length = 0; for (const m of snap.transcript) transcript.push(m);
  store.save(items);
  showLive();
  document.body.classList.add("has-msgs");
  try { if (typeof scrollLog === "function") scrollLog(); else logEl.scrollTop = logEl.scrollHeight; } catch (e) { logEl.scrollTop = logEl.scrollHeight; }
  setStatus();
}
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

// ---------- language picker: applies to the next session; mid-chat it restarts the session (earlier messages are handed over as context) ----------
mountLangPicker($("langhost"), async (v) => {
  if (!conv) return;
  const wasVoice = conv.type === "voice";
  suppressReconnect = true; // expected disconnect, not a dropped connection
  try { await conv.endSession(); } catch (e) {}
  for (let i = 0; i < 40 && conv; i++) await new Promise((r) => setTimeout(r, 50));
  addSys("Language: " + langLabel(v) + (v === "auto" ? " (the assistant follows the language you use)" : ""));
  if (wasVoice) { const ok = await startCall(); if (!ok) addSys("Voice could not restart. Tap Start call to continue."); } // text sessions start on the next message
});
// ---------- voice picker (owner's voice policy decides which voices show; hidden when locked). Mid-call it restarts the call with context ----------
mountVoicePicker($("langhost"), { agentId: AGENT_ID, agentVoice: "0fu7zwZRqi3Jt3n5a7ua", defaultLabel: "Charles (default)" }, async (v) => {
  if (!conv || conv.type !== "voice") { addSys("Voice: " + voiceLabel(v) + " (used when you talk to the assistant)"); return; }
  suppressReconnect = true; // expected disconnect, not a dropped connection
  try { await conv.endSession(); } catch (e) {}
  for (let i = 0; i < 40 && conv; i++) await new Promise((r) => setTimeout(r, 50));
  addSys("Voice: " + voiceLabel(v));
  const ok = await startCall(); if (!ok) addSys("Voice could not restart. Tap Start call to continue.");
});
window.__ftc = { items: () => items, store, tabs, newChat, restoreChat, maybeResume, pauseForHide, get needsReconnect() { return needsReconnect; }, createDocument, createDocumentTool, generateImageTool, shareLink, stripAddresses, addCard, shareLink, renderMarkdown, safeHref, get conv() { return conv; }, get mode() { return mode; }, get status() { return status; }, get level() { return level; } };

// Stale-cache guard: if an old cached index.html (with the old floating Stop pill) is paired with this script,
// move the button into the top control row and drop the old floating styles. Also unregister any service worker (none is used).
(function staleHtmlGuard() {
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  } catch (e) {}
  const sb = document.getElementById("stopbtn"), dup = document.getElementById("duplex");
  if (!sb || !dup || sb.parentElement === dup) return;
  const hp = document.getElementById("hp");
  if (hp && hp.nextSibling) dup.insertBefore(sb, hp.nextSibling); else dup.appendChild(sb);
  sb.removeAttribute("style");
  sb.textContent = "Stop";
  sb.setAttribute("aria-label", "Stop the assistant talking");
  sb.style.cssText = "position:static;transform:none;left:auto;bottom:auto;align-items:center;justify-content:center;min-width:76px;min-height:44px;padding:0 16px;background:#c62828;color:#fff;font-weight:700;font-size:15px;border-radius:22px;border:0";
  const sync = () => { sb.style.display = document.body.classList.contains("botsay") && document.body.classList.contains("live") ? "inline-flex" : "none"; };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  sync();
})();
