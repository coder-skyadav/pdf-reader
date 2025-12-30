/* public/app.js — FIXED (no regex lookbehind)
   SKY Book Reader Frontend
   - Library: folders + upload + open
   - PDF.js render in scroll container
   - SpeechSynthesis: voice/rate/pitch/volume
   - Highlight (sentence) + auto-scroll
*/

const loginView = document.getElementById("loginView");
const appView = document.getElementById("appView");

const logoutBtn = document.getElementById("logoutBtn");

const userEl = document.getElementById("user");
const passEl = document.getElementById("pass");
const loginBtn = document.getElementById("loginBtn");
const loginMsg = document.getElementById("loginMsg");

const folderSelect = document.getElementById("folderSelect");
const refreshFolders = document.getElementById("refreshFolders");
const newFolder = document.getElementById("newFolder");
const createFolder = document.getElementById("createFolder");

const pdfFile = document.getElementById("pdfFile");
const uploadBtn = document.getElementById("uploadBtn");
const uploadMsg = document.getElementById("uploadMsg");

const pdfSelect = document.getElementById("pdfSelect");
const refreshPdfs = document.getElementById("refreshPdfs");
const openBtn = document.getElementById("openBtn");

const voiceSelect = document.getElementById("voiceSelect");
const rateEl = document.getElementById("rate");
const pitchEl = document.getElementById("pitch");
const volumeEl = document.getElementById("volume");
const rateVal = document.getElementById("rateVal");
const pitchVal = document.getElementById("pitchVal");
const volVal = document.getElementById("volVal");

const readBtn = document.getElementById("readBtn");
const pauseBtn = document.getElementById("pauseBtn");
const resumeBtn = document.getElementById("resumeBtn");
const stopBtn = document.getElementById("stopBtn");

const readingText = document.getElementById("readingText");
const statusEl = document.getElementById("status");

const pdfContainer = document.getElementById("pdfContainer");
const prevPageBtn = document.getElementById("prevPage");
const nextPageBtn = document.getElementById("nextPage");
const pageNumberEl = document.getElementById("pageNumber");
const pageCountEl = document.getElementById("pageCount");
const fitWidthBtn = document.getElementById("fitWidth");

// PDF state
let pdfDoc = null;
let currentPage = 1;
let totalPages = 0;
let currentFolder = "";
let currentFile = "";
let scaleModeFitWidth = true;

// Speech state
let stopped = true;
let utter = null;
let sentences = [];
let sentenceSpans = [];
let curSentenceIndex = 0;

// ---- helpers ----
function setStatus(msg) {
  statusEl.textContent = msg || "";
}

function escapeHtml(s) {
  return (s || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// ✅ Safe sentence split: NO lookbehind
function splitSentences(text) {
  text = (text || "").replace(/\s+/g, " ").trim();
  if (!text) return [];

  // split on . ! ? followed by space(s)
  const raw = text.split(/[.!?]\s+/g);
  const out = [];
  for (let s of raw) {
    s = (s || "").trim();
    if (s.length >= 8) out.push(s);
  }
  return out;
}

function renderReadingPanel(text) {
  sentences = splitSentences(text);
  if (!sentences.length) {
    readingText.innerHTML =
      `<span style="color:rgba(255,255,255,0.70)">No selectable text found. If the PDF is scanned, we must add OCR (Gemini) next.</span>`;
    sentenceSpans = [];
    return;
  }

  readingText.innerHTML = sentences
    .map((s, i) => `<span class="sent" data-i="${i}">${escapeHtml(s)} </span>`)
    .join("");

  sentenceSpans = Array.from(readingText.querySelectorAll(".sent"));
}

function setActiveSentence(i) {
  sentenceSpans.forEach((sp) => sp.classList.remove("active"));
  const t = readingText.querySelector(`.sent[data-i="${i}"]`);
  if (t) {
    t.classList.add("active");
    t.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

// ---- API ----
async function api(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function checkAuth() {
  const me = await api("/api/me");
  if (me.ok) {
    loginView.classList.add("hidden");
    appView.classList.remove("hidden");
    await loadFolders();
  } else {
    appView.classList.add("hidden");
    loginView.classList.remove("hidden");
  }
}

// ---- Login ----
loginBtn.addEventListener("click", async () => {
  loginMsg.textContent = "";
  try {
    await api("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: userEl.value, password: passEl.value }),
    });
    await checkAuth();
  } catch (e) {
    loginMsg.textContent = e.message;
  }
});

logoutBtn.addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST" });
  } catch {}
  location.reload();
});

// ---- Library ----
refreshFolders.addEventListener("click", loadFolders);
refreshPdfs.addEventListener("click", loadPdfs);

createFolder.addEventListener("click", async () => {
  const name = (newFolder.value || "").trim();
  if (!name) return;
  try {
    await api("/api/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    newFolder.value = "";
    await loadFolders();
  } catch (e) {
    alert(e.message);
  }
});

folderSelect.addEventListener("change", async () => {
  currentFolder = folderSelect.value;
  await loadPdfs();
});

uploadBtn.addEventListener("click", async () => {
  uploadMsg.textContent = "";
  if (!pdfFile.files || !pdfFile.files[0]) {
    uploadMsg.textContent = "Choose a PDF first.";
    return;
  }
  if (!folderSelect.value) {
    uploadMsg.textContent = "Select a folder first.";
    return;
  }

  try {
    const fd = new FormData();
    fd.append("folder", folderSelect.value);
    fd.append("file", pdfFile.files[0]);
    await api("/api/upload", { method: "POST", body: fd });

    uploadMsg.textContent = "Uploaded!";
    pdfFile.value = "";
    await loadPdfs();
  } catch (e) {
    uploadMsg.textContent = e.message;
  }
});

openBtn.addEventListener("click", async () => {
  const folder = folderSelect.value;
  const file = pdfSelect.value;
  if (!folder || !file || file === "(none)") return;

  currentFolder = folder;
  currentFile = file;
  currentPage = 1;

  await openPdf(folder, file);
});

async function loadFolders() {
  const { folders } = await api("/api/folders");
  folderSelect.innerHTML = "";
  const list = folders.length ? folders : ["Default"];

  list.forEach((f) => {
    const opt = document.createElement("option");
    opt.value = f;
    opt.textContent = f;
    folderSelect.appendChild(opt);
  });

  currentFolder = folderSelect.value;
  await loadPdfs();
}

async function loadPdfs() {
  pdfSelect.innerHTML = "";
  const folder = folderSelect.value;
  if (!folder) return;

  const { pdfs } = await api(`/api/pdfs?folder=${encodeURIComponent(folder)}`);
  const list = pdfs.length ? pdfs : ["(none)"];

  list.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p;
    opt.textContent = p;
    pdfSelect.appendChild(opt);
  });
}

// ---- PDF.js ----
function clearViewer() {
  pdfContainer.innerHTML = "";
}

function calcScale(unscaledViewport) {
  if (!scaleModeFitWidth) return 1.3;
  const containerWidth = Math.max(320, pdfContainer.clientWidth - 28);
  const scale = containerWidth / unscaledViewport.width;
  return Math.max(0.8, Math.min(2.2, scale));
}

async function renderPage(pageNum, markActive) {
  // if already rendered
  let wrapper = document.getElementById(`wrap-page-${pageNum}`);
  if (wrapper) {
    if (markActive) setActivePage(pageNum);
    return;
  }

  const page = await pdfDoc.getPage(pageNum);
  const unscaled = page.getViewport({ scale: 1.0 });
  const scale = calcScale(unscaled);
  const viewport = page.getViewport({ scale });

  wrapper = document.createElement("div");
  wrapper.className = "pageCanvas";
  wrapper.id = `wrap-page-${pageNum}`;
  wrapper.innerHTML = `<div style="font-size:12px;color:#111827;margin-bottom:8px;display:flex;justify-content:space-between;">
    <strong>Page ${pageNum}</strong><span>${scale.toFixed(2)}x</span></div>`;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = viewport.width;
  canvas.height = viewport.height;

  wrapper.appendChild(canvas);
  pdfContainer.appendChild(wrapper);

  await page.render({ canvasContext: ctx, viewport }).promise;

  if (markActive) setActivePage(pageNum);
}

function setActivePage(pageNum) {
  Array.from(pdfContainer.querySelectorAll(".pageCanvas")).forEach((el) =>
    el.classList.remove("active")
  );
  const el = document.getElementById(`wrap-page-${pageNum}`);
  if (el) {
    el.classList.add("active");
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

async function openPdf(folder, file) {
  stopReading();
  clearViewer();
  setStatus("Loading PDF...");

  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.js";

  const url = `/api/file?folder=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`;
  const loadingTask = pdfjsLib.getDocument({ url });

  pdfDoc = await loadingTask.promise;
  totalPages = pdfDoc.numPages;

  pageCountEl.textContent = String(totalPages);
  currentPage = 1;
  pageNumberEl.value = String(currentPage);

  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(() => {});
  setStatus("Loaded.");
}

prevPageBtn.addEventListener("click", async () => {
  if (!pdfDoc) return;
  currentPage = Math.max(1, currentPage - 1);
  pageNumberEl.value = String(currentPage);
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(() => {});
});

nextPageBtn.addEventListener("click", async () => {
  if (!pdfDoc) return;
  currentPage = Math.min(totalPages, currentPage + 1);
  pageNumberEl.value = String(currentPage);
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(() => {});
});

pageNumberEl.addEventListener("change", async () => {
  if (!pdfDoc) return;
  const n = parseInt(pageNumberEl.value || "1", 10);
  if (Number.isNaN(n)) return;
  currentPage = Math.max(1, Math.min(totalPages, n));
  pageNumberEl.value = String(currentPage);
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(() => {});
});

fitWidthBtn.addEventListener("click", async () => {
  if (!pdfDoc) return;
  scaleModeFitWidth = !scaleModeFitWidth;
  clearViewer();
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(() => {});
});

// ---- Speech voices ----
function populateVoices() {
  const voices = window.speechSynthesis.getVoices() || [];
  voiceSelect.innerHTML = "";
  voices.forEach((v, i) => {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = `${v.name} (${v.lang})`;
    voiceSelect.appendChild(opt);
  });
}
window.speechSynthesis.onvoiceschanged = populateVoices;
populateVoices();

function getSelectedVoice() {
  const voices = window.speechSynthesis.getVoices() || [];
  const idx = parseInt(voiceSelect.value || "0", 10);
  return voices[idx] || null;
}

rateEl.addEventListener("input", () => (rateVal.textContent = `${rateEl.value}x`));
pitchEl.addEventListener("input", () => (pitchVal.textContent = `${pitchEl.value}`));
volumeEl.addEventListener("input", () => (volVal.textContent = Number(volumeEl.value).toFixed(2)));

// ---- Reading ----
function stopReading() {
  stopped = true;
  window.speechSynthesis.cancel();
  utter = null;
  setStatus("");
  curSentenceIndex = 0;
}

async function extractTextFromPages(pA, pB) {
  if (!pdfDoc) return "";
  const pages = [pA, pB].filter((v, i, a) => a.indexOf(v) === i);

  let combined = "";
  for (const p of pages) {
    try {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      const strings = (content.items || []).map((it) => it.str).filter(Boolean);
      const t = strings.join(" ").replace(/\s+/g, " ").trim();
      if (t) combined += " " + t;
    } catch {}
  }
  return combined.trim();
}

async function startReading() {
  if (!pdfDoc) return alert("Open a PDF first.");

  stopReading();

  // Lazy: current + next
  const text = await extractTextFromPages(currentPage, Math.min(totalPages, currentPage + 1));
  renderReadingPanel(text);

  if (!sentences.length) {
    return alert("No selectable text found. Next step: add Gemini OCR for scanned PDFs.");
  }

  stopped = false;
  curSentenceIndex = 0;
  speakSentence(curSentenceIndex);
}

function speakSentence(i) {
  if (stopped) return;
  if (i >= sentences.length) {
    setStatus("Done.");
    stopReading();
    return;
  }

  setActiveSentence(i);
  setActivePage(currentPage);

  const s = sentences[i];
  utter = new SpeechSynthesisUtterance(s);

  utter.rate = parseFloat(rateEl.value);
  utter.pitch = parseFloat(pitchEl.value);
  utter.volume = Math.max(0, Math.min(1, parseFloat(volumeEl.value)));

  const v = getSelectedVoice();
  if (v) utter.voice = v;

  utter.onstart = () =>
    setStatus(`Reading page ${currentPage} (+ next) — sentence ${i + 1}/${sentences.length}`);

  utter.onend = () => {
    curSentenceIndex += 1;
    setTimeout(() => speakSentence(curSentenceIndex), 60);
  };

  utter.onerror = () => {
    curSentenceIndex += 1;
    setTimeout(() => speakSentence(curSentenceIndex), 60);
  };

  window.speechSynthesis.speak(utter);
}

readBtn.addEventListener("click", startReading);
pauseBtn.addEventListener("click", () => {
  try { window.speechSynthesis.pause(); } catch {}
});
resumeBtn.addEventListener("click", () => {
  try { window.speechSynthesis.resume(); } catch {}
});
stopBtn.addEventListener("click", stopReading);

// Boot
checkAuth().catch(() => {});
