# Tavern Quiz — Daily Animal Quiz On-Chain

**Entry for the [Gnome Tavern Hackathon](https://dorahacks.io/hackathon/gnome-tavern/detail) (Gno.land × DoraHacks). Submission deadline: 18 Dec 2026, 01:00 UTC (08:00 WIB).**

A daily animal-trivia quiz that lives entirely on-chain as a [Gno.land](https://gno.land) realm. The realm stores the question bank, one active question per day, and a score per address. Players answer from their own wallet, scores are stored on-chain, and the leaderboard is rendered by the realm itself.

> **Coin-free by design.** The realm holds no tokens, no escrow, no oracle. There is nothing of monetary value to lose — the attack surface is a quiz, not a vault.

## 🔴 Live on testnet

- **Realm (gnoweb):** https://onyx.testnets.gno.land/r/g130z4mqf9axl365rlsaupnrugxj7c5273zcp73u/tavernquiz
- **Realm path:** `gno.land/r/g130z4mqf9axl365rlsaupnrugxj7c5273zcp73u/tavernquiz`
- **Chain:** Onyx testnet (`onyx-1`), RPC `https://rpc.onyx.testnets.gno.land:443`
- **Deployed:** 10 Dec 2026, height 1756640 — tx `d863f0ac97d022930f4f37cb53560b5028e21060409c32173d73d9fe21eca3fc`
- **Questions seeded:** 7 (10 Dec 2026, height 1756696) — verified `QuestionCount() = 7`, `GetActiveID() = 0`
- **Demo video:** [Tavern Quiz demo (YouTube, Unlisted)](https://www.youtube.com/watch?v=3gwNnzPZUkc)

## How it works

The realm (`tavernquiz/tavernquiz.gno`, Gno — a deterministic subset of Go) keeps three pieces of state: the question bank, one active question, and scores.

| Function | What it does |
|---|---|
| `SeedQuestions()` | Owner-only, once. Seeds 7 verified animal-fact questions. |
| `AddQuestion(text, c0..c3, correct)` | Owner-only. Adds a question with 4 choices. |
| `SetActiveQuestion(id)` | Owner-only. Sets today's active question. |
| `Answer(qid, choice)` | Anyone. One answer per address per question. Correct = +1 point, wrong = +0. Returns `(bool, string)`. |
| `GetQuestion(id)` / `GetActiveQuestion()` | Read a question / today's question. |
| `QuestionCount()` / `GetActiveID()` | Bank size / active question id. |
| `GetScore(addr)` | Total score of an address. |
| `Leaderboard()` | Top 10 scores, highest first. |
| `Render(path)` | gnoweb page: today's question + leaderboard. |

Verified on testnet: a correct answer returned `(true, "correct! +1 point")` and raised the deployer's score 0 → 1; a wrong answer returned `(false, "wrong answer")` and left the score at 1. Leaderboard shows 1 entry (deployer, 1 point).

### The 7 questions

All questions use verified animal facts (from the [Fakta Hewan](https://www.youtube.com/@SahabatHewan-Official) series):

1. Which animal is known as the happiest animal in the world? — **Quokka**
2. How long does a koala sleep per day? — **~20 hours**
3. An axolotl can… — **regenerate its limbs**
4. A capybara is… — **the world's largest rodent**
5. Sea otters hold hands while sleeping so they… — **don't drift apart**
6. The red panda's main food is… — **bamboo**
7. Quokkas come from… — **Australia**

## Frontend

Vanilla JS, no build step (`frontend/index.html`, `app.js`, `style.css`). It reads live realm state from the public Onyx RPC (`abci_query`, `vm/qeval_json` + `vm/qobject_json` — the RPC sends `Access-Control-Allow-Origin: *`, so the browser can query it directly) and sends answers through the [Adena](https://adena.app) wallet.

```sh
cd frontend && python3 -m http.server 8123
# open http://localhost:8123
```

Answer flow: `AddEstablish("Tavern Quiz")` → `GetAccount()` → `GetNetwork()` → if the chain is not `onyx-1`, `SwitchNetwork("onyx-1")` (or `AddNetwork` for Onyx Testnet first) → `DoContract` with a `/vm.m_call` to `Answer(qid, choice)`, gasFee 3000 ugnot, gasWanted 3,000,000 (~2.65M gas used on testnet). Correct/wrong is judged from the score change before/after the transaction; the tx hash is shown with an RPC query link.

No-wallet alternative — answer from the CLI:

```sh
gnokey maketx call -pkgpath "gno.land/r/g130z4mqf9axl365rlsaupnrugxj7c5273zcp73u/tavernquiz" \
  -func "Answer" -args "<ID>" -args "<CHOICE>" \
  -gas-fee 3000ugnot -gas-wanted 3000000 -chainid onyx-1 \
  -remote https://rpc.onyx.testnets.gno.land:443 <keyname>
```

## Run the tests

```sh
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src"
cd tavernquiz
gno fmt ./... && gno lint ./... && gno test ./...
# ok — 8/8 tests pass
gnodev .   # local devnet on :8888
```

Toolchain: Gno **v1.8.1**. Prebuilt binaries need the source tree as `GNOROOT` (`~/.gno/src`, clone `--branch v1.8.1 --depth 1`), otherwise `gno` fails to load `gnovm/stdlibs`.

## Project structure

```
tavernquiz/            Gno realm
  tavernquiz.gno       Realm: AddQuestion, SeedQuestions, SetActiveQuestion,
                       Answer, GetScore, Leaderboard, Render
  tavernquiz_test.gno  8 tests (gno test green)
frontend/              Web UI (index.html, app.js, style.css) — vanilla JS
```

## Known limitations

- `GetQuestion` returns the full question struct, including the `Correct` field. The frontend deliberately never reads or displays it, but answers are public on-chain in this simple realm — the score itself is still enforced on-chain by `Answer()`.
- One answer per address per question is enforced on-chain, but a player can answer with a second address.
- The Adena flow is tested with a mocked `window.adena` (all checks pass); a real click-through with the Adena extension + testnet GNOT is still to be done.

## Hackathon

Gnome Tavern Hackathon (Gno.land × DoraHacks), 23 Nov – 18 Dec 2026. $40,000 GNOT pool ($10,000 upfront for 16 projects: 1st $2,000, 2nd $1,000, 14× Builder Award $500; up to $30,000 conditional retention). Judging: Technical 40%, User appeal 20%, Creativity 20%, Documentation & demo 20%.

Solo builder: **Genos Kun** (Indonesia). Built with verified animal facts from the Sahabat Hewan / Fakta Hewan series — a different idea from GnoTab (expense splitting), the other tavern-themed entry.

## Ringkasan (Bahasa Indonesia)

Tavern Quiz adalah kuis hewan harian yang seluruh logikanya hidup di blockchain Gno.land sebagai realm. Realm menyimpan bank soal, satu soal aktif per hari, dan skor tiap alamat. Pemain menjawab dari wallet sendiri (Adena, testnet Onyx), jawaban benar +1 poin, jawaban salah +0, dan leaderboard tampil on-chain. Realm **coin-free**: tidak memegang token, tidak ada escrow, tidak ada oracle — jadi tidak ada dana yang bisa hilang. Sudah live di testnet Onyx dengan 7 soal fakta hewan terverifikasi, frontend web, dan semua fungsi teruji di testnet.

## License

MIT.
