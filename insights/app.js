// Tavern Quiz Insights — dashboard analitik read-only untuk realm Tavern Quiz.
//
// Membaca state realm di testnet Onyx lewat RPC publik yang sama dengan
// frontend kuis (abci_query, vm/qeval_json + vm/qobject_json). Tidak ada
// wallet, tidak ada transaksi, tidak ada kredensial di file ini.
// Field Correct pada struct Question sengaja TIDAK dibaca/ditampilkan.
//
// Lapisan AI Fireworks (Nexus Auto) lewat proxy lokal ai-server.mjs:
// browser hanya mengirim data realm ke /api/ai; API key hanya di
// environment server lokal. Tanpa server/key, panel menampilkan pesan
// fallback dan insight deterministik lokal tetap jalan.

const CONFIG = {
  RPC_BASE: "https://rpc.onyx.testnets.gno.land:443",
  REALM_PATH: "gno.land/r/g130z4mqf9axl365rlsaupnrugxj7c5273zcp73u/tavernquiz",
};
const CHOICE_LABELS = ["A", "B", "C", "D"];

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function shortAddr(a) { return a && a.length > 14 ? a.slice(0, 8) + "…" + a.slice(-6) : a; }
function toHex(str) {
  return Array.from(new TextEncoder().encode(str))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function decodeInt(node) {
  if (!node || !node.N) return 0;
  const bytes = b64ToBytes(node.N);
  let value = 0;
  for (let i = bytes.length - 1; i >= 0; i--) value = value * 256 + bytes[i];
  return value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function abciQuery(path, dataStr) {
  const url = `${CONFIG.RPC_BASE}/abci_query?path=${encodeURIComponent('"' + path + '"')}` +
    `&data=0x${toHex(dataStr)}`;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const base = body?.result?.response?.ResponseBase;
      if (!base) throw new Error("respons RPC tidak dikenal");
      if (base.Error) throw new Error(`qeval error: ${base.Log || "unknown"}`);
      if (!base.Data) throw new Error("respons RPC tanpa Data");
      return JSON.parse(atob(base.Data));
    } catch (err) {
      lastErr = err;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw lastErr;
}
async function qevalJSON(expr) {
  const out = await abciQuery("vm/qeval_json", `${CONFIG.REALM_PATH}.${expr}`);
  return out.results || [];
}
const qobject = (oid) => abciQuery("vm/qobject_json", oid);

async function getQuestion(id) {
  const results = await qevalJSON(`GetQuestion(${id})`);
  const ref = results[0]?.V?.ObjectID;
  if (!ref) throw new Error(`GetQuestion(${id}) tanpa ObjectID`);
  const fields = (await qobject(ref))?.value?.Fields;
  if (!fields || fields.length < 3) throw new Error(`struct soal ${id} tidak lengkap`);
  const text = fields[1]?.V?.value;
  const choicesRef = fields[2]?.V?.ObjectID;
  if (!text || !choicesRef) throw new Error(`soal ${id} tanpa teks/pilihan`);
  const list = (await qobject(choicesRef))?.value?.List || [];
  const choices = list.map((el) => el?.V?.value).filter((v) => typeof v === "string");
  return { id, text, choices };
}

async function loadRealm() {
  const [countRes, activeRes, boardRes] = await Promise.all([
    qevalJSON("QuestionCount()"),
    qevalJSON("GetActiveID()"),
    qevalJSON("Leaderboard()"),
  ]);
  const questionCount = decodeInt(countRes[0]);
  // GetActiveID bisa -1 (belum ada soal aktif); decodeInt unsigned, jadi
  // nilai sangat besar berarti negatif.
  let activeId = decodeInt(activeRes[0]);
  if (activeId > 1e9) activeId = -1;
  const list = boardRes[0]?.V?.Base?.List || [];
  const leaderboard = list.map((entry) => {
    const f = entry?.V?.Fields || [];
    return { address: f[0]?.V?.value || "?", score: decodeInt(f[1]) };
  });
  const questions = [];
  for (let i = 0; i < questionCount; i++) questions.push(await getQuestion(i));
  return { questionCount, activeId, leaderboard, questions };
}

function renderStats(d) {
  const total = d.leaderboard.reduce((s, e) => s + e.score, 0);
  const top = d.leaderboard.length ? Math.max(...d.leaderboard.map((e) => e.score)) : 0;
  const avg = d.leaderboard.length ? (total / d.leaderboard.length).toFixed(1) : "0";
  const cards = [
    [d.questionCount, "soal di bank soal"],
    [d.activeId >= 0 ? `#${d.activeId + 1}` : "—", "soal aktif hari ini"],
    [d.leaderboard.length, "pemain di leaderboard"],
    [total, "total poin terkumpul"],
    [top, "skor tertinggi"],
    [avg, "rata-rata poin/pemain"],
  ];
  $("stats").innerHTML = cards.map(([v, l]) =>
    `<div class="stat"><div class="value">${esc(v)}</div><div class="label">${esc(l)}</div></div>`).join("");
}

function renderLeaderboard(d) {
  if (!d.leaderboard.length) {
    $("leaderboard").innerHTML = `<p class="hint">Belum ada pemain yang mencetak poin.</p>`;
    return;
  }
  const top = Math.max(...d.leaderboard.map((e) => e.score), 1);
  const rows = d.leaderboard.map((e, i) => `<tr>
    <td>${i + 1}</td>
    <td class="addr" title="${esc(e.address)}">${esc(shortAddr(e.address))}</td>
    <td><div class="bar"><div style="width:${Math.round((e.score / top) * 100)}%"></div></div></td>
    <td><strong>${e.score}</strong></td></tr>`).join("");
  $("leaderboard").innerHTML =
    `<table><thead><tr><th>#</th><th>Alamat</th><th></th><th>Poin</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderInsights(d) {
  const items = [];
  const total = d.leaderboard.reduce((s, e) => s + e.score, 0);
  if (d.leaderboard.length && d.questionCount) {
    const coverage = Math.round((d.leaderboard[0].score / d.questionCount) * 100);
    items.push(`Pemain teratas sudah menguasai ${d.leaderboard[0].score} dari ${d.questionCount} soal (${coverage}% bank soal).`);
    const perfect = d.leaderboard.filter((e) => e.score >= d.questionCount).length;
    items.push(perfect
      ? `${perfect} pemain mencapai skor sempurna (${d.questionCount}/${d.questionCount}) — bank soal layak ditambah.`
      : `Belum ada skor sempurna; ruang naik masih terbuka untuk ${d.leaderboard.length} pemain di leaderboard.`);
    items.push(`Total ${total} jawaban benar tercatat on-chain dari ${d.leaderboard.length} alamat berbeda.`);
  } else {
    items.push("Belum ada poin tercatat — insight tren muncul setelah pemain pertama menjawab benar.");
  }
  if (d.activeId >= 0 && d.questions[d.activeId]) {
    items.push(`Soal aktif hari ini: “${d.questions[d.activeId].text}”`);
  }
  items.push(`Bank soal berisi ${d.questionCount} soal fakta hewan; tiap alamat hanya bisa menjawab satu soal satu kali, jadi skor maksimum saat ini ${d.questionCount}.`);
  $("local-insights").innerHTML = items.map((t) => `<li>${esc(t)}</li>`).join("");
}

function renderQuestions(d) {
  $("questions").innerHTML = d.questions.map((q) => `<li>
    ${esc(q.text)}${q.id === d.activeId ? '<span class="badge">soal hari ini</span>' : ""}
    <div class="choices">${q.choices.map((c, i) => `${CHOICE_LABELS[i]}. ${esc(c)}`).join(" &nbsp;·&nbsp; ")}</div>
  </li>`).join("") || `<li class="hint">Bank soal kosong.</li>`;
}

let lastData = null;

async function askAI(kind) {
  const out = $("ai-output");
  if (!lastData) {
    out.innerHTML = `<p class="hint">Data realm belum termuat — muat ulang dulu.</p>`;
    return;
  }
  out.innerHTML = `<p class="hint">Meminta ke model…</p>`;
  try {
    const res = await fetch("/api/ai", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, data: lastData }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    out.innerHTML = `<p>${esc(body.text)}</p>
      <p class="hint">Model: ${esc(body.model)}${kind === "question" ? " · usulan, tinjau manual sebelum AddQuestion" : ""}</p>`;
  } catch (err) {
    out.innerHTML = `<p class="error">AI belum bisa dipakai: ${esc(err.message)}</p>
      <p class="hint">Jalankan <code>node ai-server.mjs</code> dengan FIREWORKS_API_KEY + FIREWORKS_MODEL dari akses Nexus, lalu buka dashboard dari server itu.</p>`;
  }
}

async function refresh() {
  $("status").textContent = "Memuat data realm…";
  $("status").className = "hint";
  try {
    const d = await loadRealm();
    lastData = d;
    renderStats(d);
    renderLeaderboard(d);
    renderInsights(d);
    renderQuestions(d);
    $("status").textContent = `Data realm per ${new Date().toLocaleString("id-ID")} (testnet Onyx).`;
  } catch (err) {
    $("status").textContent = `Gagal membaca realm: ${err.message}. Coba muat ulang.`;
    $("status").className = "error";
  }
}

$("btn-refresh").addEventListener("click", refresh);
$("btn-ai-insight").addEventListener("click", () => askAI("insight"));
$("btn-ai-question").addEventListener("click", () => askAI("question"));
refresh();
