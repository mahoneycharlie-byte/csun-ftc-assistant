// Extra client tools for the Tesla demo embed: create_document (PDF/Word/Markdown, built in the browser),
// generate_image (free keyless Pollinations endpoint, rate-limited), and inline video players (YouTube / Vimeo / Guidde).
// Loaded by app.js; everything runs in the page, with no server and no keys.

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- video ----------
export function parseVideo(raw) {
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase().replace(/^www\./, "");
    if (h === "youtu.be") return { kind: "youtube", id: u.pathname.slice(1).split("/")[0], start: parseInt(u.searchParams.get("t") || "0", 10) || 0 };
    if (h === "youtube.com" || h === "m.youtube.com" || h === "youtube-nocookie.com") {
      let id = u.searchParams.get("v");
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{6,})/);
      if (!id && m) id = m[1];
      if (id && /^[\w-]{6,}$/.test(id)) return { kind: "youtube", id, start: parseInt((u.searchParams.get("t") || u.searchParams.get("start") || "0").replace(/s$/, ""), 10) || 0 };
    }
    if (h === "vimeo.com" || h === "player.vimeo.com") {
      const m = u.pathname.match(/(\d{5,})/);
      if (m) return { kind: "vimeo", id: m[1], start: 0 };
    }
    if (h === "embed.app.guidde.com" && /^\/playbooks\/[\w-]+/.test(u.pathname)) return { kind: "guidde", id: u.pathname.split("/").pop(), start: 0, src: u.href };
  } catch (e) {}
  return null;
}
async function timedJson(url, ms) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { signal: ac.signal }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; } finally { clearTimeout(t); }
}
// Validates the video (oEmbed, no key) and returns { title, thumb, watchUrl } or null when it is private/removed.
export async function resolveVideo(v, rawUrl) {
  if (v.kind === "youtube") {
    const watch = "https://www.youtube.com/watch?v=" + v.id + (v.start ? "&t=" + v.start + "s" : "");
    const j = await timedJson("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + v.id), 4500);
    if (!j) return null;
    return { title: j.title, author: j.author_name, thumb: "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg", watchUrl: watch };
  }
  if (v.kind === "vimeo") {
    const j = await timedJson("https://vimeo.com/api/oembed.json?url=" + encodeURIComponent("https://vimeo.com/" + v.id), 4500);
    if (!j) return null;
    return { title: j.title, author: j.author_name, thumb: j.thumbnail_url, watchUrl: "https://vimeo.com/" + v.id };
  }
  return { title: "", thumb: "", watchUrl: v.src || rawUrl };
}
export function videoCardHtml(v, info, title) {
  const label = esc(String(title || info.title || "Video").slice(0, 100));
  const thumbStyle = info.thumb ? ' style="background-image:url(\'' + esc(info.thumb) + '\')"' : "";
  const site = v.kind === "youtube" ? "YouTube" : v.kind === "vimeo" ? "Vimeo" : "Guidde";
  return '<div class="video" data-kind="' + v.kind + '" data-id="' + esc(v.id) + '" data-start="' + (v.start || 0) + '" data-src="' + esc(v.src || "") + '">' +
    '<button type="button" class="vplay" aria-label="Play video: ' + label + '"' + thumbStyle + '><span class="tri"></span></button>' +
    '<div class="vmeta"><span class="vt">' + label + '</span><a class="vopen" href="' + esc(info.watchUrl) + '" target="_blank" rel="noopener noreferrer">Open on ' + site + " &#8599;</a></div></div>";
}
export function wireVideo(root) {
  root.querySelectorAll(".video .vplay").forEach((btn) => {
    btn.addEventListener("click", () => {
      const box = btn.closest(".video"), kind = box.dataset.kind, id = box.dataset.id, start = box.dataset.start;
      let src;
      if (kind === "youtube") src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) + "?autoplay=1&rel=0&playsinline=1" + (start && start !== "0" ? "&start=" + start : "");
      else if (kind === "vimeo") src = "https://player.vimeo.com/video/" + encodeURIComponent(id) + "?dnt=1&autoplay=1";
      else src = box.dataset.src;
      const f = document.createElement("iframe");
      f.src = src; f.title = "Video player"; f.loading = "lazy"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin";
      f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      btn.replaceWith(f);
    });
  });
}

// ---------- generate_image ----------
const IMG_BLOCK = /\b(nude|naked|nsfw|porn|sex(?:ual|y)?|erotic|fetish|gore|bloody|corpse|suicide|self[- ]harm|child abuse|terror|bomb making|swastika|racist|hitler)\b/i;
let imagesMade = 0;
export const IMAGE_LIMIT = 5;
export async function generateImage(prompt, aspect) {
  prompt = String(prompt || "").trim().slice(0, 400);
  if (!prompt) return { error: "No prompt given." };
  if (IMG_BLOCK.test(prompt)) return { error: "That kind of image isn't something I can make. Politely decline and offer a teaching or tech visual instead." };
  if (imagesMade >= IMAGE_LIMIT) return { error: "The image limit for this session has been reached. Tell the person politely." };
  const dims = aspect === "tall" ? [512, 768] : aspect === "square" ? [640, 640] : [768, 512];
  const url = "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt + ", clean simple illustration, no text, no real people") +
    "?width=" + dims[0] + "&height=" + dims[1] + "&nologo=true&model=flux&seed=" + Math.floor(Math.random() * 1e6);
  imagesMade++;
  try {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 40000);
    const r = await fetch(url, { signal: ac.signal }); clearTimeout(t);
    if (!r.ok) throw new Error("status " + r.status);
    const blob = await r.blob();
    if (!/^image\//.test(blob.type)) throw new Error("not an image");
    return { blobUrl: URL.createObjectURL(blob), alt: prompt, left: IMAGE_LIMIT - imagesMade };
  } catch (e) {
    imagesMade--;
    return { error: "The image generator didn't respond. Say so briefly and offer to describe it in words." };
  }
}

// ---------- create_document (PDF / DOCX / Markdown) ----------
function parseInline(text) {
  const runs = []; const re = /\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)|\*\*([^*]+)\*\*/g; let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) runs.push({ t: text.slice(last, m.index) });
    if (m[1]) runs.push({ t: m[1], url: m[2] }); else runs.push({ t: m[3], b: true });
    last = re.lastIndex;
  }
  if (last < text.length) runs.push({ t: text.slice(last) });
  return runs;
}
export function parseDoc(md) {
  const blocks = []; let n = 0;
  for (const raw of String(md || "").split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) { n = 0; continue; }
    let m;
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { blocks.push({ type: "h" + m[1].length, runs: parseInline(m[2]) }); n = 0; }
    else if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) { n = parseInt(m[1], 10); blocks.push({ type: "ol", n, runs: parseInline(m[2]) }); }
    else if ((m = line.match(/^\s*[-*•]\s+\[[ xX]\]\s+(.*)$/))) blocks.push({ type: "check", runs: parseInline(m[1]) });
    else if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) blocks.push({ type: "ul", runs: parseInline(m[1]) });
    else if (/^---+$/.test(line.trim())) blocks.push({ type: "hr", runs: [] });
    else blocks.push({ type: "p", runs: parseInline(line) });
  }
  return blocks;
}
const plain = (runs) => runs.map((r) => r.t).join("");
function today() { return new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }); }
export function docPreviewText(blocks) { return blocks.filter((b) => b.type !== "hr").slice(0, 5).map((b) => (b.type === "ol" ? b.n + ". " : b.type === "ul" ? "• " : b.type === "check" ? "☐ " : "") + plain(b.runs)).join("\n"); }

async function buildPdf(title, blocks) {
  const mod = await import("https://esm.sh/jspdf@2.5.2");
  const jsPDF = mod.jsPDF || (mod.default && (mod.default.jsPDF || mod.default));
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 54, maxW = W - 2 * M;
  let y = M;
  const setFont = (b) => doc.setFont("helvetica", b ? "bold" : "normal");
  const newPage = () => { doc.addPage(); y = M; };
  const ensure = (h) => { if (y + h > H - 54) newPage(); };
  doc.setTextColor(17, 17, 17); setFont(true); doc.setFontSize(21);
  const tl = doc.splitTextToSize(title, maxW);
  tl.forEach((l) => { doc.text(l, M, y + 18); y += 26; });
  setFont(false); doc.setFontSize(10); doc.setTextColor(110, 110, 110);
  doc.text("Prepared by the Tesla Support Assistant (unofficial concept)  |  " + today(), M, y + 4); y += 14;
  doc.setDrawColor(210, 214, 220); doc.line(M, y, W - M, y); y += 20;
  const layout = (runs, x0, fontSize, boldAll, firstPrefix) => {
    const lh = fontSize * 1.42; doc.setFontSize(fontSize);
    const words = [];
    runs.forEach((r) => r.t.split(/(\s+)/).forEach((w) => { if (w) words.push({ w, b: boldAll || r.b, url: r.url }); }));
    let x = x0; ensure(lh);
    if (firstPrefix) { setFont(true); doc.setTextColor(17, 17, 17); doc.text(firstPrefix, x0 - 18, y + fontSize); }
    for (const wd of words) {
      setFont(wd.b);
      const ww = doc.getTextWidth(wd.w);
      if (/^\s+$/.test(wd.w)) { if (x > x0) x += ww; continue; }
      if (x + ww > W - M && x > x0) { x = x0; y += lh; ensure(lh); }
      if (wd.url) { doc.setTextColor(11, 107, 203); doc.text(wd.w, x, y + fontSize); doc.setDrawColor(11, 107, 203); doc.line(x, y + fontSize + 1.5, x + ww, y + fontSize + 1.5); doc.link(x, y + 2, ww, fontSize + 2, { url: wd.url }); }
      else { doc.setTextColor(30, 30, 30); doc.text(wd.w, x, y + fontSize); }
      x += ww;
    }
    y += lh;
  };
  for (const b of blocks) {
    if (b.type === "h1") { y += 8; ensure(30); layout(b.runs, M, 16, true); y += 2; }
    else if (b.type === "h2") { y += 8; ensure(26); layout(b.runs, M, 13.5, true); }
    else if (b.type === "h3") { y += 4; ensure(22); layout(b.runs, M, 11.5, true); }
    else if (b.type === "ol") layout(b.runs, M + 22, 11, false, b.n + ".");
    else if (b.type === "ul") layout(b.runs, M + 22, 11, false, "\u2022");
    else if (b.type === "check") layout(b.runs, M + 22, 11, false, "[  ]");
    else if (b.type === "hr") { doc.setDrawColor(210, 214, 220); doc.line(M, y + 4, W - M, y + 4); y += 14; }
    else { layout(b.runs, M, 11, false); y += 4; }
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(9); setFont(false); doc.setTextColor(140, 140, 140); doc.text("Prepared by the Tesla Support Assistant (unofficial concept)  |  Page " + i + " of " + pages, M, H - 30); }
  return { blob: doc.output("blob"), pages };
}
async function buildDocx(title, blocks) {
  const D = await import("https://esm.sh/docx@9.0.2");
  const mkRuns = (runs, extra = {}) => runs.map((r) => r.url
    ? new D.ExternalHyperlink({ link: r.url, children: [new D.TextRun({ text: r.t, style: "Hyperlink", color: "0B6BCB", underline: {}, ...extra })] })
    : new D.TextRun({ text: r.t, bold: !!r.b || !!extra.bold, ...extra }));
  const kids = [
    new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: [new D.TextRun({ text: title })] }),
    new D.Paragraph({ spacing: { after: 240 }, children: [new D.TextRun({ text: "Prepared by the Tesla Support Assistant (unofficial concept)  |  " + today(), color: "6E6E6E", size: 18 })] }),
  ];
  for (const b of blocks) {
    if (b.type === "h1") kids.push(new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, children: mkRuns(b.runs) }));
    else if (b.type === "h2") kids.push(new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: mkRuns(b.runs) }));
    else if (b.type === "h3") kids.push(new D.Paragraph({ heading: D.HeadingLevel.HEADING_3, children: mkRuns(b.runs) }));
    else if (b.type === "ol") kids.push(new D.Paragraph({ indent: { left: 540, hanging: 360 }, spacing: { after: 80 }, children: [new D.TextRun({ text: b.n + ".\t", bold: true }), ...mkRuns(b.runs)], tabStops: [{ type: D.TabStopType.LEFT, position: 540 }] }));
    else if (b.type === "ul") kids.push(new D.Paragraph({ bullet: { level: 0 }, spacing: { after: 80 }, children: mkRuns(b.runs) }));
    else if (b.type === "check") kids.push(new D.Paragraph({ indent: { left: 540, hanging: 360 }, spacing: { after: 80 }, children: [new D.TextRun({ text: "\u2610\t" }), ...mkRuns(b.runs)], tabStops: [{ type: D.TabStopType.LEFT, position: 540 }] }));
    else if (b.type === "hr") kids.push(new D.Paragraph({ border: { bottom: { color: "D2D6DC", space: 1, style: D.BorderStyle.SINGLE, size: 6 } }, children: [] }));
    else kids.push(new D.Paragraph({ spacing: { after: 120 }, children: mkRuns(b.runs) }));
  }
  const doc = new D.Document({ creator: "Tesla Support Assistant (unofficial concept)", title, sections: [{ children: kids }] });
  return { blob: await D.Packer.toBlob(doc) };
}
function buildMd(title, md) {
  return { blob: new Blob(["# " + title + "\n\n_Prepared by the Tesla Support Assistant (unofficial concept) | " + today() + "_\n\n" + md + "\n"], { type: "text/markdown;charset=utf-8" }) };
}
export async function createDocument({ title, format, content }) {
  title = String(title || "Handout").replace(/[\r\n]+/g, " ").slice(0, 120);
  format = ["pdf", "docx", "md"].includes(String(format).toLowerCase()) ? String(format).toLowerCase() : "pdf";
  const md = String(content || "").slice(0, 20000);
  if (md.trim().length < 20) return { error: "The content was empty. Provide the steps as markdown with headings and numbered steps." };
  const blocks = parseDoc(md);
  let out;
  if (format === "pdf") out = await buildPdf(title, blocks);
  else if (format === "docx") out = await buildDocx(title, blocks);
  else out = buildMd(title, md);
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "handout";
  return { blobUrl: URL.createObjectURL(out.blob), fileName: slug + "." + format, format, size: out.blob.size, pages: out.pages || null, title, preview: docPreviewText(blocks) };
}
