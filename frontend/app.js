// Tavern Quiz — frontend (vanilla JS, tanpa build step).
//
// Membaca state realm di testnet Onyx lewat RPC publik (abci_query,
// vm/qeval_json + vm/qobject_json) dan mengirim Answer lewat wallet Adena
// (window.adena.DoContract). Tidak ada kredensial apa pun di file ini —
// jawaban ditandatangani di wallet user sendiri.
//
// Format respons qeval_json (terverifikasi 10 Des 2026 terhadap realm live):
//   - Data base64 di result.response.ResponseBase.Data berisi JSON
//     {"results":[...]}.
//   - Integer/bool primitif: node.N = base64 8 byte little-endian; N tidak
//     ada = 0. Contoh: QuestionCount N="BwAAAAAAAAA=" = 7.
//   - GetQuestion(id) mengembalikan RefValue (ObjectID) — perlu 2x qobject
//     lagi: objek Question, lalu array Choices-nya.
//   - Leaderboard() mengembalikan SliceValue dengan StructValue inline.
// CATATAN: GetQuestion mengembalikan struct lengkap termasuk field Correct.
// Frontend sengaja TIDAK membaca/menampilkan field itu (lihat
// getQuestionFull) — jawaban tetap diverifikasi on-chain oleh Answer().
// Keterbatasan yang diketahui: jawaban soal bersifat publik on-chain di
// realm sederhana ini; UI hanya tidak menampilkannya.

const CONFIG = {
  RPC_BASE: "https://rpc.onyx.testnets.gno.land:443",
  GNOWEB_BASE: "https://onyx.testnets.gno.land",
  REALM_PATH: "gno.land/r/g130z4mqf9axl365rlsaupnrugxj7c5273zcp73u/tavernquiz",
  CHAIN_ID: "onyx-1",
  CHAIN_NAME: "Onyx Testnet",
  // Answer di testnet memakai ~2,65 juta gas; fee = gas-wanted/1000 ugnot.
  GAS_WANTED: 3000000,
  GAS_FEE: 3000, // ugnot total
};

const CHOICE_LABELS = ["A", "B", "C", "D"];

let selectedChoice = null;
let currentQuestion = null; // { id, text, choices }
let allQuestions = [];
let activeQuestionId = -1;
let walletAddress = null;
let scoreBeforeAnswer = null;

function $(id) {
  return document.getElementById(id);
}

function shortAddr(addr) {
  return addr ? addr.slice(0, 6) + "…" + addr.slice(-4) : "";
}

function toHex(str) {
  return Array.from(new TextEncoder().encode(str))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Integer/bool primitif Gno dari node hasil qeval_json: N = 8 byte
// little-endian (base64); N tidak ada berarti 0.
function decodeInt(node) {
  if (!node || !node.N) return 0;
  const bytes = b64ToBytes(node.N);
  let value = 0;
  for (let i = bytes.length - 1; i >= 0; i--) value = value * 256 + bytes[i];
  return value;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Satu query ABCI ke RPC publik. Retry 3x karena egress/RPC kadang stall
// sesaat (terbukti saat deploy: POST sempat timeout 2x lalu berhasil).
async function abciQuery(path, dataStr) {
  const url =
    `${CONFIG.RPC_BASE}/abci_query?path=${encodeURIComponent('"' + path + '"')}` +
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

async function qobject(oid) {
  return abciQuery("vm/qobject_json", oid);
}

// Ambil satu soal lengkap (teks + 4 pilihan). Field Correct di struct
// sengaja TIDAK dibaca — UI tidak boleh menampilkan jawaban benar.
async function getQuestionFull(id) {
  const results = await qevalJSON(`GetQuestion(${id})`);
  const ref = results[0]?.V?.ObjectID;
  if (!ref) throw new Error(`GetQuestion(${id}) tanpa ObjectID`);
  const qobj = await qobject(ref);
  const fields = qobj?.value?.Fields;
  if (!fields || fields.length < 3) throw new Error(`struct soal ${id} tidak lengkap`);
  const text = fields[1]?.V?.value;
  const choicesRef = fields[2]?.V?.ObjectID;
  if (!text || !choicesRef) throw new Error(`soal ${id} tanpa teks/pilihan`);
  const cobj = await qobject(choicesRef);
  const list = cobj?.value?.List || [];
  const choices = list.map((el) => el?.V?.value).filter((v) => typeof v === "string");
  if (choices.length !== 4) throw new Error(`soal ${id} pilihannya bukan 4`);
  return { id, text, choices };
}

async function getLeaderboard() {
  const results = await qevalJSON("Leaderboard()");
  const list = results[0]?.V?.Base?.List || [];
  return list.map((entry) => {
    const f = entry?.V?.Fields || [];
    return { address: f[0]?.V?.value || "?", score: decodeInt(f[1]) };
  });
}

async function getScore(address) {
  const results = await qevalJSON(`GetScore("${address}")`);
  return decodeInt(results[0]);
}

// ---------- Render ----------

function renderQuestion() {
  const loadingEl = $("question-loading");
  const contentEl = $("question-content");
  const errorEl = $("question-error");
  const qText = $("question-text");
  const choicesEl = $("choices");
  const hintEl = $("answer-hint");
  const answerBtn = $("btn-answer");
  const resultEl = $("answer-result");

  loadingEl.hidden = true;
  errorEl.hidden = true;
  if (!currentQuestion) {
    contentEl.hidden = true;
    return;
  }
  contentEl.hidden = false;
  resultEl.hidden = true;
  resultEl.textContent = "";
  qText.textContent = currentQuestion.text;
  choicesEl.innerHTML = "";
  selectedChoice = null;
  answerBtn.disabled = true;
  currentQuestion.choices.forEach((choice, i) => {
    const btn = document.createElement("button");
    btn.className = "choice";
    btn.textContent = `${CHOICE_LABELS[i]}. ${choice}`;
    btn.addEventListener("click", () => {
      selectedChoice = i;
      document.querySelectorAll(".choice").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      hintEl.textContent = `Pilihanmu: ${CHOICE_LABELS[i]}.`;
      answerBtn.disabled = !walletAddress;
      if (!walletAddress) {
        hintEl.textContent += " Hubungkan wallet Adena dulu untuk menjawab.";
      }
    });
    choicesEl.appendChild(btn);
  });
  hintEl.textContent = walletAddress
    ? "Pilih jawaban, lalu tekan Jawab."
    : "Pilih jawaban, lalu hubungkan wallet Adena untuk menjawab.";
}

function renderQuestionList() {
  const listEl = $("questions-list");
  listEl.innerHTML = "";
  allQuestions.forEach((q) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.className = "qlink" + (q.id === activeQuestionId ? " active" : "");
    btn.textContent = `#${q.id + 1} ${q.text}`;
    if (q.id === activeQuestionId) btn.textContent += " (soal hari ini)";
    btn.addEventListener("click", () => {
      currentQuestion = q;
      renderQuestion();
      renderQuestionList();
    });
    li.appendChild(btn);
    listEl.appendChild(li);
  });
}

function renderLeaderboard(entries) {
  const lbList = $("leaderboard-list");
  const lbEmpty = $("leaderboard-empty");
  lbList.innerHTML = "";
  if (!entries || entries.length === 0) {
    lbEmpty.hidden = false;
    return;
  }
  lbEmpty.hidden = true;
  entries.forEach((e) => {
    const li = document.createElement("li");
    li.textContent = `${e.address} — ${e.score} poin`;
    lbList.appendChild(li);
  });
}

function setWalletStatus(text, isError) {
  const el = $("wallet-status");
  el.textContent = text;
  el.className = isError ? "error" : "";
}

async function refreshScore() {
  if (!walletAddress) return;
  try {
    const score = await getScore(walletAddress);
    $("wallet-score").textContent = `Skorku: ${score} poin`;
  } catch (err) {
    $("wallet-score").textContent = `Skor tidak bisa dimuat (${err.message}).`;
  }
}

async function loadRealm() {
  const loadingEl = $("question-loading");
  const errorEl = $("question-error");
  $("realm-link").href = `${CONFIG.GNOWEB_BASE}/r/${CONFIG.REALM_PATH.replace("gno.land/r/", "")}`;
  try {
    const countResults = await qevalJSON("QuestionCount()");
    const count = decodeInt(countResults[0]);
    const activeResults = await qevalJSON("GetActiveID()");
    activeQuestionId = decodeInt(activeResults[0]);

    const settled = await Promise.allSettled(
      Array.from({ length: count }, (_, i) => getQuestionFull(i)),
    );
    allQuestions = settled
      .filter((r) => r.status === "fulfilled")
      .map((r) => r.value)
      .sort((a, b) => a.id - b.id);
    if (allQuestions.length === 0) throw new Error("tidak ada soal yang bisa dimuat");

    currentQuestion =
      allQuestions.find((q) => q.id === activeQuestionId) || allQuestions[0];
    renderQuestion();
    renderQuestionList();
    loadingEl.hidden = true;

    const board = await getLeaderboard();
    renderLeaderboard(board);
  } catch (err) {
    loadingEl.hidden = true;
    errorEl.hidden = false;
    errorEl.textContent =
      `Tidak bisa memuat realm (${err.message}). ` +
      `RPC testnet: ${CONFIG.RPC_BASE} — coba muat ulang halaman.`;
  }
}

// ---------- Wallet Adena ----------

function adenaAvailable() {
  return typeof window !== "undefined" && !!window.adena;
}

async function connectWallet() {
  const btn = $("btn-connect");
  if (!adenaAvailable()) {
    setWalletStatus(
      "Ekstensi Adena tidak ditemukan. Pasang dulu di https://www.adena.app, lalu muat ulang halaman.",
      true,
    );
    return;
  }
  btn.disabled = true;
  try {
    const est = await window.adena.AddEstablish("Tavern Quiz");
    if (est.status !== "success") throw new Error(est.message || "AddEstablish gagal");
    let account = await window.adena.GetAccount();
    if (account.status !== "success") throw new Error(account.message || "GetAccount gagal");
    let network = await window.adena.GetNetwork();
    if (network.status === "success" && network.data.chainId !== CONFIG.CHAIN_ID) {
      // Coba pindah dulu; bila network belum ada di wallet, tambahkan.
      let sw = await window.adena.SwitchNetwork(CONFIG.CHAIN_ID);
      if (sw.status !== "success") {
        const add = await window.adena.AddNetwork({
          chainId: CONFIG.CHAIN_ID,
          chainName: CONFIG.CHAIN_NAME,
          rpcUrl: CONFIG.RPC_BASE,
        });
        if (add.status !== "success") throw new Error(add.message || "AddNetwork gagal");
        sw = await window.adena.SwitchNetwork(CONFIG.CHAIN_ID);
        if (sw.status !== "success") throw new Error(sw.message || "SwitchNetwork gagal");
      }
      account = await window.adena.GetAccount();
      network = await window.adena.GetNetwork();
    }
    walletAddress = account.data.address;
    const coins = account.data.coins || "";
    setWalletStatus(
      `Terhubung: ${shortAddr(walletAddress)} · chain ${network.data.chainId}` +
        (coins ? ` · saldo ${coins}` : ""),
      false,
    );
    $("btn-network").hidden = true;
    btn.textContent = "Wallet Terhubung";
    await refreshScore();
    renderQuestion();
    window.adena.On("changedAccount", () => {
      walletAddress = null;
      btn.disabled = false;
      btn.textContent = "Hubungkan Wallet Adena";
      setWalletStatus("Akun di wallet berubah — hubungkan ulang.", true);
    });
    window.adena.On("changedNetwork", () => {
      setWalletStatus("Network di wallet berubah — pastikan di Onyx Testnet (onyx-1).", true);
    });
  } catch (err) {
    setWalletStatus(`Gagal menghubungkan wallet: ${err.message}`, true);
    btn.disabled = false;
  }
}

async function answerCurrent() {
  const resultEl = $("answer-result");
  const answerBtn = $("btn-answer");
  if (!walletAddress) {
    resultEl.hidden = false;
    resultEl.textContent = "Hubungkan wallet Adena dulu.";
    return;
  }
  if (selectedChoice === null || !currentQuestion) return;
  answerBtn.disabled = true;
  resultEl.hidden = false;
  resultEl.textContent = "Mengirim jawaban ke Adena — setujui transaksi di wallet…";
  try {
    scoreBeforeAnswer = await getScore(walletAddress);
  } catch (err) {
    scoreBeforeAnswer = null;
  }
  try {
    const res = await window.adena.DoContract({
      messages: [
        {
          type: "/vm.m_call",
          value: {
            caller: walletAddress,
            send: "",
            max_deposit: "",
            pkg_path: CONFIG.REALM_PATH,
            func: "Answer",
            args: [String(currentQuestion.id), String(selectedChoice)],
          },
        },
      ],
      gasFee: CONFIG.GAS_FEE,
      gasWanted: CONFIG.GAS_WANTED,
      memo: "",
    });
    if (res.status !== "success") throw new Error(res.message || "DoContract gagal");
    const hash = res.data && res.data.hash ? res.data.hash : "";
    const txUrl = hash ? `${CONFIG.RPC_BASE}/tx?hash=0x${hash}` : "";
    let verdict = "Jawaban terkirim on-chain.";
    try {
      const scoreAfter = await getScore(walletAddress);
      if (scoreBeforeAnswer !== null) {
        verdict +=
          scoreAfter > scoreBeforeAnswer
            ? " Benar! +1 poin."
            : " Skor tidak bertambah (jawaban salah, atau soal ini sudah pernah kamu jawab).";
      }
    } catch (err) {
      verdict += " (skor belum bisa dimuat ulang — muat ulang halaman.)";
    }
    resultEl.innerHTML = "";
    const p = document.createElement("p");
    p.textContent = verdict;
    resultEl.appendChild(p);
    if (hash) {
      const a = document.createElement("a");
      a.href = txUrl;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = `Tx: ${hash}`;
      resultEl.appendChild(a);
    }
    await refreshScore();
    const board = await getLeaderboard();
    renderLeaderboard(board);
  } catch (err) {
    resultEl.textContent = `Gagal mengirim jawaban: ${err.message}`;
  } finally {
    answerBtn.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  $("btn-connect").addEventListener("click", connectWallet);
  $("btn-answer").addEventListener("click", answerCurrent);
  $("btn-network").addEventListener("click", connectWallet);
  loadRealm();
});
