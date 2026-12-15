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

// System notices shown when the visitor switches language or voice, written in the selected language (English for Auto-detect).
const NOTICE = {
  en: { lang: "Language", auto: "Auto-detect", follows: "the assistant follows the language you use", voice: "Voice", later: "used when you talk to the assistant" },
  es: { lang: "Idioma", auto: "Detección automática", follows: "el asistente sigue el idioma que uses", voice: "Voz", later: "se usa cuando hables con el asistente" },
  zh: { lang: "语言", auto: "自动检测", follows: "助手会跟随你使用的语言", voice: "语音", later: "与助手语音对话时使用" },
  ko: { lang: "언어", auto: "자동 감지", follows: "어시스턴트가 사용하시는 언어를 따릅니다", voice: "음성", later: "어시스턴트와 음성으로 대화할 때 사용됩니다" },
  fil: { lang: "Wika", auto: "Awtomatikong pagtukoy", follows: "susundan ng assistant ang wikang ginagamit mo", voice: "Boses", later: "ginagamit kapag kinakausap mo ang assistant" },
  vi: { lang: "Ngôn ngữ", auto: "Tự động nhận diện", follows: "trợ lý sẽ theo ngôn ngữ bạn dùng", voice: "Giọng nói", later: "dùng khi bạn nói chuyện với trợ lý" },
  hy: { lang: "Լեզու", auto: "Ինքնաշխատ հայտնաբերում", follows: "օգնականը հետևում է ձեր օգտագործած լեզվին", voice: "Ձայն", later: "օգտագործվում է, երբ խոսում եք օգնականի հետ" },
  ja: { lang: "言語", auto: "自動検出", follows: "アシスタントはお使いの言語に合わせます", voice: "音声", later: "アシスタントと音声で話すときに使われます" },
  fr: { lang: "Langue", auto: "Détection automatique", follows: "l'assistant suit la langue que vous utilisez", voice: "Voix", later: "utilisée quand vous parlez à l'assistant" },
  ru: { lang: "Язык", auto: "Автоопределение", follows: "ассистент следует языку, который вы используете", voice: "Голос", later: "используется, когда вы говорите с ассистентом" },
  fa: { lang: "زبان", auto: "تشخیص خودکار", follows: "دستیار از زبانی که استفاده می‌کنید پیروی می‌کند", voice: "صدا", later: "هنگام گفتگو با دستیار استفاده می‌شود" },
  ar: { lang: "اللغة", auto: "الكشف التلقائي", follows: "يتبع المساعد اللغة التي تستخدمها", voice: "الصوت", later: "يُستخدم عند التحدث مع المساعد" },
};
const noticeLang = () => { const l = getLang(); return NOTICE[l] ? l : "en"; };
const COLON = { zh: "：", ja: "：" };
// Language switch notice. v is the newly picked language; "auto" is announced in English.
export function languageNotice(v) {
  const l = v === "auto" ? "en" : noticeLang();
  const t = NOTICE[l];
  const c = COLON[l] || ": ";
  if (v === "auto") return t.lang + c + t.auto + " (" + t.follows + ")";
  return t.lang + c + langLabel(v);
}
// Voice switch notice, in the language currently selected (English for Auto-detect). later = the voice applies from the next voice call.
export function voiceNotice(name, later) {
  const l = noticeLang();
  const t = NOTICE[l];
  const c = COLON[l] || ": ";
  return t.voice + c + name + (later ? " (" + t.later + ")" : "");
}
