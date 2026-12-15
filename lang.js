// Language picker for the voice/chat assistant. Compact <select> showing each language in its own script, plus
// "Auto-detect" (no override: the agent follows the language the visitor uses). The choice is remembered on this device.
// A picked language is sent as overrides.agent.language when a session starts, which also selects that language's
// translated greeting. Changing it mid-chat restarts the session and hands the earlier messages over as context.
export const LANGS = [
  { code: "en", native: "English", name: "English" }, { code: "es", native: "Español", name: "Spanish" }, { code: "zh", native: "中文", name: "Chinese" }, { code: "ko", native: "한국어", name: "Korean" },
  { code: "fil", native: "Filipino", name: "Filipino" }, { code: "vi", native: "Tiếng Việt", name: "Vietnamese" }, { code: "hy", native: "Հայերեն", name: "Armenian" }, { code: "ja", native: "日本語", name: "Japanese" },
  { code: "fr", native: "Français", name: "French" }, { code: "ru", native: "Русский", name: "Russian" }, { code: "fa", native: "فارسی", name: "Persian" }, { code: "ar", native: "العربية", name: "Arabic" },
];
const KEY = "ftc.lang";
export const getLang = () => { try { const v = localStorage.getItem(KEY); return LANGS.some((l) => l.code === v) ? v : "auto"; } catch (e) { return "auto"; } };
export const setLang = (v) => { try { if (v === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch (e) {} };
export const langLabel = (v) => (LANGS.find((l) => l.code === v) || { native: "Auto-detect" }).native;
// Adds overrides.agent.language to the options of Conversation.startSession (nothing is added for Auto-detect).
export function withLang(opts) {
  const l = getLang();
  if (l === "auto") return opts;
  // ui_language feeds the agent's spoken filler ("one moment") so it is in the picked language even before the visitor speaks.
  const name = (LANGS.find((x) => x.code === l) || {}).name;
  return { ...opts, dynamicVariables: { ...(opts.dynamicVariables || {}), ui_language: name }, overrides: { ...(opts.overrides || {}), agent: { ...((opts.overrides || {}).agent || {}), language: l } } };
}
export function mountLangPicker(host, onChange) {
  if (!host) return;
  const label = document.createElement("label"); label.className = "langpick";
  const globe = document.createElement("span"); globe.setAttribute("aria-hidden", "true"); globe.textContent = "\u{1F310}";
  const sel = document.createElement("select"); sel.setAttribute("aria-label", "Language");
  const add = (value, text, code) => { const o = document.createElement("option"); o.value = value; o.textContent = text; if (code) o.lang = code; sel.appendChild(o); };
  add("auto", "Auto-detect");
  for (const l of LANGS) add(l.code, l.native, l.code);
  sel.value = getLang();
  sel.addEventListener("change", () => { setLang(sel.value); onChange && onChange(sel.value); });
  label.append(globe, sel); host.appendChild(label);
}
