// CSUN FTC assistant embed page. No build step, no secrets: the agent is public.
import { Conversation } from "https://esm.sh/@elevenlabs/client@1.42.0";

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
function safeHref(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol === "mailto:") return u.href;
    const host = u.hostname.toLowerCase();
    // CSUN links only: the listed hosts plus any public *.csun.edu subdomain (search results can come from library, catalog, etc.)
    if (u.protocol === "https:" && (ALLOWED_HOSTS.includes(host) || host.endsWith(".csun.edu"))) return u.href;
  } catch (e) {}
  return null;
}
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Minimal markdown: [text](url) for allowed links only, **bold**, line breaks. Everything else is escaped text.
export function renderMarkdown(src) {
  const parts = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0, m;
  while ((m = re.exec(src))) {
    parts.push(inline(src.slice(last, m.index)));
    const href = safeHref(m[2]);
    parts.push(href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(m[1]) + "</a>" : esc(m[1]));
    last = re.lastIndex;
  }
  parts.push(inline(src.slice(last)));
  return parts.join("").replace(/\n/g, "<br>");
}
function inline(s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>"); }

// ---------- transcript ----------
function addMsg(role, text) {
  const d = document.createElement("div");
  d.className = "msg " + (role === "user" ? "user" : "agent");
  d.innerHTML = renderMarkdown(text);
  logEl.appendChild(d);
  logEl.scrollTop = logEl.scrollHeight;
  return d;
}
function addSys(text) {
  const d = document.createElement("div");
  d.className = "sys"; d.textContent = text; logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
}

// ---------- open_url client tool (allow-listed, https only) ----------
function openUrl(params) {
  const href = params && safeHref(String(params.url || ""));
  if (!href || href.startsWith("mailto:")) return "That link is not on the allowed CSUN list, so it was not opened.";
  const w = window.open(href, "_blank", "noopener,noreferrer");
  if (!w) return "The browser blocked the new tab. Tell the user to tap the link in the chat.";
  return "Opened " + href;
}
const clientTools = { open_url: openUrl };

// ---------- conversation ----------
let conv = null, mode = "idle", status = "disconnected", lastTyped = { text: "", at: 0 };

const baseOptions = () => ({
  agentId: AGENT_ID,
  dynamicVariables: { client_surface: "embed" },
  clientTools,
  onMessage: ({ message, role }) => {
    if (!message) return;
    if (role === "user" && lastTyped.text === message && Date.now() - lastTyped.at < 5000) return; // typed text already shown
    addMsg(role === "user" ? "user" : "agent", message);
  },
  onModeChange: ({ mode: m }) => {
    mode = m; setStatus();
    if (pendingChip) {
      if (m === "speaking") sawSpeaking = true;
      // sending happens in quietWatch() once the agent has been silent for a while
    }
  },
  onStatusChange: ({ status: s }) => { status = s; setStatus(); },
  onDisconnect: () => { conv = null; mode = "idle"; status = "disconnected"; pendingChip = null; callBtn.textContent = "Start call"; callBtn.classList.remove("live"); document.body.classList.add("ended"); setStatus(); },
  onError: (m) => { addSys("Connection problem. Please try again."); console.warn(m); },
});

function setStatus() {
  if (status === "connecting") statusEl.textContent = "Connecting…";
  else if (status === "connected") statusEl.textContent = conv && conv.type === "voice" ? (mode === "speaking" ? "Speaking…" : "Listening…") : "Chat connected";
  else statusEl.textContent = started ? "Call ended. Tap Start call to talk again, or type below." : "";
}

async function startCall() {
  callBtn.disabled = true; talkBtn.disabled = true;
  showLive();
  document.body.classList.remove("ended");
  try {
    status = "connecting"; setStatus();
    conv = await Conversation.startSession(baseOptions());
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
  try { conv.setMicMuted && conv.setMicMuted(false); } catch (e) {}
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
  pendingChip = q; sawSpeaking = false;
  const ok = await startCall();
  if (ok && pendingChip) quietWatch();
  // keep the mic muted until the greeting ends, so room noise can't cut off the greeting before the chip question is sent
  if (ok && conv && conv.setMicMuted) { try { conv.setMicMuted(true); } catch (e) {} }
  if (ok && pendingChip) chipTimer = setTimeout(function fallback() { // safety net if no mode signals arrive; never send while the agent is talking
    if (mode === "speaking") chipTimer = setTimeout(fallback, 1500); else sendPendingChip();
  }, 25000);
}
chips.forEach((c) => c.addEventListener("click", () => askChip(c.textContent.trim())));
async function endCall() { if (conv) { try { await conv.endSession(); } catch (e) {} } }
callBtn.addEventListener("click", () => { if (conv) endCall(); else { document.body.classList.remove("ended"); startCall(); } });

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
      conv = await Conversation.startSession({ ...baseOptions(), textOnly: true });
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

window.__ftc = { renderMarkdown, safeHref, get conv() { return conv; }, get mode() { return mode; }, get status() { return status; }, get level() { return level; } };
