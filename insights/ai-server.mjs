// Tavern Quiz Insights — proxy AI lokal (Fireworks, OpenAI-compatible).
//
// API key TIDAK pernah ada di browser/repo: baca dari environment saja.
//   FIREWORKS_API_KEY=... FIREWORKS_MODEL=... node ai-server.mjs
// Lalu buka http://localhost:8787 (folder ini disajikan statis + /api/ai).
//
// FIREWORKS_MODEL wajib diisi dari akses Nexus Auto yang aktif (open weights
// only) — sengaja tidak di-hardcode agar tidak salah model/track.
// Tanpa key/model, /api/ai menjawab 503 dan UI menampilkan fallback lokal.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const API_KEY = process.env.FIREWORKS_API_KEY || "";
const MODEL = process.env.FIREWORKS_MODEL || "";
const API_URL = process.env.FIREWORKS_API_URL ||
  "https://api.fireworks.ai/inference/v1/chat/completions";
const MIME = { ".html": "text/html", ".js": "text/javascript",
  ".css": "text/css", ".md": "text/markdown" };

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 64 * 1024) throw new Error("payload terlalu besar");
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const PROMPTS = {
  insight: (d) => [
    "Kamu analis dashboard kuis hewan on-chain. Dari data JSON berikut, tulis",
    "ringkasan bahasa Indonesia maksimal 5 kalimat: kondisi leaderboard,",
    "apakah bank soal perlu ditambah, dan satu rekomendasi konkret.",
    "Jangan mengarang angka di luar data. Data:", JSON.stringify(d),
  ].join(" "),
  question: (d) => [
    "Usulkan SATU soal kuis fakta hewan baru (hewan Indonesia diutamakan,",
    "tidak mengulang soal yang sudah ada di data). Format persis:",
    "Soal: ... | A. ... | B. ... | C. ... | D. ... | Jawaban: <huruf> |",
    "Fakta pendukung: <satu kalimat>. Usulan ini ditinjau manual sebelum",
    "masuk on-chain. Soal yang sudah ada:", JSON.stringify(d.questions || []),
  ].join(" "),
};

async function handleAI(req, res) {
  if (!API_KEY || !MODEL) {
    return json(res, 503, { error: "AI belum aktif: set FIREWORKS_API_KEY dan FIREWORKS_MODEL (Nexus Auto) di environment server lokal." });
  }
  const { kind, data } = await readBody(req);
  if (!PROMPTS[kind] || !data || typeof data !== "object") {
    return json(res, 400, { error: "kind harus 'insight' atau 'question', data wajib objek." });
  }
  const upstream = await fetch(API_URL, {
    method: "POST",
    headers: { "content-type": "application/json",
      authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, max_tokens: 500, temperature: 0.4,
      messages: [{ role: "user", content: PROMPTS[kind](data) }] }),
  });
  const body = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    return json(res, 502, { error: `Fireworks HTTP ${upstream.status}` });
  }
  const text = body?.choices?.[0]?.message?.content?.trim();
  if (!text) return json(res, 502, { error: "Respons model kosong." });
  return json(res, 200, { kind, model: MODEL, text });
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/ai" && req.method === "POST") {
      return await handleAI(req, res);
    }
    const rel = normalize(url.pathname === "/" ? "index.html" : url.pathname.slice(1));
    if (rel.startsWith("..")) return json(res, 403, { error: "forbidden" });
    const file = await readFile(join(ROOT, rel));
    res.writeHead(200, { "content-type": MIME[extname(rel)] || "text/plain" });
    res.end(file);
  } catch (err) {
    json(res, 500, { error: String(err.message || err) });
  }
}).listen(PORT, () => console.log(
  `Insights di http://localhost:${PORT} — AI ${API_KEY && MODEL ? "aktif (" + MODEL + ")" : "belum aktif (env belum diisi)"}`));
