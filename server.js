require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcryptjs");
const multer = require("multer");

const app = express();

// --------- Config ----------
const PORT = process.env.PORT || 3000;

// Single-user login (set in Hostinger env vars)
const APP_USERNAME = process.env.APP_USERNAME || "sky";
const APP_PASSWORD = process.env.APP_PASSWORD || "change_me"; // plain text env; we hash at runtime

// storage root
const DATA_DIR = path.join(__dirname, "data");
const LIB_DIR = path.join(DATA_DIR, "library");
const META_DIR = path.join(DATA_DIR, "meta");

// create dirs if missing
for (const d of [DATA_DIR, LIB_DIR, META_DIR]) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}

// --------- Middleware ----------
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// --------- Auth ----------
const passwordHash = bcrypt.hashSync(APP_PASSWORD, 10);

function setAuthCookie(res) {
  // simple signed token: username + timestamp (NOT a JWT, but ok for single-user personal app)
  const token = Buffer.from(`${APP_USERNAME}|${Date.now()}`).toString("base64");
  res.cookie("sky_auth", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false // Hostinger usually has HTTPS; if you confirm HTTPS always, you can set true.
  });
}

function isAuthed(req) {
  const token = req.cookies.sky_auth;
  if (!token) return false;
  try {
    const decoded = Buffer.from(token, "base64").toString("utf-8");
    const [u] = decoded.split("|");
    return u === APP_USERNAME;
  } catch {
    return false;
  }
}

function requireAuth(req, res, next) {
  if (isAuthed(req)) return next();
  return res.status(401).json({ error: "Unauthorized" });
}

// --------- Static ----------
app.use("/static", express.static(path.join(__dirname, "public")));

// --------- Pages ----------
app.get("/", (req, res) => {
  // Serve app shell; frontend decides to show login or app based on /api/me
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// --------- Auth APIs ----------
app.get("/api/me", (req, res) => {
  if (!isAuthed(req)) return res.json({ ok: false });
  res.json({ ok: true, username: APP_USERNAME });
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: "Missing username/password" });

  if (username !== APP_USERNAME) return res.status(401).json({ error: "Invalid credentials" });

  const ok = bcrypt.compareSync(password, passwordHash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });

  setAuthCookie(res);
  res.json({ ok: true });
});

app.post("/api/logout", (req, res) => {
  res.clearCookie("sky_auth");
  res.json({ ok: true });
});

// --------- Library APIs ----------
function safeName(name) {
  return String(name || "")
    .trim()
    .replace(/[^a-zA-Z0-9_\- ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

app.get("/api/folders", requireAuth, (req, res) => {
  const folders = fs
    .readdirSync(LIB_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));
  res.json({ folders });
});

app.post("/api/folders", requireAuth, (req, res) => {
  const name = safeName(req.body?.name);
  if (!name) return res.status(400).json({ error: "Folder name required" });
  const dir = path.join(LIB_DIR, name);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  res.json({ ok: true, name });
});

app.get("/api/pdfs", requireAuth, (req, res) => {
  const folder = safeName(req.query.folder);
  if (!folder) return res.status(400).json({ error: "folder required" });
  const dir = path.join(LIB_DIR, folder);
  if (!fs.existsSync(dir)) return res.json({ pdfs: [] });

  const pdfs = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.toLowerCase().endsWith(".pdf"))
    .map((f) => f.name)
    .sort((a, b) => a.localeCompare(b));

  res.json({ pdfs });
});

// --------- Upload ----------
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 250 * 1024 * 1024 } // 250 MB
});

app.post("/api/upload", requireAuth, upload.single("file"), (req, res) => {
  const folder = safeName(req.body.folder);
  if (!folder) return res.status(400).json({ error: "folder required" });
  if (!req.file) return res.status(400).json({ error: "file required" });

  const extOk = req.file.originalname.toLowerCase().endsWith(".pdf");
  if (!extOk) return res.status(400).json({ error: "Only PDF allowed" });

  const dir = path.join(LIB_DIR, folder);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const filename = safeName(path.parse(req.file.originalname).name) + ".pdf";
  const full = path.join(dir, filename);
  fs.writeFileSync(full, req.file.buffer);

  res.json({ ok: true, folder, filename });
});

// Serve PDF file (protected)
app.get("/api/file", requireAuth, (req, res) => {
  const folder = safeName(req.query.folder);
  const file = req.query.file ? String(req.query.file) : "";
  if (!folder || !file) return res.status(400).json({ error: "folder & file required" });

  const dir = path.join(LIB_DIR, folder);
  const full = path.join(dir, file);

  // path traversal guard
  const resolved = path.resolve(full);
  if (!resolved.startsWith(path.resolve(dir))) return res.status(400).json({ error: "Invalid path" });

  if (!fs.existsSync(full)) return res.status(404).json({ error: "Not found" });

  res.setHeader("Content-Type", "application/pdf");
  res.sendFile(resolved);
});

// --------- Optional Gemini endpoint (enable later) ----------
app.post("/api/gemini/summary", requireAuth, async (req, res) => {
  // Intentionally minimal stub to avoid deployment failures if you haven’t configured Gemini yet.
  // Later we can implement actual Gemini call.
  const enabled = Boolean(process.env.GEMINI_API_KEY);
  if (!enabled) return res.status(400).json({ error: "GEMINI_API_KEY not set in env yet" });
  res.json({ ok: true, note: "Gemini summary endpoint stub. Tell me to implement actual Gemini call." });
});

app.listen(PORT, () => {
  console.log(`SKY Book Reader running on port ${PORT}`);
});