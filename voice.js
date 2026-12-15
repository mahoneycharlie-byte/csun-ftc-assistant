// Assistant voice picker + the business owner's voice policy (set in the Conviviate customer portal).
// The policy is read at chat start from a public, read-only lookup that returns only {default voice, policy, shortlist}:
//   open = every voice below · shortlist = the owner's shortlist + the default · locked = default only, picker hidden.
// If the lookup fails, today's behavior stays (the agent's own voice, full picker). A remembered voice the owner no
// longer allows is ignored. A picked voice is sent as overrides.tts.voiceId (the agent's own voice needs no override).
const POLICY_URL = "https://myuwdrmcxajodvrpwomc.supabase.co/rest/v1/rpc/public_voice_policy";
const POLICY_KEY = "sb_publishable_XUjMAau-xaVI8Pauy-maEg_sWiVFmnC"; // Supabase publishable (browser) key: it can only call public, read-only functions like this one
const PREMADE = [
  { id: "cgSgspJ2msm6clMCkdW9", name: "Jessica", desc: "bright, warm" }, { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", desc: "calm, reassuring" },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", desc: "clear, British" }, { id: "XrExE9yKIg1WjnnlVkGX", name: "Matilda", desc: "upbeat, professional" },
  { id: "cjVigY5qzO86Huf0OWal", name: "Eric", desc: "smooth, trustworthy" }, { id: "nPczCjzI2devNBz1zQrb", name: "Brian", desc: "deep, comforting" },
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George", desc: "warm, British" },
];
const okId = (id) => typeof id === "string" && /^[A-Za-z0-9]{10,40}$/.test(id);
let agentId = "", agentVoice = "", base = [], voices = [], defVoice = "", current = "", policy = null, policyAt = 0, inflight = null, sel = null, wrap = null;
const key = () => "ftc.voice." + agentId;
const saved = () => { try { return localStorage.getItem(key()); } catch (e) { return null; } };
export const voiceLabel = (id) => (voices.find((v) => v.id === id) || base.find((v) => v.id === id) || { name: "Default" }).name;
export const currentVoice = () => current;
function draw() {
  if (!sel) return;
  sel.replaceChildren(...voices.map((v) => { const o = document.createElement("option"); o.value = v.id; o.textContent = v.name; if (v.desc) o.title = v.desc; return o; }));
  sel.value = current;
  if (wrap) wrap.style.display = voices.length < 2 ? "none" : "";
}
function apply(p) {
  if (!p || !okId(p.default_voice_id) || !["open", "shortlist", "locked"].includes(p.policy)) return;
  policy = p; defVoice = p.default_voice_id;
  const known = (id, fb) => base.find((v) => v.id === id) || fb;
  const def = known(defVoice, { id: defVoice, name: String(p.default_voice_name || "Default").split(" - ")[0], desc: "" });
  if (p.policy === "locked") voices = [def];
  else if (p.policy === "shortlist") voices = [def, ...(Array.isArray(p.shortlist) ? p.shortlist : []).filter((v) => v && okId(v.id) && v.id !== defVoice).map((v) => known(v.id, { id: v.id, name: String(v.name || "Voice"), desc: String(v.desc || "") }))];
  else voices = base.some((v) => v.id === defVoice) ? base.slice() : [def, ...base];
  const s = saved(); current = voices.some((v) => v.id === s) ? s : defVoice;
  draw();
}
// Fetches the owner's policy (cached 60 s; never waits more than 2.5 s). Call before starting a session.
export function loadVoicePolicy() {
  if (policy && Date.now() - policyAt < 60e3) return Promise.resolve();
  if (inflight) return inflight;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 2500);
  inflight = fetch(POLICY_URL + "?p_agent=" + encodeURIComponent(agentId), { headers: { apikey: POLICY_KEY, Accept: "application/json" }, signal: ctl.signal, cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).then((rows) => { const p = Array.isArray(rows) ? rows[0] : null; if (p) { apply(p); policyAt = Date.now(); } })
    .catch(() => {}).finally(() => { clearTimeout(t); inflight = null; });
  return inflight;
}
// Adds overrides.tts.voiceId to Conversation.startSession options when a non-default voice is in use.
export function withVoice(opts) {
  if (!current || current === agentVoice) return opts;
  return { ...opts, overrides: { ...(opts.overrides || {}), tts: { ...((opts.overrides || {}).tts || {}), voiceId: current } } };
}
export function mountVoicePicker(host, cfg, onChange) {
  agentId = cfg.agentId; agentVoice = cfg.agentVoice;
  base = [{ id: agentVoice, name: cfg.defaultLabel || "Default", desc: "" }, ...PREMADE.filter((v) => v.id !== agentVoice)];
  voices = base.slice(); defVoice = agentVoice;
  const s = saved(); current = voices.some((v) => v.id === s) ? s : agentVoice;
  if (host) {
    host.style.gap = "8px"; host.style.flexWrap = "wrap";
    wrap = document.createElement("label"); wrap.className = "langpick";
    const icon = document.createElement("span"); icon.setAttribute("aria-hidden", "true"); icon.textContent = "\u{1F5E3}\u{FE0F}";
    sel = document.createElement("select"); sel.setAttribute("aria-label", "Assistant voice");
    sel.addEventListener("change", () => { current = sel.value; try { localStorage.setItem(key(), current); } catch (e) {} onChange && onChange(current); });
    wrap.append(icon, sel); host.appendChild(wrap); draw();
  }
  loadVoicePolicy();
}
