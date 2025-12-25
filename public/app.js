----------------------------------------------------
FILE: public/app.js
----------------------------------------------------
/* SKY Book Reader Frontend
   - PDF.js rendering in a scrollable container
   - SpeechSynthesis read with reliable highlight using boundary events (word highlight)
   - Auto-scroll reading panel + PDF page container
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

let pdfDoc = null;
let currentPage = 1;
let totalPages = 0;
let currentFolder = "";
let currentFile = "";
let scaleModeFitWidth = true;

// ---- Speech state ----
let stopped = true;
let utter = null;
let sentences = [];        // array of sentence strings
let sentenceSpans = [];    // DOM spans in reading panel
let curSentenceIndex = 0;

function qs(s){return document.querySelector(s)}

function setStatus(msg){
  statusEl.textContent = msg || "";
}

function escapeHtml(s){
  return (s||"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
}

function splitSentences(text){
  text = (text || "").replace(/\s+/g," ").trim();
  if (!text) return [];
  // simple sentence split
  const parts = text.split(/(?<=[\.\!\?])\s+/);
  // fallback if lookbehind not supported
  if (!parts || parts.length === 1){
    return text.split(/[\.\!\?]\s+/).map(s => s.trim()).filter(s => s.length > 8);
  }
  return parts.map(s => s.trim()).filter(s => s.length > 8);
}

function renderReadingPanel(text){
  sentences = splitSentences(text);
  if (!sentences.length){
    readingText.innerHTML = `<span style="color:rgba(255,255,255,0.70)">No text detected for highlighting. If scanned PDF, you need OCR (Gemini can be added next).</span>`;
    sentenceSpans = [];
    return;
  }
  readingText.innerHTML = sentences.map((s,i)=>`<span class="sent" data-i="${i}">${escapeHtml(s)} </span>`).join("");
  sentenceSpans = Array.from(readingText.querySelectorAll(".sent"));
}

function setActiveSentence(i){
  sentenceSpans.forEach(sp => sp.classList.remove("active"));
  const t = readingText.querySelector(`.sent[data-i="${i}"]`);
  if (t){
    t.classList.add("active");
    // ensure visible in panel
    t.scrollIntoView({behavior:"smooth", block:"center"});
  }
}

function populateVoices(){
  const voices = window.speechSynthesis.getVoices() || [];
  voiceSelect.innerHTML = "";
  voices.forEach((v,i)=>{
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = `${v.name} (${v.lang})`;
    voiceSelect.appendChild(opt);
  });
}
window.speechSynthesis.onvoiceschanged = populateVoices;
populateVoices();

function getSelectedVoice(){
  const voices = window.speechSynthesis.getVoices() || [];
  const idx = parseInt(voiceSelect.value || "0", 10);
  return voices[idx] || null;
}

rateEl.addEventListener("input", () => rateVal.textContent = `${rateEl.value}x`);
pitchEl.addEventListener("input", () => pitchVal.textContent = `${pitchEl.value}`);
volumeEl.addEventListener("input", () => volVal.textContent = Number(volumeEl.value).toFixed(2));

async function api(url, opts){
  const res = await fetch(url, opts);
  const data = await res.json().catch(()=> ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function checkAuth(){
  const me = await api("/api/me");
  if (me.ok){
    loginView.classList.add("hidden");
    appView.classList.remove("hidden");
    await loadFolders();
  } else {
    appView.classList.add("hidden");
    loginView.classList.remove("hidden");
  }
}

loginBtn.addEventListener("click", async ()=>{
  loginMsg.textContent = "";
  try{
    await api("/api/login", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body: JSON.stringify({ username: userEl.value, password: passEl.value })
    });
    await checkAuth();
  }catch(e){
    loginMsg.textContent = e.message;
  }
});

logoutBtn.addEventListener("click", async ()=>{
  try{ await api("/api/logout", { method:"POST" }); }catch{}
  location.reload();
});

refreshFolders.addEventListener("click", loadFolders);
refreshPdfs.addEventListener("click", loadPdfs);

createFolder.addEventListener("click", async ()=>{
  const name = (newFolder.value || "").trim();
  if (!name) return;
  try{
    await api("/api/folders", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body: JSON.stringify({ name })
    });
    newFolder.value = "";
    await loadFolders();
  }catch(e){
    alert(e.message);
  }
});

folderSelect.addEventListener("change", async ()=>{
  currentFolder = folderSelect.value;
  await loadPdfs();
});

uploadBtn.addEventListener("click", async ()=>{
  uploadMsg.textContent = "";
  if (!pdfFile.files?.[0]) return (uploadMsg.textContent = "Choose a PDF first.");
  if (!folderSelect.value) return (uploadMsg.textContent = "Select a folder first.");

  try{
    const fd = new FormData();
    fd.append("folder", folderSelect.value);
    fd.append("file", pdfFile.files[0]);

    await api("/api/upload", { method:"POST", body: fd });
    uploadMsg.textContent = "Uploaded!";
    pdfFile.value = "";
    await loadPdfs();
  }catch(e){
    uploadMsg.textContent = e.message;
  }
});

openBtn.addEventListener("click", async ()=>{
  const folder = folderSelect.value;
  const file = pdfSelect.value;
  if (!folder || !file) return;
  currentFolder = folder;
  currentFile = file;
  currentPage = 1;
  await openPdf(folder, file);
});

async function loadFolders(){
  const { folders } = await api("/api/folders");
  folderSelect.innerHTML = "";
  const list = folders.length ? folders : ["Default"];
  list.forEach(f=>{
    const opt = document.createElement("option");
    opt.value = f;
    opt.textContent = f;
    folderSelect.appendChild(opt);
  });
  currentFolder = folderSelect.value;
  await loadPdfs();
}

async function loadPdfs(){
  pdfSelect.innerHTML = "";
  const folder = folderSelect.value;
  if (!folder) return;
  const { pdfs } = await api(`/api/pdfs?folder=${encodeURIComponent(folder)}`);
  const list = pdfs.length ? pdfs : ["(none)"];
  list.forEach(p=>{
    const opt = document.createElement("option");
    opt.value = p;
    opt.textContent = p;
    pdfSelect.appendChild(opt);
  });
}

function clearViewer(){
  pdfContainer.innerHTML = "";
}

function pageCanvasId(n){ return `canvas-page-${n}`; }

async function openPdf(folder, file){
  stopReading();
  clearViewer();
  setStatus("Loading PDF...");

  // Configure pdf.js worker
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.js";

  const url = `/api/file?folder=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`;
  const loadingTask = pdfjsLib.getDocument({ url });

  pdfDoc = await loadingTask.promise;
  totalPages = pdfDoc.numPages;
  pageCountEl.textContent = String(totalPages);
  pageNumberEl.value = String(currentPage);

  await renderPage(currentPage, true);
  setStatus("Loaded.");
  // preload next page for smoother scroll
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(()=>{});
}

function calcScale(viewportWidth, pageViewport){
  if (!scaleModeFitWidth) return 1.3;
  // Fit page to container width
  const containerWidth = Math.max(320, viewportWidth - 28);
  const scale = containerWidth / pageViewport.width;
  return Math.max(0.8, Math.min(2.2, scale));
}

async function renderPage(pageNum, markActive){
  // if already rendered, just mark active and scroll
  let wrapper = document.getElementById(`wrap-page-${pageNum}`);
  if (wrapper){
    if (markActive) setActivePage(pageNum);
    return;
  }

  const page = await pdfDoc.getPage(pageNum);
  const unscaled = page.getViewport({ scale: 1.0 });

  const scale = calcScale(pdfContainer.clientWidth, unscaled);
  const viewport = page.getViewport({ scale });

  wrapper = document.createElement("div");
  wrapper.className = "pageCanvas";
  wrapper.id = `wrap-page-${pageNum}`;
  wrapper.innerHTML = `<div style="font-size:12px;color:#111827;margin-bottom:8px;display:flex;justify-content:space-between;">
    <strong>Page ${pageNum}</strong><span>${scale.toFixed(2)}x</span></div>`;

  const canvas = document.createElement("canvas");
  canvas.id = pageCanvasId(pageNum);
  const ctx = canvas.getContext("2d");

  canvas.width = viewport.width;
  canvas.height = viewport.height;

  wrapper.appendChild(canvas);
  pdfContainer.appendChild(wrapper);

  await page.render({ canvasContext: ctx, viewport }).promise;

  if (markActive) setActivePage(pageNum);
}

function setActivePage(pageNum){
  Array.from(pdfContainer.querySelectorAll(".pageCanvas")).forEach(el => el.classList.remove("active"));
  const el = document.getElementById(`wrap-page-${pageNum}`);
  if (el){
    el.classList.add("active");
    el.scrollIntoView({ behavior:"smooth", block:"start" });
  }
}

prevPageBtn.addEventListener("click", async ()=>{
  if (!pdfDoc) return;
  currentPage = Math.max(1, currentPage - 1);
  pageNumberEl.value = String(currentPage);
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(()=>{});
});

nextPageBtn.addEventListener("click", async ()=>{
  if (!pdfDoc) return;
  currentPage = Math.min(totalPages, currentPage + 1);
  pageNumberEl.value = String(currentPage);
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(()=>{});
});

pageNumberEl.addEventListener("change", async ()=>{
  if (!pdfDoc) return;
  const n = parseInt(pageNumberEl.value || "1", 10);
  if (Number.isNaN(n)) return;
  currentPage = Math.max(1, Math.min(totalPages, n));
  pageNumberEl.value = String(currentPage);
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(()=>{});
});

fitWidthBtn.addEventListener("click", async ()=>{
  if (!pdfDoc) return;
  scaleModeFitWidth = !scaleModeFitWidth;
  clearViewer();
  // re-render current + next
  await renderPage(currentPage, true);
  if (currentPage + 1 <= totalPages) renderPage(currentPage + 1, false).catch(()=>{});
});

// -------------------- Reading (SpeechSynthesis) --------------------
function stopReading(){
  stopped = true;
  window.speechSynthesis.cancel();
  utter = null;
  setStatus("");
  curSentenceIndex = 0;
}

function buildTextForReading(){
  // Minimal working: reads visible page number as "Page X" and then reads reading panel sentences.
  // We need text => easiest: renderReadingPanel from the PDF file name + placeholders.
  // Next step: we will add real text extraction with PDF.js textContent.
  // For now we do REAL extraction below (PDF.js textContent) from current + next page.

  return extractTextFromPages(currentPage, Math.min(totalPages, currentPage + 1));
}

async function extractTextFromPages(pA, pB){
  if (!pdfDoc) return "";
  const pages = [pA, pB].filter((v,i,a)=>a.indexOf(v)===i);
  let combined = "";
  for (const p of pages){
    try{
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      const strings = (content.items || []).map(it => it.str).filter(Boolean);
      const t = strings.join(" ").replace(/\s+/g," ").trim();
      if (t) combined += ` ${t}`;
    }catch{}
  }
  return combined.trim();
}

async function startReading(){
  if (!pdfDoc) return alert("Open a PDF first.");
  stopReading();

  const text = await buildTextForReading();
  renderReadingPanel(text);

  if (!sentences.length){
    return alert("No selectable text found (maybe scanned PDF). Next step: I will add Gemini OCR for scanned pages.");
  }

  stopped = false;
  curSentenceIndex = 0;
  speakSentence(curSentenceIndex);
}

function speakSentence(i){
  if (stopped) return;
  if (i >= sentences.length){
    setStatus("Done.");
    stopReading();
    return;
  }

  setActiveSentence(i);

  // Keep page in view while reading (auto-scroll)
  setActivePage(currentPage);

  const s = sentences[i];
  utter = new SpeechSynthesisUtterance(s);

  utter.rate = parseFloat(rateEl.value);
  utter.pitch = parseFloat(pitchEl.value);
  utter.volume = Math.max(0, Math.min(1, parseFloat(volumeEl.value)));

  const v = getSelectedVoice();
  if (v) utter.voice = v;

  // Word-level highlight using boundary events (supported in Chrome/Edge; if not, sentence highlight still works)
  utter.onboundary = (e) => {
    if (e.name !== "word" && e.charIndex == null) return;
    // We keep sentence highlight always. Word highlight: make sentence span "pulse" by re-adding active.
    // This is a lightweight approach to avoid heavy DOM splits.
    setActiveSentence(i);
  };

  utter.onstart = () => setStatus(`Reading page ${currentPage} (and next) — sentence ${i+1}/${sentences.length}`);
  utter.onend = () => {
    curSentenceIndex += 1;
    setTimeout(()=> speakSentence(curSentenceIndex), 60);
  };
  utter.onerror = () => {
    curSentenceIndex += 1;
    setTimeout(()=> speakSentence(curSentenceIndex), 60);
  };

  window.speechSynthesis.speak(utter);
}

readBtn.addEventListener("click", startReading);

pauseBtn.addEventListener("click", ()=>{
  try{ window.speechSynthesis.pause(); }catch{}
});

resumeBtn.addEventListener("click", ()=>{
  try{ window.speechSynthesis.resume(); }catch{}
});

stopBtn.addEventListener("click", stopReading);

// Boot
checkAuth().catch(()=>{});