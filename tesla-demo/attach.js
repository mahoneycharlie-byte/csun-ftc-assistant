// File attachments for the Tesla Support Assistant (unofficial demo) embed page.
// Images and PDFs normally go through ElevenLabs' native file input (conv.uploadFile + sendMultimodalMessage, the agent's model reads them).
// Everything else (and images/PDFs if native upload fails or ?attach=local is set) is extracted in the browser with lazy-loaded free libraries
// (pdf.js, mammoth, tesseract.js) and only the extracted text is sent to the conversation. Nothing is stored by this page.

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_CHARS = 12000;
export const ACCEPT = "image/*,.pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.html,.htm,.json,.rtf";

const V = { pdfjs: "4.10.38", mammoth: "1.8.0", tess: "5.1.1" };
const URL_PDF = "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + V.pdfjs + "/build/pdf.min.mjs";
const URL_PDF_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + V.pdfjs + "/build/pdf.worker.min.mjs";
const URL_MAMMOTH = "https://cdn.jsdelivr.net/npm/mammoth@" + V.mammoth + "/mammoth.browser.min.js";
const URL_TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@" + V.tess + "/dist/tesseract.min.js";

export function classify(file) {
  const n = (file.name || "").toLowerCase(), t = (file.type || "").toLowerCase();
  if (t.startsWith("image/") || /\.(png|jpe?g|gif|webp|heic|heif|bmp)$/.test(n)) return "image";
  if (t === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (n.endsWith(".docx") || t === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (/\.(txt|md|markdown|csv|tsv|html?|json|rtf)$/.test(n) || t.startsWith("text/") || t === "application/json") return "text";
  return null;
}

const cache = {};
function once(key, fn) { return cache[key] || (cache[key] = fn().catch((e) => { delete cache[key]; throw e; })); }
function loadScript(url) {
  return once(url, () => new Promise((res, rej) => { const s = document.createElement("script"); s.src = url; s.onload = res; s.onerror = () => rej(new Error("Could not load " + url)); document.head.appendChild(s); }));
}
function pdfjs() {
  return once("pdfjs", async () => {
    const m = await import(URL_PDF);
    const w = await (await fetch(URL_PDF_WORKER)).blob(); // same-origin blob avoids cross-origin worker restrictions
    m.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([w], { type: "text/javascript" }));
    return m;
  });
}

// Photos from a phone can be 5-10 MB; send a 2000 px JPEG instead (keeps the text readable, uploads fast).
export async function downscaleImage(file) {
  try {
    if (file.size < 1500000 && /^image\/(png|jpeg)$/.test(file.type)) return file;
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], (file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (e) { return file; }
}

async function ocr(src, onProgress) {
  await loadScript(URL_TESS);
  onProgress("Loading the text reader…");
  const r = await window.Tesseract.recognize(src, "eng", {
    logger: (m) => { if (m.status === "recognizing text") onProgress("Reading text from the image… " + Math.round(m.progress * 100) + "%"); },
  });
  return (r.data && r.data.text) || "";
}

async function pdfText(file, onProgress, allowOcr) {
  onProgress("Opening the PDF…");
  const lib = await pdfjs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = Math.min(pdf.numPages, 40), out = []; let chars = 0;
  for (let i = 1; i <= pages; i++) {
    onProgress("Reading page " + i + " of " + pdf.numPages + "…");
    const tc = await (await pdf.getPage(i)).getTextContent();
    const t = tc.items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+/g, " ").trim();
    out.push(t); chars += t.length;
    if (chars > MAX_CHARS * 1.5) break;
  }
  let text = out.join("\n\n").trim();
  if (text.length < 60 && allowOcr) { // scanned PDF: no text layer, so run OCR on the first 3 pages
    const parts = [];
    for (let i = 1; i <= Math.min(3, pdf.numPages); i++) {
      onProgress("Scanned PDF: reading page " + i + " with OCR…");
      const page = await pdf.getPage(i), vp = page.getViewport({ scale: 2 });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      parts.push(await ocr(c, onProgress));
    }
    text = parts.join("\n\n").trim();
  }
  return text + (pdf.numPages > pages ? "\n[Only the first " + pages + " of " + pdf.numPages + " pages were read.]" : "");
}

async function docxText(file) {
  await loadScript(URL_MAMMOTH);
  const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return (r.value || "").trim();
}

async function plainText(file) {
  const n = (file.name || "").toLowerCase(); let t = await file.text();
  if (/\.html?$/.test(n) || /^\s*</.test(t) && /<\/(p|div|html|body)>/i.test(t)) {
    const d = new DOMParser().parseFromString(t, "text/html"); d.querySelectorAll("script,style,noscript").forEach((e) => e.remove()); t = d.body ? d.body.textContent : t;
  } else if (n.endsWith(".rtf")) {
    t = t.replace(/\\par[d]?/g, "\n").replace(/\\'[0-9a-f]{2}/gi, "").replace(/\\[a-z]+-?\d* ?/gi, "").replace(/[{}]/g, "");
  }
  return t.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Returns { text, truncated }. Throws on failure.
export async function extractText(file, kind, onProgress = () => {}) {
  let text = "";
  if (kind === "pdf") text = await pdfText(file, onProgress, true);
  else if (kind === "docx") { onProgress("Reading the document…"); text = await docxText(file); }
  else if (kind === "image") { text = await ocr(await downscaleImage(file), onProgress); }
  else text = await plainText(file);
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  const truncated = text.length > MAX_CHARS;
  if (truncated) text = text.slice(0, MAX_CHARS);
  return { text, truncated };
}

// Cheap check for rosters/grade lists before text is sent anywhere.
export function looksLikeStudentRecords(text) {
  // Tesla demo: flag VINs, card-like numbers, SSNs and passwords before text is sent anywhere.
  const s = String(text);
  const vin = /\b[A-HJ-NPR-Z0-9]{17}\b/.test(s.toUpperCase()) && /vin|vehicle identification/i.test(s);
  const card = /\b(?:\d[ -]?){13,16}\b/.test(s) && /card|visa|mastercard|amex|cvv|expir/i.test(s);
  return vin || card || /\b\d{3}-\d{2}-\d{4}\b/.test(s) || /password\s*[:=]/i.test(s);
}

export function framedText(name, text, truncated, question) {
  const head = "[User attached '" + String(name).replace(/[\[\]']/g, "") + "' — extracted text follows" + (truncated ? "; it was shortened to the first " + MAX_CHARS.toLocaleString("en-US") + " characters" : "") + "]";
  return head + "\n" + text + "\n[End of attachment]\n" + (question ? "The person asks: " + question : "They didn't type a question: briefly say what the file is and ask what they'd like to do with it.");
}
export function framedNative(name, question) {
  return (question ? question + "\n" : "") + "[User attached the file '" + String(name).replace(/[\[\]']/g, "") + "'." + (question ? "" : " They didn't type a question: briefly say what it is and ask what they'd like to do with it.") + "]";
}
