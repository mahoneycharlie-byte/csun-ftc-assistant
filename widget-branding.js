/* Widget branding loader (logo + chat theme) for embedded chat widgets and demo pages.
 *
 * Usage (classic script, no build step):
 *   <script src="/assets/widget-branding.js" defer></script>
 *   WidgetBranding.load({ agentId, supabaseUrl, publishableKey }).then((b) => WidgetBranding.applyTo(rootEl, b));
 *
 * - Reads ONLY the public RPC public_agent_branding(p_agent) with the Supabase publishable (browser) key.
 * - 60 s cache (memory + sessionStorage), 2.5 s timeout, and any failure falls back to today's default look.
 * - Every value is re-validated here (hex colors, whitelisted enums, strict logo path) before it touches the page.
 * - Rules mirror portal/src/widget-theme.ts and app_private.clean_widget_theme; tests/agent-branding.test.ts checks parity.
 */
(function (root) {
  "use strict";
  var PRESETS = {
    brand: { light: ["#0b1220", "#ffffff", "#0f172a"], dark: ["#38e1c1", "#0b1220", "#ffffff"] },
    classic: { light: ["#2b6cff", "#ffffff", "#0b1220"], dark: ["#5b8cff", "#0b1220", "#e8eefc"] },
    midnight: { light: ["#4f46e5", "#f7f7fb", "#1e1b3a"], dark: ["#818cf8", "#121027", "#ecebff"] },
    forest: { light: ["#1f7a4d", "#f6faf7", "#10241a"], dark: ["#4ade80", "#0f1f17", "#e3f5ea"] },
    sunset: { light: ["#c2410c", "#fffaf5", "#2a1608"], dark: ["#fb923c", "#1f140c", "#fdebdc"] },
    slate: { light: ["#334155", "#ffffff", "#0f172a"], dark: ["#94a3b8", "#0f172a", "#e2e8f0"] },
    rose: { light: ["#be185d", "#fff7fa", "#2b0a19"], dark: ["#f472b6", "#22101a", "#fde7f1"] }
  };
  var FONTS = {
    system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    sans: "'Helvetica Neue', Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', system-ui, sans-serif"
  };
  var SIZES = { s: 13, m: 15, l: 17 }, RADII = { sharp: 2, soft: 10, round: 20 }, BUBBLES = { rounded: 16, square: 3 };
  var DEFAULT = { v: 1, preset: "brand", mode: "dark", primary: "#38e1c1", background: "#0b1220", text: "#ffffff", font: "system", size: "m", radius: "soft", bubble: "rounded" };
  var HEX = /^#[0-9a-fA-F]{6}$/;
  var LOGO_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/logo-[0-9a-f]{16,40}\.(png|jpg|webp)$/;
  var AGENT = /^agent_[A-Za-z0-9]{10,60}$/;
  var TTL = 60e3, TIMEOUT = 2500;

  function pick(v, allowed, fb) { return typeof v === "string" && allowed.indexOf(v) >= 0 ? v : fb; }
  function color(v, fb) { return typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fb; }
  function sanitizeTheme(raw) {
    var r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}, d = DEFAULT;
    var out = {
      v: 1,
      preset: pick(r.preset, ["brand", "classic", "midnight", "forest", "sunset", "slate", "rose", "custom"], d.preset),
      mode: pick(r.mode, ["light", "dark"], d.mode),
      primary: color(r.primary, d.primary), background: color(r.background, d.background), text: color(r.text, d.text),
      font: pick(r.font, ["system", "sans", "serif", "rounded"], d.font),
      size: pick(r.size, ["s", "m", "l"], d.size),
      radius: pick(r.radius, ["sharp", "soft", "round"], d.radius),
      bubble: pick(r.bubble, ["rounded", "square"], d.bubble)
    };
    var cv = PRESETS.brand[out.mode];
    if (out.preset === "custom" && out.primary === cv[0] && out.background === cv[1] && out.text === cv[2]) out.preset = "brand";
    return out;
  }
  function lum(hex) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) { var x = lum(a), y = lum(b), hi = Math.max(x, y), lo = Math.min(x, y); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; }
  function onColor(fill) { return contrast(fill, "#ffffff") >= contrast(fill, "#000000") ? "#ffffff" : "#000000"; }
  function mix(a, b, w) {
    return "#" + [1, 3, 5].map(function (i) { var x = parseInt(a.slice(i, i + 2), 16), y = parseInt(b.slice(i, i + 2), 16); var s = Math.round(x * (1 - w) + y * w).toString(16); return s.length < 2 ? "0" + s : s; }).join("");
  }
  function themeVars(t) {
    var s = sanitizeTheme(t), dark = s.mode === "dark";
    return {
      "--cvw-primary": s.primary, "--cvw-on-primary": onColor(s.primary), "--cvw-bg": s.background, "--cvw-text": s.text,
      "--cvw-muted": mix(s.text, s.background, 0.4),
      "--cvw-surface": mix(s.background, s.text, dark ? 0.1 : 0.05),
      "--cvw-border": mix(s.background, s.text, dark ? 0.22 : 0.14),
      "--cvw-bot-bg": mix(s.background, s.text, dark ? 0.14 : 0.07),
      "--cvw-font": FONTS[s.font], "--cvw-size": SIZES[s.size] + "px", "--cvw-radius": RADII[s.radius] + "px",
      "--cvw-bubble": BUBBLES[s.bubble] + "px", "--cvw-scheme": s.mode
    };
  }
  function logoUrl(supabaseUrl, path) {
    if (typeof path !== "string" || !LOGO_PATH.test(path)) return null;
    var u; try { u = new URL(supabaseUrl); } catch (e) { return null; }
    if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return null;
    return u.origin + "/storage/v1/object/public/agent-logos/" + path;
  }

  var mem = {}, inflight = {};
  function cacheGet(k) {
    var hit = mem[k];
    if (!hit) { try { hit = JSON.parse(sessionStorage.getItem("cvw-brand:" + k) || "null"); } catch (e) { hit = null; } }
    return hit && Date.now() - hit.at < TTL ? hit.value : null;
  }
  function cacheSet(k, value) { var hit = { at: Date.now(), value: value }; mem[k] = hit; try { sessionStorage.setItem("cvw-brand:" + k, JSON.stringify(hit)); } catch (e) {} }

  /** Resolves to { theme, logoUrl, fromServer }. Never rejects. */
  function load(opts) {
    opts = opts || {};
    var fallback = { theme: sanitizeTheme(null), logoUrl: null, fromServer: false };
    var agentId = opts.agentId, base = opts.supabaseUrl, key = opts.publishableKey;
    if (!AGENT.test(agentId || "") || !base || !key || typeof fetch !== "function") return Promise.resolve(fallback);
    var cached = cacheGet(agentId); if (cached) return Promise.resolve(cached);
    if (inflight[agentId]) return inflight[agentId];
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, opts.timeoutMs || TIMEOUT);
    var origin; try { origin = new URL(base).origin; } catch (e) { return Promise.resolve(fallback); }
    inflight[agentId] = fetch(origin + "/rest/v1/rpc/public_agent_branding?p_agent=" + encodeURIComponent(agentId), {
      headers: { apikey: key, Accept: "application/json" }, signal: ctl ? ctl.signal : undefined, cache: "no-store", credentials: "omit"
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (rows) {
      var row = Array.isArray(rows) ? rows[0] : null;
      if (!row) { cacheSet(agentId, fallback); return fallback; }
      var out = { theme: sanitizeTheme(row.theme), logoUrl: logoUrl(origin, row.logo_path), fromServer: true };
      cacheSet(agentId, out); return out;
    }).catch(function () { return fallback; }).then(function (v) { clearTimeout(timer); delete inflight[agentId]; return v; });
    return inflight[agentId];
  }

  /** Puts the theme on el (CSS variables + data-cvw-mode) and fills any <img data-cvw-logo> inside it. */
  function applyTo(el, branding) {
    if (!el || !el.style) return;
    var b = branding || {}, vars = themeVars(b.theme);
    for (var k in vars) if (Object.prototype.hasOwnProperty.call(vars, k)) el.style.setProperty(k, vars[k]);
    el.setAttribute("data-cvw-mode", sanitizeTheme(b.theme).mode);
    var imgs = el.querySelectorAll ? el.querySelectorAll("img[data-cvw-logo]") : [];
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (b.logoUrl) { img.referrerPolicy = "no-referrer"; img.src = b.logoUrl; img.hidden = false; img.onerror = function () { this.hidden = true; }; }
      else { img.removeAttribute("src"); img.hidden = true; }
    }
  }

  root.WidgetBranding = { load: load, applyTo: applyTo, sanitizeTheme: sanitizeTheme, themeVars: themeVars, contrast: contrast, logoUrl: logoUrl, DEFAULT: DEFAULT, PRESETS: PRESETS };
})(typeof window !== "undefined" ? window : globalThis);
